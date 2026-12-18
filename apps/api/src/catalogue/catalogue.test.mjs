import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import pg from 'pg';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import sharp from 'sharp';
import { createImageProject } from '../../../../packages/contracts/media-project.mjs';
import { openDatabase } from '../../../../packages/database/connection.mjs';
import catalogue, { initCatalogue, quoteProduct, reserveStock, validateReservation, releaseStock, dispatchStock, quarantineReturn } from './index.mjs';
import { createMediaStorage } from './media.mjs';
import { prepareImage } from './image-upload.mjs';
import { changeLot } from './inventory.mjs';

async function fixture(t,seed=true,development=true,mediaStorage) {
  // An optional PostgreSQL run uses a fresh, test-owned database for each fixture.
  const adminUrl=process.env.SILVER_TEST_POSTGRES_ADMIN_URL;
  let databaseUrl, admin, name;
  if (adminUrl) {
    admin=new pg.Client({connectionString:adminUrl});
    await admin.connect();
    name='silver_catalogue_test_'+randomBytes(8).toString('hex');
    await admin.query('CREATE DATABASE "'+name+'" TEMPLATE template0');
    const target=new URL(adminUrl); target.pathname='/'+name;
    databaseUrl=target.href;
  }
  const db=await openDatabase({sqlitePath:':memory:',databaseUrl});
  const dir=await mkdtemp(path.join(tmpdir(),'silver-medical-media-'));
  const app=Fastify();
  app.decorate('db',db);
  app.decorate('settings',{development});
  app.decorate('requireStaff',(...roles)=>async (req,reply)=>{
    const role=req.headers['x-fixture-role'];
    if (role!=='admin' && !roles.includes(role)) return reply.code(403).send();
    req.user={id:'test-staff',role};
    req.staff=req.user;
  });
  await initCatalogue(db,{seed});
  await app.register(catalogue,{prefix:'/api/v1',mediaStorage:mediaStorage??createMediaStorage({SM_MEDIA_DIR:dir})});
  await app.ready();
  t.after(async ()=>{
    await app.close();await db.close();await rm(dir,{recursive:true,force:true});
    if (admin) {try {await admin.query('DROP DATABASE "'+name+'"');} finally {await admin.end();}}
  });
  const request=(method,url,payload,role='admin',extra={})=>app.inject({method,url:'/api/v1'+url,payload,headers:{'x-fixture-role':role,...extra}});
  return {db,request,dir};
}

test('sample catalogue exposes approved projections and independent market, buyer and feed gates',async t=>{
  const {db,request}=await fixture(t);
  await initCatalogue(db,{seed:true});
  const list=(await request('GET','/catalog/products?limit=5')).json();
  assert.equal(list.total,10); assert.equal(list.items.length,5);
  assert.equal((await request('GET','/catalog/products?available=false')).json().items[0].sku,'SM-DG-102');
  assert.equal((await request('GET','/catalog/products?available=true&query=sm-dg-101')).json().total,1);
  assert.equal((await request('GET','/catalog/products?family=exam-gloves')).json().total,2);
  assert.equal((await request('GET','/catalog/products/SM-DG-101')).json().stock,18);
  assert.equal((await request('GET','/catalog/products/stethoscope')).json().evidenceRef,undefined);
  assert.equal((await request('GET','/catalog/feed')).json().total,0);
  assert.equal((await request('GET','/catalog/products?territory=NI')).json().total,0);
  await assert.rejects(quoteProduct(db,'SM-DN-501',{}),{statusCode:409});
  assert.equal((await quoteProduct(db,'SM-DN-501',{professional:true})).sku,'SM-DN-501');
  await assert.rejects(quoteProduct(db,'SM-DG-101',{provider:'paypal'}),{statusCode:409});
});

test('staff media library pages by stable cursor and revalidates immutable thumbnails',async t=>{
  const {request}=await fixture(t);
  const sku='SM-DG-101';
  const folders='/admin/media/folders';
  assert.deepEqual((await request('GET',folders)).json().items,[]);
  const source=await sharp({create:{width:60,height:35,channels:3,background:'#455e64'}}).png().toBuffer();
  for (const filename of ['front.png','back.png','detail.png']) {
    const result=await request('POST','/admin/media',{sku,kind:'image',filename,data:source.toString('base64')});
    assert.equal(result.statusCode,201,result.payload);
  }
  const first=(await request('GET','/admin/media/library?q=stethoscope&limit=2')).json();
  assert.equal(first.items.length,2);
  assert.ok(first.nextCursor);
  const second=(await request('GET','/admin/media/library?q=stethoscope&limit=2&cursor='+first.nextCursor)).json();
  assert.equal(second.items.length,1);
  assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.items,...second.items].map(row=>row.id)).size,3);
  assert.deepEqual((await request('GET',folders+'?q='+sku)).json(),{
    items:[{sku,name:'Dual-head stethoscope',fileCount:3}],hasMore:false,
  });
  assert.equal((await request('GET',folders,undefined,'warehouse')).statusCode,403);
  const oldest=(await request('GET','/admin/media/library?sku='+sku+'&sort=oldest&limit=2')).json();
  assert.deepEqual(oldest.items.map(row=>row.id),[second.items[0].id,first.items[1].id]);
  const remaining=(await request('GET','/admin/media/library?sku='+sku+'&sort=oldest&limit=2&cursor='+oldest.nextCursor)).json();
  assert.equal(remaining.items[0].id,first.items[0].id);
  const path='/admin/media/'+first.items[0].id+'/content?size=thumb';
  const thumbnail=await request('GET',path);
  assert.equal(thumbnail.statusCode,200);
  assert.equal((await request('GET',path,undefined,'admin',{'if-none-match':thumbnail.headers.etag})).statusCode,304);
  assert.equal((await request('GET','/admin/media/library',undefined,'warehouse')).statusCode,403);
});

test('staff catalogue sorts before pagination and lists categories independently of filters',async t=>{
  const {request}=await fixture(t);
  const departments=await request('GET','/admin/product-departments',undefined,'warehouse');
  assert.equal(departments.statusCode,200);
  assert.deepEqual(departments.json().departments,['dental','human','veterinary']);
  assert.equal((await request('GET','/admin/product-departments',undefined,'customer')).statusCode,403);
  const url='/admin/products?department=diagnostics&status=approved&q=SM-DG&limit=1';
  const first=await request('GET',url+'&sort=stock-low');
  assert.equal(first.statusCode,200,first.payload);
  assert.equal(first.json().total,2);
  assert.equal(first.json().items[0].sku,'SM-DG-102');
  const second=await request('GET',url+'&sort=stock-low&offset=1');
  assert.equal(second.json().items[0].sku,'SM-DG-101');
  for (const sort of ['stock-high','za','low']) {
    const result=await request('GET',url+'&sort='+sort);
    assert.equal(result.statusCode,200,result.payload);
    assert.equal(result.json().items[0].sku,sort==='za'?'SM-DG-102':'SM-DG-101');
  }
  assert.equal((await request('GET','/catalog/products?sort=stock-high')).statusCode,400);
});

