import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/app.mjs';
import { bootstrapStaff } from '../../apps/api/src/identity.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const recovery=path.join(root,'scripts/ops/recovery.mjs');
const engine=process.argv[2];
if (!['sqlite','postgres'].includes(engine)) throw Error('Choose sqlite or postgres');
if (process.env.NODE_ENV==='production' || process.env.SM_R2_BUCKET) throw Error('Run the synthetic rehearsal in a local profile with local media');
const work=path.join(root,'.local','recovery');
await mkdir(work,{recursive:true});
const run=await mkdtemp(path.join(work,engine+'-'));
console.log('Isolated rehearsal directory: '+path.relative(root,run));
const adminUrl=process.env.SILVER_RESTORE_ADMIN_URL;
const name='silver_rehearse_source_'+randomBytes(8).toString('hex');
let databaseUrl='';
if (engine==='postgres') {
  if (!adminUrl) throw Error('Set SILVER_RESTORE_ADMIN_URL to the local rehearsal cluster');
  const url=new URL(adminUrl);
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw Error('Synthetic rehearsal needs a loopback PostgreSQL instance');
  const admin=new pg.Client({connectionString:adminUrl});
  await admin.connect();
  try {await admin.query('CREATE DATABASE "'+name+'" TEMPLATE template0');} finally {await admin.end();}
  url.pathname='/'+name; databaseUrl=url.href;
}
function runRecovery(args) {
  const cmd=spawnSync(process.execPath,[recovery,...args],{env:{...process.env,DATABASE_URL:databaseUrl},encoding:'utf8',windowsHide:true});
  if (cmd.status!==0) throw Error(cmd.stderr||'Backup utility failed');
  console.log(cmd.stdout.trim());
  return JSON.parse(cmd.stdout.trim().split(/\r?\n/).at(-1));
}
function http(app) {
  return async (method,route,payload,headers={})=>{
    const result=await app.inject({method,url:'/api/v1'+route,payload,headers});
    assert.ok(result.statusCode>=200 && result.statusCode<300,method+' '+route+' '+result.statusCode+' '+result.payload);
    return result;
  };
}
const sqlitePath=path.join(run,'source.sqlite');
const settings={databaseUrl,sqlitePath,development:true,enableLocalPayment:true,seed:false,sandboxPayments:false};
process.env.SM_MEDIA_DRIVER='local';
process.env.SM_MEDIA_DIR=path.join(run,'source-media');
const app=await buildApp(settings);
const pdf=Buffer.from('%PDF-1.4\n% Synthetic rehearsal attachment\n%%EOF\n');
const credentials={email:'operator@example.test',name:'Rehearsal operator',password:randomBytes(24).toString('hex')};
let orderId, token, cookie, evidenceId, output;
try {
  await bootstrapStaff(app.db,credentials);
  const call=http(app);
  const auth=await call('POST','/staff/login',{email:credentials.email,password:credentials.password});
  cookie=auth.cookies.map(c=>c.name+'='+c.value).join('; ');
  const staff={cookie};
  await call('PUT','/admin/settings/delivery/GB/standard',{version:0,enabled:true,feePence:395,
    freeThresholdPence:5000,vatBps:2000,reason:'Synthetic recovery tariff'},staff);
  const sku='REHEARSAL-01';
  await call('POST','/admin/products',{sku,name:'Packing tray',department:'ordinary',pack:'Each',regime:'ordinary',manufacturerRef:'SIM-01',pricePence:1000},staff);
  const evidence=await call('POST','/admin/media',{sku,kind:'evidence',filename:'rehearsal.pdf',data:pdf.toString('base64')},staff);
  evidenceId=evidence.json().id;
  await call('POST','/admin/products/'+sku+'/review',{status:'approved',territories:['GB'],providers:['local'],evidenceRef:'media:'+evidenceId,reason:'Synthetic recovery exercise'},staff);
  await call('POST','/admin/receipts',{sku,lot:'TRAINING',quantity:1,serial:'TR-001',location:'Training shelf'},staff);
  const checkout={postcode:'SW1A 1AA',territory:'GB',provider:'local',delivery:'standard',lines:[{sku,quantity:1}]};
  const {quote}= (await call('POST','/checkout/quote',checkout)).json();
  const result=(await call('POST','/orders',{...checkout,email:'buyer@example.test',name:'Test Buyer',address:'Example street',expectedTotalPence:quote.totalPence,quoteToken:quote.token,idempotencyKey:randomUUID()})).json();
  orderId=result.order.id;
  token={'x-order-token':result.accessToken};
  const route='/orders/'+orderId;
  await call('POST',route+'/payment',{outcome:'approved'},token);
  await call('POST','/admin'+route+'/dispatch',{tracking:'SIM-001',carrier:'Training carrier'},staff);
  const shipment=(await call('GET','/admin'+route,undefined,staff)).json().order.shipments[0];
  assert.equal(shipment.lots[0].serial,'TR-001');
  await call('POST',route+'/return',{reason:'Training return'},token);
  await call('POST','/admin'+route+'/receive-return',{sku,quantity:1,lotId:shipment.lots[0].lotId},staff);
  await call('POST','/admin'+route+'/refund',{amountPence:250,reason:'Training partial refund'},staff);
  const ledger=(await call('GET','/admin/stock/export?view=movements&sku='+sku,undefined,staff)).payload;
  assert.ok(ledger.includes('TR-001') && ledger.includes(orderId));
  if (engine==='sqlite') {
    const archive=path.join(run,'backup.sqlite');
    runRecovery(['sqlite-backup',sqlitePath,archive]);
    runRecovery(['sqlite-restore',archive,path.join(run,'restored.sqlite')]);
    output={databaseUrl:'',sqlitePath:path.join(run,'restored.sqlite')};
  } else {
    const archive=path.join(run,'backup.pgcustom');
    runRecovery(['pg-backup',archive]);
    const restored=runRecovery(['pg-restore',archive]);
    const url=new URL(adminUrl); url.pathname='/'+restored.restored;
    output={databaseUrl:url.href};
  }
} finally {await app.close();}

