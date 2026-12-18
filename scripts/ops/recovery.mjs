import { DatabaseSync, backup } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import pg from 'pg';

const commands = ['sqlite-backup','sqlite-restore','pg-backup','pg-restore'];
const [command,...args] = process.argv.slice(2);

async function publishVerification(status) {
  const filename = process.env.SILVER_BACKUP_STATUS_FILE;
  if (!filename || !['sqlite-restore', 'pg-restore'].includes(command)) return;
  const destination = resolve(filename);
  const restorePaths = args.flatMap(arg => [resolve(arg), resolve(arg) + '.json']);
  if (restorePaths.includes(destination)) throw Error('The verification status file must be separate from the backup and restore files.');
  let prior;
  try { prior = JSON.parse(await readFile(destination, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw Error('The verification status file must be valid JSON.'); }
  if (prior && !['verified','failed'].includes(prior.status)) throw Error('Use a dedicated verification status file.');
  const temporary = destination + '.' + randomBytes(8).toString('hex') + '.tmp';
  const checkedAt = new Date().toISOString();
  const engine = command === 'pg-restore' ? 'postgres' : 'sqlite';
  const record = { status, engine, checkedAt, lastVerifiedAt: status === 'verified' ? checkedAt
    : prior?.engine === engine ? prior.lastVerifiedAt ?? (prior.status === 'verified' ? prior.checkedAt : null) : null };
  await writeFile(temporary, JSON.stringify(record) + '\n', { flag: 'wx', mode: 0o600 });
  try { await rename(temporary, destination); }
  finally { await unlink(temporary).catch(() => {}); }
}

async function sha256(file) {
  const sum = createHash('sha256');
  for await (const chunk of createReadStream(file)) sum.update(chunk);
  return sum.digest('hex');
}
async function reserveFile(file) {
  await mkdir(dirname(file),{recursive:true,mode:0o700});
  const handle = await open(file,'wx',0o600);
  await handle.close();
}
async function manifest(file, expectedEngine) {
  const data = JSON.parse(await readFile(file+'.json','utf8'));
  if (data.engine!==expectedEngine || data.sha256!==await sha256(file)) throw Error('Backup engine or SHA-256 mismatch');
  return data;
}

const summaryQueries = {
  orders:'SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS amount, COALESCE(SUM(refunded),0) AS refunded FROM orders',
  products:'SELECT COUNT(*) AS n FROM catalog_products',
  users:'SELECT COUNT(*) AS n FROM app_users',
  lots:'SELECT COUNT(*) AS n,COALESCE(SUM(quantity),0) AS units,COALESCE(SUM(reserved),0) AS reserved FROM catalog_lots',
  allocations:'SELECT COUNT(*) AS n,COALESCE(SUM(quantity),0) AS allocated,COALESCE(SUM(shipped),0) AS shipped,COALESCE(SUM(returned),0) AS returned FROM catalog_allocations',
  payments:'SELECT kind,COUNT(*) AS n,COALESCE(SUM(amount),0) AS amount FROM payment_ledger GROUP BY kind ORDER BY kind',
  movements:'SELECT type, COUNT(*) AS n,COALESCE(SUM(quantity),0) AS units FROM catalog_movements GROUP BY type ORDER BY type',
  media:'SELECT kind,COUNT(*) AS n FROM catalog_media GROUP BY kind ORDER BY kind',
};
async function summary(all) {
  const result={};
  const current=(await all('SELECT version FROM schema_versions WHERE version=6')).length>0;
  const queries=current ? {...summaryQueries,
    orders:'SELECT currency,COUNT(*) AS n,COALESCE(SUM(total),0) AS amount,COALESCE(SUM(refunded),0) AS refunded FROM orders GROUP BY currency ORDER BY currency',
    payments:'SELECT o.currency,l.kind,COUNT(*) AS n,COALESCE(SUM(l.amount),0) AS amount FROM payment_ledger l JOIN orders o ON o.id=l.order_id GROUP BY o.currency,l.kind ORDER BY o.currency,l.kind',
  } : summaryQueries;
  for (const [name,sql] of Object.entries(queries)) {
    const rows=await all(sql);
    result[name]=rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,String(value)])));
  }
  const bad=await all(`SELECT l.id FROM catalog_lots l WHERE l.quantity<0 OR l.reserved>l.quantity OR l.reserved<>
    (SELECT COALESCE(SUM(a.quantity-a.shipped-a.released),0) FROM catalog_allocations a WHERE a.lot_id=l.id) LIMIT 1`);
  if (bad.length) throw Error('Stock ledger and reservations do not reconcile');
  return result;
}
async function verifySqlite(file) {
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    if (db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok' || db.prepare('PRAGMA foreign_key_check').all().length) throw Error('SQLite integrity check failed');
    return await summary(sql=>db.prepare(sql).all());
  } finally { db.close(); }
}
async function sqliteCopy(source,destination) {
  const src=new DatabaseSync(source,{readOnly:true});
  try { await reserveFile(destination); } catch(error){src.close();throw error;}
  try { await backup(src,destination); } catch(error){await unlink(destination);throw error;} finally{src.close();}
}