test('catalogue taxonomy keeps four icon-backed levels and exposes approved branches by territory',async t=>{
  const {db,request}=await fixture(t,false);
  const endpoint='/admin/catalogue/taxonomy';
  const create=async (name,parentId,icon)=>{
    const result=await request('POST',endpoint,{name,parentId,icon});
    assert.equal(result.statusCode,201,result.payload);
    return result.json();
  };
  const department=(await request('GET',endpoint)).json().items.find(node=>node.id==='human');
  assert.equal(department.name,'Human');
  assert.equal((await request('POST',endpoint,{name:'Extra department'})).statusCode,400);
  const category=await create('Injection and infusion',department.id,'syringe');
  const subcategory=await create('Syringes and pens',category.id,'subcategory');
  const type=await create('Disposable syringes',subcategory.id,'type');
  assert.deepEqual([department,category,subcategory,type].map(node=>node.depth),[0,1,2,3]);
  assert.equal(type.department,department.slug);
  assert.equal((await request('POST',endpoint,{name:'Fifth level',parentId:type.id})).statusCode,400);
  assert.equal((await request('POST',endpoint,{name:'disposable syringes',parentId:subcategory.id})).statusCode,409);
  assert.equal((await request('POST',endpoint,{name:'Custom icon',parentId:department.id,icon:'unsupported'})).statusCode,400);
  assert.equal((await request('POST',endpoint,{name:'Warehouse',parentId:null},'warehouse')).statusCode,403);

  const product='/admin/products/TAXONOMY-SKU';
  const draft=await request('POST','/admin/products',{
    sku:'TAXONOMY-SKU',name:'Fixture pack',department:department.slug,taxonomyId:type.id,pack:'Box of 100',
    pricePence:500,regime:'ordinary',manufacturerRef:'TEST-MFR',
  });
  assert.equal(draft.statusCode,201,draft.payload);
  assert.equal(draft.json().taxonomyId,type.id);
  const crossDepartment=await request('PATCH',product,{department:'dental',taxonomyId:type.id});
  assert.equal(crossDepartment.statusCode,400,crossDepartment.payload);
  assert.equal((await request('GET',product)).json().department,department.slug);
  assert.equal((await request('GET','/admin/products?taxonomy='+category.id)).json().total,1);
  assert.ok(!(await request('GET','/catalog/taxonomy')).json().items.some(node=>node.id===department.id));

  const approval=await request('POST',product+'/review',{
    status:'approved',reason:'Fixture review',evidenceRef:'Fixture',territories:['GB'],providers:['local'],
  });
  assert.equal(approval.statusCode,200,approval.payload);
  assert.deepEqual((await request('GET','/catalog/taxonomy')).json().items.filter(node=>node.department===department.slug)
    .map(node=>node.id),[department.id,category.id,subcategory.id,type.id]);
  assert.equal((await request('GET','/catalog/products?taxonomy='+category.id)).json().items[0].sku,'TAXONOMY-SKU');
  assert.equal((await request('GET','/catalog/products?taxonomy='+category.id+'&territory=NI')).json().total,0);
  assert.ok(!(await request('GET','/catalog/taxonomy?territory=NI')).json().items.some(node=>node.id===type.id));
  const rename=await request('PATCH',endpoint+'/'+category.id,{version:category.version,name:'Clinical essentials',icon:'firstAid'});
  assert.equal(rename.statusCode,200,rename.payload);
  assert.equal((await request('PATCH',endpoint+'/'+category.id,{version:category.version,name:'Stale name'})).statusCode,409);
  await initCatalogue(db,{seed:true});
  const updated=(await request('GET',endpoint)).json().items.find(node=>node.id===category.id);
  assert.equal(updated.name,'Clinical essentials');
  assert.equal(updated.slug,category.slug);
  assert.equal(updated.icon,'firstAid');
});

test('three-department migration reassigns legacy products and preserves SKU media and deep custom branches',async t=>{
  const {db,request}=await fixture(t,false);
  await db.run("DELETE FROM catalog_seed_versions WHERE id='three-departments-v1'");
  const addNode=async (id,parent,depth,department,name)=>db.run(`INSERT INTO catalog_taxonomy_nodes
    (id,parent_id,depth,department,slug,name,icon) VALUES (?,?,?,?,?,?,'department')`,[id,parent,depth,department,id,name]);
  await addNode('clinical-supplies',null,0,'clinical-supplies','Clinical Supplies');
  await addNode('legacy-injection','clinical-supplies',1,'clinical-supplies','Injection & Infusion');
  await addNode('legacy-needles','legacy-injection',2,'clinical-supplies','Needles');
  await addNode('equipment',null,0,'equipment','Equipment');
  await addNode('manual-mobility','equipment',1,'equipment','Manual mobility');
  await addNode('adjustable','manual-mobility',2,'equipment','Adjustable');
  await addNode('lightweight','adjustable',3,'equipment','Lightweight');
  for (const [sku, department, node] of [
    ['LEGACY-NEEDLE','clinical-supplies','legacy-needles'],
    ['LEGACY-MOBILITY','equipment','lightweight'],
    ['SM-EQ-401','equipment',null],
  ]) {
    await db.run(`INSERT INTO catalog_products(sku,slug,department,name,pack,price_pence,created_at,updated_at)
      VALUES (?,?,?,?,?,100,'2026-01-01','2026-01-01')`, [sku,sku.toLowerCase(),department,sku,'Each']);
    if (node) await db.run('INSERT INTO catalog_taxonomy_assignments(sku,node_id) VALUES (?,?)',[sku,node]);
  }
  const source=await sharp({create:{width:16,height:16,channels:3,background:'#455e64'}}).png().toBuffer();
  const upload=await request('POST','/admin/media',{
    sku:'LEGACY-MOBILITY',kind:'image',filename:'fixture.png',data:source.toString('base64'),
  });
  assert.equal(upload.statusCode,201,upload.payload);
  const mediaBefore=await db.all("SELECT * FROM catalog_media WHERE sku='LEGACY-MOBILITY'");
  await initCatalogue(db);
  await initCatalogue(db);
  const nodes=(await request('GET','/admin/catalogue/taxonomy')).json().items;
  assert.deepEqual(nodes.filter(node=>node.depth===0).map(node=>node.id),['dental','human','veterinary']);
  const needles=nodes.find(node=>node.name==='Needles' && node.department==='human');
  const mobility=nodes.find(node=>node.id==='lightweight');
  assert.equal(mobility.depth,3);
  assert.equal(mobility.department,'human');
  for (const [sku,node] of [['LEGACY-NEEDLE',needles],['LEGACY-MOBILITY',mobility],
    ['SM-EQ-401',nodes.find(node=>node.name==='Digital Blood Pressure Monitors')]]) {
    assert.equal((await request('GET','/admin/products/'+sku)).json().taxonomyId,node.id);
    assert.equal((await request('GET','/admin/products?taxonomy='+node.id)).json().items[0].sku,sku);
  }
  assert.deepEqual(await db.all("SELECT * FROM catalog_media WHERE sku='LEGACY-MOBILITY'"),mediaBefore);
});

