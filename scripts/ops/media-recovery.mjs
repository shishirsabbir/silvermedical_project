import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { createMediaStorage, imageSourceKey, mediaObjectKey } from '../../apps/api/src/catalogue/media.mjs';

const [command,...args]=process.argv.slice(2);
const archive=path.resolve(args[0]??'.');
const forms={
  backup:'backup NEW_ARCHIVE_DIRECTORY',
  restore:'restore ARCHIVE_DIRECTORY NEW_MEDIA_DIRECTORY',
  'restore-to-storage':'restore-to-storage ARCHIVE_DIRECTORY',
};
if (!Object.hasOwn(forms,command) || args.length!==(command==='restore'?2:1)) throw Error(Object.values(forms).join(' | '));
const validKey=/^(?:images\/[0-9a-f-]{36}(?:-(?:thumb|500|750|1000))?\.webp|image-sources\/[0-9a-f-]{36}\/[a-z0-9][a-z0-9-]{0,47}|(?:evidence|documents)\/[0-9a-f-]{36}\.pdf)$/;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

async function newDirectory(dir) {
  await mkdir(path.dirname(dir),{recursive:true,mode:0o700});
  await mkdir(dir,{mode:0o700});
}
async function store(dir,key,bytes) {
  if (!validKey.test(key)) throw Error('Invalid media object key');
  const filename=path.join(dir,key);
  await mkdir(path.dirname(filename),{recursive:true,mode:0o700});
  await writeFile(filename,bytes,{flag:'wx',mode:0o600});
}
async function records() {
  const sql='SELECT m.id,m.kind,m.bytes,a.formats,a.source_types FROM catalog_media m LEFT JOIN catalog_image_assets a ON a.media_id=m.id ORDER BY m.id';
  const legacy='SELECT id,kind,bytes FROM catalog_media ORDER BY id';
  if (process.env.DATABASE_URL) {
    const pgClient=new pg.Client({connectionString:process.env.DATABASE_URL});
    await pgClient.connect();
    try {
      try { return (await pgClient.query(sql)).rows; }
      catch (error) { if (error.code !== '42P01') throw error; return (await pgClient.query(legacy)).rows; }
    } finally {await pgClient.end();}
  }
  if (!process.env.SILVER_SQLITE_PATH) throw Error('Set DATABASE_URL or SILVER_SQLITE_PATH to the paired database snapshot');
  const db=new DatabaseSync(process.env.SILVER_SQLITE_PATH,{readOnly:true});
  try {
    const table=db.prepare("SELECT name FROM sqlite_master WHERE name='catalog_image_assets' AND type='table'").get();
    return db.prepare(table ? sql : legacy).all();
  } finally {db.close();}
}

function objectKeys(row) {
  if (!['image','document','evidence'].includes(row.kind)) throw Error('Unknown media kind in database');
  const master = { key: mediaObjectKey(row.id,row.kind), bytes: row.bytes };
  if (row.kind !== 'image') return [master];
  if (!row.formats) return [master, { key: mediaObjectKey(row.id,row.kind,'thumb') }];
  const formats = JSON.parse(row.formats).filter(format => format.size !== 'master');
  const sources = Object.keys(JSON.parse(row.source_types));
  return [master, ...formats.map(format => ({ key: mediaObjectKey(row.id,row.kind,format.size), bytes: format.bytes })),
    ...sources.map(id => ({ key: imageSourceKey(row.id,id) }))];
}

async function backup() {
  const rows=await records();
  const storage=createMediaStorage();
  await newDirectory(archive);
  const objects=[];
  for (const row of rows) {
    for (const { key, bytes: expected } of objectKeys(row)) {
      if (!validKey.test(key)) throw Error('Invalid media identifier');
      const bytes=await storage.get(key);
      if (expected !== undefined && bytes.length !== Number(expected)) throw Error('Media length differs from database for '+key);
      await store(archive,key,bytes);
      objects.push({key,bytes:bytes.length,sha256:digest(bytes)});
    }
  }
  await writeFile(path.join(archive,'manifest.json'),JSON.stringify({version:1,createdAt:new Date().toISOString(),objects},null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Archived '+objects.length+' private media objects');
}
async function archiveObjects() {
  const manifest=JSON.parse(await readFile(path.join(archive,'manifest.json'),'utf8'));
  if (manifest.version!==1 || !Array.isArray(manifest.objects)) throw Error('Invalid media manifest');
  const seen=new Set();
  for (const object of manifest.objects) {
    if (!object || !validKey.test(object.key) || seen.has(object.key) || !Number.isSafeInteger(object.bytes)
      || object.bytes<=0 || !/^[a-f0-9]{64}$/.test(object.sha256)) throw Error('Invalid media manifest entry');
    seen.add(object.key);
  }
  return manifest.objects;
}
async function verifiedBytes({key,bytes,sha256}) {
  const data=await readFile(path.join(archive,key));
  if (data.length!==bytes || digest(data)!==sha256) throw Error('Media archive integrity check failed for '+key);
  return data;
}
async function restore() {
  const objects=await archiveObjects(), destination=path.resolve(args[1]);
  await newDirectory(destination);
  for (const object of objects) await store(destination,object.key,await verifiedBytes(object));
  console.log('Verified and restored '+objects.length+' media objects to a fresh directory');
}
async function restoreToStorage() {
  if (!['local','r2'].includes(process.env.SM_MEDIA_DRIVER) ||
      (process.env.SM_MEDIA_DRIVER==='local' && !process.env.SM_MEDIA_DIR)) {
    throw Error('Set SM_MEDIA_DRIVER and the target private storage configuration explicitly');
  }
  const storage=createMediaStorage(), objects=await archiveObjects(), missing=[];
  for (const object of objects) {
    await verifiedBytes(object);
    try {
      const existing=await storage.get(object.key);
      if (digest(existing)!==object.sha256) throw Error('Destination content differs for '+object.key);
    } catch (error) {
      if (error.code!=='ENOENT' && error.name!=='NoSuchKey' && error.$metadata?.httpStatusCode!==404) throw error;
      missing.push(object);
    }
  }
  for (const object of missing) {
    const mime=object.key.endsWith('.webp')?'image/webp':object.key.endsWith('.pdf')?'application/pdf':'application/octet-stream';
    const data=await verifiedBytes(object);
    try {
      await storage.put(object.key,data,mime);
    } catch (error) {
      if (error.code!=='EEXIST' && ![409,412].includes(error.$metadata?.httpStatusCode)) throw error;
    }
    if (digest(await storage.get(object.key))!==object.sha256) throw Error('Destination verification failed for '+object.key);
  }
  console.log('Verified '+objects.length+' media objects in configured storage ('+missing.length+' missing at preflight)');
}
({backup,restore,'restore-to-storage':restoreToStorage}[command])().catch(error=>{console.error(error.message);process.exitCode=1;});