function cliEnvironment(url) {
  const uri=new URL(url);
  const result={...process.env,PGDATABASE:decodeURIComponent(uri.pathname.slice(1)),PGHOST:uri.hostname.replace(/^\[|\]$/g,''),PGPORT:uri.port||'5432'};
  if (uri.username) result.PGUSER=decodeURIComponent(uri.username);
  if (uri.password) result.PGPASSWORD=decodeURIComponent(uri.password);
  const options={sslmode:'PGSSLMODE',sslrootcert:'PGSSLROOTCERT',sslcert:'PGSSLCERT',sslkey:'PGSSLKEY',application_name:'PGAPPNAME',options:'PGOPTIONS'};
  for (const [key,value] of uri.searchParams) {
    if (!(key in options)) throw Error('Unsupported connection option for backup tool: '+key);
    result[options[key]]=value;
  }
  return result;
}
function pgTool(name,argv,url) {
  const exe = process.env.SILVER_PG_BIN ? join(process.env.SILVER_PG_BIN,name+(process.platform==='win32'?'.exe':'')) : name;
  return new Promise((accept,reject)=>{
    const child=spawn(exe,argv,{env:cliEnvironment(url),stdio:'inherit',windowsHide:true});
    child.once('error',reject);
    child.once('exit',code=>code===0?accept():reject(Error(name+' failed with exit code '+code)));
  });
}
async function withPg(url,action) {
  const client=new pg.Client({connectionString:url});
  await client.connect();
  try {return await action(client);} finally {await client.end();}
}

async function run() {
  if (!commands.includes(command) || args.length!==(command.startsWith('sqlite')?2:1)) throw Error('Usage: sqlite-backup SOURCE NEW_BACKUP | sqlite-restore BACKUP NEW_DATABASE | pg-backup NEW_ARCHIVE | pg-restore ARCHIVE');
  const started=Date.now();
  if (command==='pg-restore') {
    const archive=resolve(args[0]);
    const expected=await manifest(archive,'postgres');
    const admin=process.env.SILVER_RESTORE_ADMIN_URL;
    if (!admin) throw Error('Set SILVER_RESTORE_ADMIN_URL to an isolated cluster with CREATE DATABASE permission');
    const db='silver_rehearsal_'+randomBytes(8).toString('hex');
    await withPg(admin,client=>client.query('CREATE DATABASE "'+db+'" TEMPLATE template0'));
    console.log('Created disposable restore destination '+db);
    const url=new URL(admin); url.pathname='/'+db;
    await pgTool('pg_restore',['--dbname',db,'--single-transaction','--exit-on-error','--no-owner','--no-acl',archive],url.href);
    const actual=await withPg(url.href,client=>summary(async sql=>(await client.query(sql)).rows));
    if (!isDeepStrictEqual(actual,expected.summary)) throw Error('Restored PostgreSQL summary differs from backup');
    return console.log(JSON.stringify({restored:db,elapsedMs:Date.now()-started,summary:actual}));
  }
  if (command==='sqlite-restore') {
    const [source,target]=args.map(a=>resolve(a));
    const expected=await manifest(source,'sqlite');
    await sqliteCopy(source,target);
    const actual=await verifySqlite(target);
    if (!isDeepStrictEqual(actual,expected.summary)) throw Error('Restored SQLite summary differs from backup');
    return console.log(JSON.stringify({restored:basename(target),elapsedMs:Date.now()-started,summary:actual}));
  }
  const destination=resolve(args.at(-1));
  let state;
  if (command==='sqlite-backup') {
    await sqliteCopy(resolve(args[0]),destination);
    state=await verifySqlite(destination);
  } else {
    const url=process.env.DATABASE_URL;
    if (!url) throw Error('Set DATABASE_URL to the source');
    await reserveFile(destination);
    try {
      state=await withPg(url,async client=>{
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const snap=(await client.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
        await pgTool('pg_dump',['--format=custom','--snapshot',snap,'--file',destination],url);
        const data=await summary(async sql=>(await client.query(sql)).rows);
        await client.query('COMMIT');
        return data;
      });
    } catch(error){await unlink(destination);throw error;}
  }
  const data={engine:command==='pg-backup'?'postgres':'sqlite',createdAt:new Date().toISOString(),sha256:await sha256(destination),summary:state};
  await writeFile(destination+'.json',JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({backup:basename(destination),elapsedMs:Date.now()-started,sha256:data.sha256}));
}
run().then(() => publishVerification('verified'), async error => {
  await publishVerification('failed');
  throw error;
}).catch(error => { console.error(error.message); process.exitCode=1; });