test('draft intake, validated CSV, independent review, edits and private media controls',async t=>{
  const {request}=await fixture(t,false);
  const csv='sku,name,department,pack,pricePence,manufacturerRef,regime\r\nONE,"Product, A",ordinary,Box,525,ABC,ordinary\r\nTWO,Bad,ordinary,Box,no,DEF,ordinary';
  const preview=(await request('POST','/admin/imports',{csv})).json();
  assert.equal(preview.created,0); assert.deepEqual(preview.rows.map(r=>r.status),['valid','error']);
  assert.equal((await request('POST','/admin/imports',{csv,dryRun:false})).json().created,1);
  assert.equal((await request('POST','/admin/imports',{csv,dryRun:false})).json().rows[0].status,'duplicate');
  assert.equal((await request('GET','/catalog/products/ONE')).statusCode,404);
  const art=await sharp({create:{width:30,height:22,channels:3,background:'#288abb'}}).png().toBuffer();
  const media=(await request('POST','/admin/media',{sku:'ONE',kind:'image',filename:'photo.png',data:art.toString('base64')})).json();
  assert.ok(media.id,JSON.stringify(media)); assert.equal(media.mime,'image/webp');
  assert.equal((await request('GET','/media/'+media.id)).statusCode,404);
  const evidence=(await request('POST','/admin/media',{sku:'ONE',kind:'evidence',filename:'supplier.pdf',data:Buffer.from('%PDF-1.7\n%%EOF').toString('base64')})).json();
  const document=(await request('POST','/admin/media',{sku:'ONE',kind:'document',filename:'Product leaflet.pdf',data:Buffer.from('%PDF-1.7\n%%EOF').toString('base64')})).json();
  assert.equal((await request('GET','/media/'+document.id)).statusCode,404);
  assert.equal((await request('GET','/media/'+evidence.id)).statusCode,404);
  assert.equal((await request('GET','/admin/media/'+evidence.id+'/content',undefined,'warehouse')).statusCode,403);
  const auth={status:'approved',reason:'Reviewed test record',territories:['GB'],providers:['local'],evidenceRef:'test evidence',feedApproved:true};
  auth.evidenceRef='media:'+media.id;
  assert.equal((await request('POST','/admin/products/ONE/review',auth)).statusCode,400);
  auth.evidenceRef='media:'+evidence.id;
  const first=await request('POST','/admin/products/ONE/review',auth);
  assert.equal(first.statusCode,200,first.payload);
  assert.equal((await request('GET','/media/'+media.id+'?size=thumb')).headers['content-type'],'image/webp');
  assert.equal((await request('GET','/admin/media/'+evidence.id+'/content')).headers['content-type'],'application/pdf');
  const receipt={sku:'ONE',lot:'L1',location:'A',quantity:1};
  await request('POST','/admin/receipts',receipt,'warehouse',{'idempotency-key':'receipt1'});
  const again=await request('POST','/admin/receipts',receipt,'warehouse',{'idempotency-key':'receipt1'});
  assert.equal(again.json().duplicate,true);
  const record=(await request('GET','/catalog/products/ONE')).json(); assert.equal(record.stock,1);
  assert.deepEqual(record.documents,[{id:document.id,filename:'Product leaflet.pdf',url:'/api/v1/media/'+document.id}]);
  assert.equal((await request('GET','/media/'+document.id)).headers['content-type'],'application/pdf');
  assert.equal(record.evidenceRef,undefined);
  assert.equal((await request('GET','/media/'+evidence.id)).statusCode,404);
  assert.equal((await request('GET','/catalog/feed')).json().total,1);
  const stale=await request('PATCH','/admin/products/ONE',{version:1,pricePence:830});
  assert.equal(stale.statusCode,409);
  assert.equal((await request('PATCH','/admin/products/ONE',{pricePence:830})).statusCode,200);
  assert.equal((await request('GET','/catalog/feed')).json().total,0);
  assert.equal((await request('GET','/media/'+media.id)).statusCode,404);
  assert.equal((await request('POST','/admin/media/'+document.id+'/withdraw',{reason:'New revision required'})).statusCode,200);
  assert.equal((await request('POST','/admin/products/ONE/review',auth)).statusCode,200);
  assert.deepEqual((await request('GET','/catalog/products/ONE')).json().documents,[]);
  assert.equal((await request('GET','/media/'+document.id)).statusCode,404);
  assert.equal((await request('GET','/admin/media/'+document.id+'/content')).headers['content-type'],'application/pdf');
});

test('serialized receipts, specific returns and stock export preserve the unit trace',async t=>{
  const {db,request}=await fixture(t,false);
  await request('POST','/admin/products',{sku:'SER',name:'Serial example',department:'ordinary',pack:'Each',pricePence:250,regime:'ordinary',manufacturerRef:'123'});
  await request('POST','/admin/products/SER/review',{status:'approved',reason:'Test',evidenceRef:'fixture',territories:['GB'],providers:['local']});
  const intake={sku:'SER',lot:'Batch',location:'Receive',quantity:1,serial:'SN-01'};
  assert.equal((await request('POST','/admin/receipts',{...intake,quantity:2})).statusCode,400);
  const first=(await request('POST','/admin/receipts',intake)).json();
  assert.equal((await request('POST','/admin/receipts',intake)).statusCode,409);
  await request('POST','/admin/receipts',{...intake,serial:'SN-02'});
  await db.transaction(tx=>reserveStock(tx,'serial-order','SER',2,{}));
  const shipped=await db.transaction(tx=>dispatchStock(tx,'serial-order'));
  assert.deepEqual(shipped.map(s=>s.serial).sort(),['SN-01','SN-02']);
  await assert.rejects(db.transaction(tx=>quarantineReturn(tx,'serial-order','SER',1,'test')),{statusCode:400});
  await db.transaction(tx=>quarantineReturn(tx,'serial-order','SER',1,'test',first.id));
  const stock=(await request('GET','/admin/stock?sku=SER')).json();
  assert.ok(stock.items.some(l=>l.quarantined && l.quantity===1 && l.serial==='SN-01'));
  assert.equal((await request('POST','/admin/stock/'+first.id+'/adjust',{delta:1,reason:'Recount'})).statusCode,409);
  const data=(await request('GET','/admin/stock/export?view=movements&sku=SER')).payload;
  assert.ok(data.includes('serial-order') && data.includes('SN-02'));
});