// Read the object inventory from the recovered database and archive bytes from the source store.
const mediaRunner=path.join(root,'scripts/ops/media-recovery.mjs');
const mediaBackup=path.join(run,'media-snapshot');
const mediaTarget=path.join(run,'restored-media');
for (const args of [['backup',mediaBackup],['restore',mediaBackup,mediaTarget]]) {
  const cmd=spawnSync(process.execPath,[mediaRunner,...args],{env:{...process.env,DATABASE_URL:output.databaseUrl,SILVER_SQLITE_PATH:output.sqlitePath??''},encoding:'utf8',windowsHide:true});
  if (cmd.status!==0) throw Error(cmd.stderr||'Media backup or restore failed');
  console.log(cmd.stdout.trim());
}
process.env.SM_MEDIA_DIR=path.join(run,'restored-media');
const replica=await buildApp({...settings,...output});
try {
  const call=http(replica);
  const docs=(await call('GET','/orders/'+orderId+'/documents',undefined,token)).json();
  assert.equal(docs.order.refundedPence,250);
  assert.deepEqual(docs.documents.map(d=>d.type).sort(),['credit-note','receipt']);
  const restored=(await call('GET','/admin/stock?sku=REHEARSAL-01',undefined,{cookie})).json();
  assert.ok(restored.items.some(l=>l.quarantined && l.quantity===1 && l.serial==='TR-001'));
  assert.ok(restored.movements.some(m=>m.type==='return' && m.orderId===orderId));
  assert.deepEqual((await call('GET','/admin/media/'+evidenceId+'/content',undefined,{cookie})).rawPayload,pdf);
  assert.equal((await replica.inject({method:'GET',url:'/api/v1/media/'+evidenceId})).statusCode,404);
  console.log('Restored order, payment, refund, shipment, serialized quarantine and private attachment verified via the API.');
} finally {await replica.close();}