test('structured draft approval, barcode search and source-scoped stock preserve the SKU history',async t=>{
  const {db,request}=await fixture(t,false);
  const manifest=JSON.parse(await readFile(new URL('../../../../docs/templates/SILVER_MEDICAL_PRODUCT_SCHEMA_V1_EXAMPLE.json',import.meta.url),'utf8'));
  const sku='DEMO-TIP-BOX';
  const item=manifest.skus.find(row=>row.sku===sku);
  manifest.skus=[item];
  const source={id:'label-reference',kind:'physical_label',title:'Fixture label',locator:'urn:test:label',access:'internal',checkedOn:'2026-12-05'};
  manifest.sources.push(source,{...source,id:'editor-evidence'},{...source,id:'editor-photo-rights'});
  item.identifiers.push({type:'gtin',value:'00000000000017',sourceIds:[source.id],verification:'verified'},
    {type:'mpn',value:'TIP-850-QA',issuerId:'demo-maker',sourceIds:[source.id],verification:'verified'});
  manifest.supplyLanes[0].id='editor-lane';
  manifest.documents[0].id='editor-evidence';
  manifest.documents[0].sourceId='editor-evidence';
  manifest.listings[0].summary='Fixture tips, box of 850';
  manifest.listings[0].documentIds=['editor-evidence'];
  manifest.eligibility=manifest.eligibility.slice(0,1);
  Object.assign(manifest.eligibility[0],{supplyLaneId:'editor-lane',profiles:[{route:'ordinary_goods',evidenceIds:['editor-evidence'],assessmentSourceIds:['editor-evidence']}]});
  const payload={sku,name:'Example accessory',department:'diagnostics',pack:'Box of 850',manufacturerRef:'TIP-850-QA',
    regime:'ordinary',pricePence:3000,catalogue:manifest};
  const invalid=structuredClone(payload);
  invalid.catalogue.skus[0].identifiers[0].value='00000000000019';
  assert.equal((await request('POST','/admin/products',invalid)).statusCode,400);
  assert.equal((await request('GET','/admin/products/'+sku)).statusCode,404);
  const draft=await request('POST','/admin/products',payload);
  assert.equal(draft.statusCode,201,draft.payload);
  assert.equal(draft.json().catalogue.skus[0].revision,1);
  const duplicate=structuredClone(payload);
  duplicate.sku='SECOND';
  duplicate.catalogue.skus[0].sku='SECOND';
  for (const key of ['supplyLanes','documents','listings','relationships','eligibility','offers']) delete duplicate.catalogue[key];
  assert.equal((await request('POST','/admin/products',duplicate)).statusCode,409);
  assert.equal((await request('GET','/admin/products/SECOND')).statusCode,404);
  const photo=await sharp({create:{width:24,height:24,channels:3,background:'#288abb'}}).png().toBuffer();
  await request('POST','/admin/media',{sku,kind:'image',filename:'fixture.png',data:photo.toString('base64')});
  const review={status:'approved',reason:'Fixture review',territories:['GB'],providers:['local'],evidenceRef:'fixture',approvePreparedScope:true};
  const approved=await request('POST','/admin/products/'+sku+'/review',review);
  assert.equal(approved.statusCode,200,approved.payload);
  assert.equal(approved.json().catalogue.skus[0].revision,2);
  const receipt={sku,lot:'L1',location:'A',quantity:2};
  assert.equal((await request('POST','/admin/receipts',receipt,'warehouse')).statusCode,400);
  assert.equal((await request('POST','/admin/receipts',{...receipt,supplyLane:'editor-lane'},'warehouse')).statusCode,201);
  assert.equal((await quoteProduct(db,sku,{quantity:1})).stock,2);
  const exact=(await request('GET','/catalog/products?q=00000000000017')).json();
  assert.equal(exact.total,1);
  assert.equal(exact.items[0].productData.gtin,'00000000000017');
  assert.equal(exact.items[0].catalogue,undefined);
  assert.equal((await request('GET','/catalog/products/'+sku+'?territory=NI')).statusCode,404);
  const changed=approved.json().catalogue;
  changed.skus[0].pack.quantity=900;
  assert.equal((await request('PATCH','/admin/products/'+sku,{version:approved.json().version,catalogue:changed})).statusCode,409);
  assert.equal((await request('GET','/catalog/products/'+sku)).statusCode,200);
});

test('catalogue JSON batch previews without writes and imports dependent packs atomically',async t=>{
  const {request}=await fixture(t,false);
  const catalogue=JSON.parse(await readFile(new URL('../../../../docs/templates/SILVER_MEDICAL_PRODUCT_SCHEMA_V1_EXAMPLE.json',import.meta.url),'utf8'));
  const path='/admin/imports/catalogue';
  const preview=await request('POST',path,{catalogue});
  assert.equal(preview.statusCode,200,preview.payload);
  assert.equal(preview.json().rows.length,5);
  assert.equal((await request('GET','/admin/products')).json().total,0);
  const invalid=structuredClone(catalogue);
  invalid.skus.find(row=>row.pack.child).pack.child.sku='MISSING';
  assert.equal((await request('POST',path,{catalogue:invalid,dryRun:false})).statusCode,400);
  assert.equal((await request('GET','/admin/products')).json().total,0);
  const result=await request('POST',path,{catalogue,dryRun:false});
  assert.equal(result.statusCode,200,result.payload);
  assert.equal(result.json().created,5);
  const item=(await request('GET','/admin/products/DEMO-GLOVE-M-CASE')).json();
  assert.equal(item.catalogue.skus[0].pack.child.sku,'DEMO-GLOVE-M-BOX');
  assert.equal((await request('GET','/catalog/products')).json().total,0);
  assert.equal((await request('POST',path,{catalogue,dryRun:false})).statusCode,409);
  assert.equal((await request('GET','/admin/products')).json().total,5);
});

test('automatic SKUs share a durable serial and retries return the same draft',async t=>{
  const {db,request}=await fixture(t,false);
  const path='/admin/products';
  const details={name:'Vitamin B₁₂®',department:'human',pack:'Each',pricePence:900};
  const create=(payload, key)=>request('POST',path,payload,'admin',{'idempotency-key':key});
  const one=await create(details,'same-draft');
  assert.equal(one.statusCode,201,one.payload);
  assert.equal(one.json().sku,'SMH000001');
  assert.equal(one.json().name,details.name);
  assert.equal(one.json().slug,'vitamin-b12');
  const retry=await create(details,'same-draft');
  assert.equal(retry.statusCode,200,retry.payload);
  assert.equal(retry.json().sku,one.json().sku);
  const departments=['dental','veterinary'];
  const concurrent=await Promise.all(departments.map(department=>create({...details,department},department)));
  for (const [index,response] of concurrent.entries()) {
    assert.equal(response.statusCode,201,response.payload);
    assert.match(response.json().sku,index===0 ? /^SMD/ : /^SMV/);
    assert.equal(response.json().slug,'vitamin-b12-'+response.json().sku.toLowerCase());
  }
  assert.deepEqual(concurrent.map(row=>row.json().sku.slice(3)).sort(),['000002','000003']);
  await initCatalogue(db);
  const override=await create({...details,name:'Model X²™',slug:'custom-slug'},'slug-override');
  assert.equal(override.json().sku,'SMH000004');
  assert.equal(override.json().slug,'custom-slug');
  const moved=await request('PATCH',path+'/SMH000004',{department:'dental'});
  assert.equal(moved.json().sku,'SMH000004');
  assert.equal(moved.json().department,'dental');
});

test('dropshipping details stay private and rich descriptions round-trip as structured content',async t=>{
  const {db,request}=await fixture(t,false);
  const descriptionContent={type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'Product details'}]},{
    type:'paragraph',content:[{type:'text',text:'Useful information',marks:[{type:'bold'},{type:'italic'},
      {type:'link',attrs:{href:'https://example.test/specification',target:'_blank'}}]}],
  }]};
  const draft={
    name:'Model X²™',department:'human',pack:'Each',pricePence:400,regime:'ordinary',manufacturerRef:'TEST-X2',
    fulfilmentMethod:'dropshipping',supplierSku:'VENDOR-012',supplierUrl:'https://source.example.test/model-x2',
    descriptionContent,
  };
  assert.equal((await request('POST','/admin/products',{...draft,supplierSku:''})).statusCode,400);
  assert.equal((await request('POST','/admin/products',{...draft,supplierUrl:'invalid'})).statusCode,400);
  const invalid=structuredClone(draft);
  invalid.descriptionContent.content[1].content[0].marks[2].attrs.href='file:///example';
  assert.equal((await request('POST','/admin/products',invalid)).statusCode,400);
  const created=await request('POST','/admin/products',draft);
  assert.equal(created.statusCode,201,created.payload);
  const product=created.json();
  assert.equal(product.slug,'model-x2');
  assert.equal(product.supplierSku,draft.supplierSku);
  assert.equal(product.description,'Product details\nUseful information');
  assert.deepEqual(product.descriptionContent.content[1].content[0].marks[2].attrs,{href:'https://example.test/specification'});
  const warehouse=await request('GET','/admin/products/'+product.sku,undefined,'warehouse');
  assert.equal(warehouse.json().supplierUrl,undefined);
  const approved=await request('POST','/admin/products/'+product.sku+'/review',{
    status:'approved',reason:'Fixture review',evidenceRef:'fixture',territories:['GB'],providers:['local'],
  });
  assert.equal(approved.statusCode,200,approved.payload);
  const published=(await request('GET','/catalog/products/'+product.slug)).json();
  assert.deepEqual(published.descriptionContent,product.descriptionContent);
  assert.equal(published.supplierSku,undefined);
  assert.equal(published.supplierUrl,undefined);
  await assert.rejects(quoteProduct(db,product.sku,{}),{statusCode:409});
  assert.equal((await request('POST','/admin/receipts',{sku:product.sku,lot:'L1',location:'A',quantity:1})).statusCode,409);
});

test('authored pack finds one matching inner SKU and requires a choice for multiple matches',async t=>{
  const {request}=await fixture(t,false);
  const fixtureData=JSON.parse(await readFile(new URL('../../../../docs/templates/SILVER_MEDICAL_PRODUCT_SCHEMA_V1_EXAMPLE.json',import.meta.url),'utf8'));
  const sample=fixtureData.skus.find(row=>row.sku==='DEMO-GLOVE-M-BOX');
  const document=(level, unit, quantity)=>({
    schemaVersion:fixtureData.schemaVersion, parties:fixtureData.parties, sources:fixtureData.sources,
    templates:fixtureData.templates,families:fixtureData.families,categories:fixtureData.categories,
    skus:[{...sample,sku:'NEW-PRODUCT',status:'draft',identifiers:[],pack:{level,configuration:'homogeneous_pack',unit,quantity}}],
  });
  const pack={department:'human',name:'Examination gloves',pack:'Box of 100',family:'exam-gloves',variant:'Medium',pricePence:500,
    catalogue:document('box','glove',100),containedPackLevel:'each'};
  const box=await request('POST','/admin/products',pack);
  assert.equal(box.statusCode,201,box.payload);
  assert.equal(box.json().catalogue.skus[0].pack.child,undefined);
  const inner=box.json().sku;
  assert.equal(box.json().catalogue.skus[0].sku,inner);
  const outer={...pack,name:'Gloves case',pack:'Case of 10 boxes',catalogue:document('case','box',10),containedPackLevel:'box'};
  const single=await request('POST','/admin/products',outer);
  assert.equal(single.statusCode,201,single.payload);
  assert.deepEqual(single.json().catalogue.skus[0].pack.child,{sku:inner,quantity:10});
  assert.equal(single.json().containedPackLevel,'box');
  const other=await request('POST','/admin/products',{...pack,name:'Another box of gloves'});
  assert.equal(other.statusCode,201,other.payload);
  const ambiguous=await request('POST','/admin/products',outer);
  assert.equal(ambiguous.statusCode,400,ambiguous.payload);
  outer.catalogue.skus[0].pack={level:'case',configuration:'homogeneous_pack',child:{sku:inner,quantity:10}};
  const chosen=await request('POST','/admin/products',outer);
  assert.equal(chosen.statusCode,201,chosen.payload);
  assert.equal(chosen.json().catalogue.skus[0].pack.child.sku,inner);
  assert.equal(chosen.json().sku,'SMH000004');
});

test('last unit, expired/held lots, reservation release and quarantined returns preserve balances',async t=>{
  const {db,request}=await fixture(t,false);
  await request('POST','/admin/products',{sku:'STOCK',name:'Stock test',department:'ordinary',pack:'Each',pricePence:250,regime:'ordinary',manufacturerRef:'123'});
  await request('POST','/admin/products/STOCK/review',{status:'approved',reason:'Test controls',evidenceRef:'fixture',territories:['GB'],providers:['local']});
  await request('POST','/admin/receipts',{sku:'STOCK',lot:'EXPIRED',expiry:'2001-02-01',quantity:300,location:'Testing'});
  const receipt=(await request('POST','/admin/receipts',{sku:'STOCK',lot:'OK',quantity:1,location:'Testing'})).json();
  const reserve=id=>db.transaction(tx=>reserveStock(tx,id,'STOCK',1,{}));
  const attempts=await Promise.allSettled([reserve('A'),reserve('B')]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),['fulfilled','rejected']);
  const winner=attempts[0].status==='fulfilled'?'A':'B';
  assert.equal((await quoteProduct(db,'STOCK',{})).stock,0);
  await db.transaction(tx=>changeLot(tx,receipt.id,{quarantined:true,reason:'Inspection'},'operator'));
  await assert.rejects(db.transaction(tx=>validateReservation(tx,winner,{})),{statusCode:409});
  await assert.rejects(db.transaction(tx=>dispatchStock(tx,winner)),{statusCode:409});
  await db.transaction(tx=>releaseStock(tx,winner)); await db.transaction(tx=>releaseStock(tx,winner));
  await db.transaction(tx=>changeLot(tx,receipt.id,{quarantined:false,reason:'Cleared'},'operator'));
  await reserve('C');
  await db.transaction(tx=>validateReservation(tx,'C',{}));
  await db.transaction(tx=>dispatchStock(tx,'C'));
  await db.transaction(tx=>quarantineReturn(tx,'C','STOCK',1,'operator'));
  await assert.rejects(db.transaction(tx=>quarantineReturn(tx,'C','STOCK',1,'operator')),{statusCode:409});
  assert.equal((await quoteProduct(db,'STOCK',{})).stock,0);
  const stock=(await request('GET','/admin/stock?sku=STOCK')).json();
  assert.equal(stock.items.find(row=>row.quarantined).quantity,1);
  assert.ok(stock.movements.some(row=>row.orderId==='C' && row.type==='dispatch'));
});

test('production catalogue omits pre-existing synthetic records from every public listing',async t=>{
  const {request}=await fixture(t,true,false);
  for (const path of ['/catalog/products','/catalog/products?q=SM-DG','/catalog/feed']) {
    assert.equal((await request('GET',path)).json().total,0);
  }
  assert.equal((await request('GET','/catalog/products/SM-DG-101')).statusCode,404);
  assert.equal((await request('GET','/admin/products/SM-DG-101')).json().sample,true);
  const approval={status:'approved',reason:'test',evidenceRef:'fixture',territories:['GB'],providers:['local']};
  assert.equal((await request('POST','/admin/products/SM-DG-101/review',approval)).statusCode,400);
});

test('SKU-specific professional entitlements close checkout after revocation',async t=>{
  const {db,request}=await fixture(t,false);
  await request('POST','/admin/products',{sku:'RESTRICTED',name:'Test',department:'ordinary',pack:'Each',pricePence:250,
    regime:'device',manufacturerRef:'123',professional:true,requiredEntitlement:'PRO-CODE'});
  const auth={status:'approved',reason:'Training data',evidenceRef:'test',territories:['GB'],providers:['local']};
  assert.equal((await request('POST','/admin/products/RESTRICTED/review',auth)).statusCode,200);
  await assert.rejects(quoteProduct(db,'RESTRICTED',{professional:true}),{statusCode:409});
  await quoteProduct(db,'RESTRICTED',{professional:true,entitlements:['PRO-CODE']});
  await request('POST','/admin/products/RESTRICTED/review',{status:'held',reason:'Withdrawn'});
  await assert.rejects(quoteProduct(db,'RESTRICTED',{professional:true,entitlements:['PRO-CODE']}),{statusCode:409});
});

test('R2 adapter writes and reads byte-identical private objects via signed S3 requests',async t=>{
  const objects=new Map(), requests=[];
  const server=createServer(async(req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname;
    requests.push({method:req.method,key,auth:req.headers.authorization});
    if (req.method==='PUT') {
      const bytes=[]; for await(const chunk of req) bytes.push(chunk);
      objects.set(key,Buffer.concat(bytes));res.end();
    } else if (req.method==='GET' && objects.has(key)) {
      const data=objects.get(key);
      res.writeHead(200,{'content-length':data.length});res.end(data);
    } else if (req.method==='DELETE') {
      objects.delete(key);res.writeHead(204);res.end();
    } else {res.writeHead(404);res.end();}
  });
  await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  const port=server.address().port;
  const storage=createMediaStorage({SM_R2_ENDPOINT:'http://127.0.0.1:'+port,SM_R2_BUCKET:'test-bucket',
    SM_R2_ACCESS_KEY_ID:'local-test-id',SM_R2_SECRET_ACCESS_KEY:'local-test-key'});
  const key='evidence/test.pdf',bytes=Buffer.from('%PDF-1.4\n%%EOF');
  await storage.put(key,bytes,'application/pdf');
  assert.deepEqual(await storage.get(key),bytes);
  await storage.remove(key);
  assert.equal(objects.size,0);
  assert.deepEqual(requests.map(r=>r.method),['PUT','GET','DELETE']);
  assert.ok(requests.every(r=>r.key==='/test-bucket/'+key && r.auth.startsWith('AWS4-HMAC-SHA256 ')));
  const {request}=await fixture(t,false,true,storage);
  const sku='R2-GALLERY';
  await request('POST','/admin/products',{sku,name:'Gallery lamp',department:'equipment',pack:'Each',pricePence:400,regime:'ordinary',manufacturerRef:'M02'});
  const jpeg=await sharp({create:{width:850,height:425,channels:3,background:'blue'}}).jpeg().toBuffer();
  const add=async filename=>{
    const uploaded=await request('POST','/admin/media',{sku,kind:'image',filename,data:jpeg.toString('base64')});
    assert.equal(uploaded.statusCode,201,uploaded.payload);
    return uploaded.json();
  };
  const front=await add('front.jpg'),rear=await add('rear.jpg');
  assert.deepEqual([front.filename,rear.filename],['r2-gallery-R2-GALLERY-01.webp','r2-gallery-R2-GALLERY-02.webp']);
  assert.equal(objects.size,10);
  assert.deepEqual(objects.get('/test-bucket/image-sources/'+rear.id+'/original'),jpeg);
  assert.equal((await request('POST','/admin/media/'+rear.id+'/primary',{})).statusCode,200);
  assert.equal((await request('GET','/admin/media/'+rear.id)).json().filename,rear.filename);
  assert.equal((await request('POST','/admin/products/'+sku+'/review',{status:'approved',territories:['GB'],providers:['local'],evidenceRef:'fixture',reason:'Tested gallery'})).statusCode,200);
  const record=(await request('GET','/catalog/products/'+sku)).json();
  assert.deepEqual(record.images.map(i=>i.id),[rear.id,front.id]);
  const thumb=await request('GET',record.images[0].thumbUrl.replace('/api/v1',''));
  assert.deepEqual(thumb.rawPayload,objects.get('/test-bucket/images/'+rear.id+'-thumb.webp'));
  assert.equal((await sharp(thumb.rawPayload).metadata()).width,245);
  assert.deepEqual(record.images[0].sizes.map(size=>size.width),[245,500,750,1000]);
  await request('POST','/admin/media/'+rear.id+'/withdraw',{});
  assert.equal((await request('GET','/media/'+rear.id)).statusCode,404);
  assert.equal((await add('front.jpg')).filename,'r2-gallery-R2-GALLERY-03.webp');
});

test('local gallery persists previews, retains the primary, and only publishes approved territory images',async t=>{
  const {db,request,dir}=await fixture(t,false);
  const sku='GALLERY';
  const draft={sku,name:'Test lamp',department:'equipment',pack:'Each',pricePence:4000,regime:'ordinary',manufacturerRef:'M01'};
  const creationKey={'idempotency-key':'create-lamp'};
  const first=await request('POST','/admin/products',draft,'admin',creationKey);
  assert.equal(first.statusCode,201);
  assert.deepEqual((await request('POST','/admin/products',draft,'admin',creationKey)).json(),first.json());
  assert.equal((await request('POST','/admin/products',{...draft,name:'Other lamp'},'admin',creationKey)).statusCode,409);
  assert.equal((await request('POST','/admin/products',draft)).statusCode,409);
  const makePhoto=async colour=>(await sharp({create:{width:640,height:320,channels:3,background:colour}}).png().toBuffer()).toString('base64');
  const photo={sku,kind:'image',filename:'front.png',data:await makePhoto('red'),version:1};
  const firstKey={'idempotency-key':'front-image'};
  const denied=await request('POST','/admin/media',photo,'warehouse',firstKey);
  assert.equal(denied.statusCode,403);
  const uploads=await Promise.all([1,2].map(()=>request('POST','/admin/media',photo,'admin',firstKey)));
  assert.deepEqual(uploads.map(r=>r.statusCode).sort(),[200,201]);
  const front=uploads[0].json();
  assert.equal(uploads[1].json().id,front.id);
  assert.equal(front.primary,true);
  assert.equal(front.productVersion,2);
  const sidePhoto={...photo,filename:'side.png',data:await makePhoto('green')};
  assert.equal((await request('POST','/admin/media',sidePhoto,'admin',firstKey)).statusCode,409);
  assert.equal((await request('POST','/admin/media',sidePhoto)).statusCode,409);
  const side=(await request('POST','/admin/media',{...sidePhoto,version:2})).json();
  assert.equal(side.productVersion,3);
  assert.equal(side.primary,false);
  assert.equal((await readdir(path.join(dir,'images'))).length,8);
  assert.equal((await sharp(await readFile(path.join(dir,'images',front.id+'-thumb.webp'))).metadata()).width,245);
  assert.equal((await request('GET','/media/'+front.id)).statusCode,404);
  const admin=(await request('GET','/admin/media?sku='+sku)).json().items;
  assert.equal(admin.length,2);
  assert.equal(admin.find(m=>m.primary).id,front.id);
  assert.equal((await request('GET',side.thumbUrl.replace('/api/v1',''))).headers['content-type'],'image/webp');
  const approve=()=>request('POST','/admin/products/'+sku+'/review',{status:'approved',territories:['NI'],providers:['local'],evidenceRef:'fixture',reason:'Fixture photography reviewed'});
  assert.equal((await approve()).statusCode,200);
  const published=async()=>(await request('GET','/catalog/products/GALLERY?territory=NI')).json();
  let product=await published();
  assert.equal(product.image,'/api/v1/media/'+front.id+'?territory=NI');
  assert.deepEqual(product.images.map(m=>m.id),[front.id,side.id]);
  assert.deepEqual(product.images.map(m=>m.primary),[true,false]);
  for (const image of product.images) {
    assert.equal((await request('GET',image.url.replace('/api/v1',''))).statusCode,200);
    assert.equal((await request('GET',image.thumbUrl.replace('/api/v1',''))).headers['content-type'],'image/webp');
    assert.equal((await request('GET','/media/'+image.id)).statusCode,404);
    assert.equal((await request('GET','/media/'+image.id+'?territory=EU')).statusCode,404);
  }
  const item=(await request('GET','/catalog/products?territory=NI')).json().items[0];
  assert.equal(item.image,product.image);
  assert.deepEqual(item.sizes,product.images[0].sizes);
  assert.equal((await request('POST','/admin/media/'+side.id+'/primary',{version:2})).statusCode,409);
  const next=(await request('POST','/admin/media/'+side.id+'/primary',{version:4})).json();
  assert.equal(next.productVersion,5);
  assert.equal((await request('POST','/admin/media/'+side.id+'/primary',{version:4})).json().productVersion,5);
  assert.equal((await request('GET','/media/'+front.id+'?territory=NI')).statusCode,404);
  assert.equal((await approve()).statusCode,200);
  assert.deepEqual((await published()).images.map(m=>m.id),[side.id,front.id]);
  const removed=await request('POST','/admin/media/'+side.id+'/withdraw',{version:6});
  assert.equal(removed.json().productVersion,7);
  assert.equal((await request('POST','/admin/media/'+side.id+'/withdraw',{version:6})).json().productVersion,7);
  assert.equal((await request('POST','/admin/media/'+side.id+'/primary',{})).statusCode,404);
  await initCatalogue(db,{seed:false});
  assert.equal((await approve()).statusCode,200);
  product=await published();
  assert.deepEqual(product.images.map(m=>m.id),[front.id]);
  assert.equal(product.image,product.images[0].url);
  assert.equal((await request('GET','/media/'+side.id+'?territory=NI')).statusCode,404);
  assert.equal((await request('GET',side.url.replace('/api/v1',''))).statusCode,200);
  assert.equal((await request('POST','/admin/media/'+front.id+'/withdraw',{version:8})).json().productVersion,9);
  await approve();
  product=await published();
  assert.equal(product.image,'');
  assert.deepEqual(product.images,[]);
  assert.equal((await readdir(path.join(dir,'images'))).length,8);
});

test('product masters centre the full oriented image on opaque white at 1000 square',async()=>{
  const cases = [
    {width:1600,height:900,white:[500,200],ink:[3,225]},
    {width:30,height:60,white:[200,500],ink:[255,5]},
    {width:60,height:30,orientation:6,white:[795,500],ink:[745,990]},
    {width:1000,height:1000,alpha:true,white:[5,5],ink:[500,500]},
  ];
  for (const {width,height,orientation,alpha,white,ink} of cases) {
    let source = sharp({create:{width,height,channels:4,background:alpha?'#00000000':'#000000'}});
    if (alpha) source = source.composite([{input:await sharp({create:{width:500,height:500,channels:4,background:'#000000'}}).png().toBuffer()}]);
    const input = orientation ? await source.withMetadata({orientation}).jpeg().toBuffer() : await source.png().toBuffer();
    const saved = await prepareImage(input,'sample');
    assert.deepEqual(saved.sources.get('original'),input);
    const {data,info} = await sharp(saved.body).raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height,info.channels],[1000,1000,3]);
    function pixel([x,y]) { const offset=(y*info.width+x)*3; return [...data.subarray(offset,offset+3)]; }
    assert.ok(pixel(white).every(value=>value>=250));
    assert.ok(pixel(ink).every(value=>value<=5));
    assert.deepEqual(saved.formats.map(({width,height})=>[width,height]),[[245,245],[500,500],[750,750],[1000,1000]]);
  }
});

test('multipart image review persists editable originals and serves only registered WebP dimensions',async t=>{
  const {request}=await fixture(t,false);
  const sku='EDITABLE-GALLERY';
  const created=await request('POST','/admin/products',{sku,name:'Training lamp',department:'equipment',pack:'Each',
    pricePence:500,regime:'ordinary',manufacturerRef:'QA'});
  assert.equal(created.statusCode,201);
  const source=await sharp({create:{width:2200,height:1100,channels:3,background:'#335566'}}).jpeg().toBuffer();
  const layer=await sharp({create:{width:40,height:80,channels:4,background:'#00ff0080'}}).png().toBuffer();
  const output=await sharp(source).resize({width:1200}).webp().toBuffer();
  const project=createImageProject(1200,600,'original','Training lamp.jpg');
  project.layers.push({...project.layers[0],id:'detail',source:'detail',width:40,height:80,x:15,y:20});

  function postImage(metadata, image, sources, key) {
    const boundary='silver-test-'+randomBytes(12).toString('hex');
    const chunks=[Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n${JSON.stringify(metadata)}\r\n`)];
    for (const [name,data] of [['image',image],...Object.entries(sources).map(([id,data])=>['source-'+id,data])]) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`),data,Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    return request('POST','/admin/media',Buffer.concat(chunks),'admin',{
      'content-type':'multipart/form-data; boundary='+boundary,'idempotency-key':key,
    });
  }

  const meta={sku,filename:'training.webp',project,version:1};
  assert.equal((await postImage(meta,output,{original:source},'bad-sources')).statusCode,400);
  assert.equal((await postImage(meta,source,{original:source,detail:layer},'bad-size')).statusCode,400);
  const first=await postImage(meta,output,{original:source,detail:layer},'reviewed-image');
  assert.equal(first.statusCode,201,first.payload);
  const saved=first.json(), apiPath=path=>path.replace('/api/v1','');
  assert.equal(saved.filename,'editable-gallery-EDITABLE-GALLERY-01.webp');
  assert.equal((await postImage(meta,output,{detail:layer,original:source},'reviewed-image')).json().id,saved.id);
  const editor='/admin/media/'+saved.id+'/editor';
  assert.equal((await request('GET',editor,undefined,'warehouse')).statusCode,403);
  const descriptor=(await request('GET',editor)).json();
  assert.deepEqual(descriptor.project,{...project,background:'#ffffff'});
  for (const item of descriptor.sources) {
    const response=await request('GET',apiPath(item.url));
    assert.equal(response.headers['cache-control'],'no-store');
    assert.deepEqual(response.rawPayload,item.id==='original' ? source : layer);
  }
  assert.deepEqual(saved.sizes.map(item=>item.width),[245,500,750,1000]);
  for (const image of saved.sizes) {
    const response=await request('GET',apiPath(image.url));
    const actual=await sharp(response.rawPayload).metadata();
    assert.deepEqual([actual.width,actual.height,response.rawPayload.length],[image.width,image.height,image.bytes]);
  }
  assert.equal((await request('GET',apiPath(saved.url)+'?size=600')).statusCode,404);
  const large=await sharp(randomBytes(1600*1500*3),{raw:{width:1600,height:1500,channels:3}}).png({compressionLevel:0}).toBuffer();
  assert.ok(large.length>6*1024*1024);
  const unedited=await postImage({sku,filename:'large.png',version:2},large,{},'large-direct');
  assert.equal(unedited.statusCode,201,unedited.payload);
  assert.equal(unedited.json().filename,'editable-gallery-EDITABLE-GALLERY-02.webp');
  assert.equal((await postImage({sku,filename:'excessive.png'},Buffer.alloc(12*1024*1024+1),{},'too-large')).statusCode,413);
  assert.equal((await request('POST','/admin/products/'+sku+'/review',{status:'approved',territories:['GB'],providers:['local'],evidenceRef:'QA',reason:'Fixture review'})).statusCode,200);
  const publicRecord=(await request('GET','/catalog/products/'+sku)).json();
  assert.ok(publicRecord.images[0].sizes.every(size=>size.url.startsWith('/api/v1/media/')));
  assert.ok(!JSON.stringify(publicRecord).includes('editor-source'));
});

test('old selected photos migrate to the gallery without republishing superseded files',async t=>{
  const {db,request}=await fixture(t);
  const sku='SM-DG-101';
  for (const id of ['old-photo','selected-photo']) {
    await db.run("INSERT INTO catalog_media(id,sku,kind,filename,mime,bytes,actor,created_at) VALUES (?,?,'image',?,'image/webp',10,'legacy','2020-01-01')",[id,sku,id+'.png']);
  }
  await db.run('UPDATE catalog_products SET image=? WHERE sku=?',['/api/v1/media/selected-photo',sku]);
  await initCatalogue(db);
  const product=(await request('GET','/catalog/products/'+sku)).json();
  assert.deepEqual(product.images.map(i=>i.id),['selected-photo']);
  assert.equal((await request('GET','/media/old-photo')).statusCode,404);
  assert.equal((await request('GET','/admin/media?sku='+sku)).json().items.find(i=>i.id==='old-photo').withdrawn,true);
});

test('staff can clear only the selected built-in sample photo, with version and publication checks',async t=>{
  const {request}=await fixture(t);
  const sku='SM-DG-101';
  const path='/admin/products/'+sku+'/remove-fixture-image';
  assert.equal((await request('POST',path,{version:1},'warehouse')).statusCode,403);
  assert.equal((await request('POST',path,{})).statusCode,400);
  assert.equal((await request('POST',path,{version:42})).statusCode,409);
  assert.deepEqual((await request('POST',path,{version:1})).json(),{ok:true,productVersion:2});
  assert.deepEqual((await request('POST',path,{version:1})).json(),{ok:true,productVersion:2});
  const product=(await request('GET','/admin/products/'+sku)).json();
  assert.equal(product.status,'draft');
  assert.equal(product.image,'');
  assert.equal((await request('GET','/catalog/products/'+sku)).statusCode,404);
  const photo=await sharp({create:{width:20,height:20,channels:3,background:'red'}}).png().toBuffer();
  const upload=await request('POST','/admin/media',{sku,kind:'image',filename:'replacement.png',data:photo.toString('base64'),version:2});
  assert.equal(upload.statusCode,201);
  assert.equal((await request('POST',path,{version:3})).statusCode,409);
  assert.equal((await request('GET','/admin/products/'+sku)).json().image,'/api/v1/media/'+upload.json().id);
});

test('explicit local storage overrides R2 environment and invalid drivers fail at startup',async t=>{
  const {dir}=await fixture(t,false);
  const storage=createMediaStorage({SM_MEDIA_DIR:dir,SM_R2_BUCKET:'unused',SM_MEDIA_DRIVER:'local'});
  const bytes=Buffer.from('local storage fixture');
  await storage.put('evidence/example.pdf',bytes,'application/pdf');
  assert.deepEqual(await readFile(path.join(dir,'evidence','example.pdf')),bytes);
  const devStorage=createMediaStorage({SM_MEDIA_DIR:dir,SM_R2_BUCKET:'inherited'},{development:true});
  assert.deepEqual(await devStorage.get('evidence/example.pdf'),bytes);
  assert.throws(()=>createMediaStorage({SM_MEDIA_DRIVER:'invalid'}),/SM_MEDIA_DRIVER/);
  assert.throws(()=>createMediaStorage({SM_MEDIA_DRIVER:'r2'}),/requires bucket/);
});
