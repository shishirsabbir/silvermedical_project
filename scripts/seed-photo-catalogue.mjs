import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../apps/api/src/app.mjs';
import { setupLocalStaff } from '../apps/api/src/bootstrap.mjs';

if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL
  || process.env.SM_MEDIA_DRIVER === 'r2' || process.env.SILVER_LOCAL_PAYMENTS === '0') {
  throw new Error('The photo catalogue requires local SQLite, local media and the development payment adapter.');
}

const assets = new URL('../assets/catalogue/photo-demo/', import.meta.url);
const fixture = JSON.parse(await readFile(new URL('catalogue.json', assets), 'utf8'));
const checkedOn = fixture.checkedOn;
const products = await Promise.all(fixture.products.map(async product => ({
  ...product,
  photoBytes: await readFile(new URL(product.slug + '.webp', assets)),
})));
const actorEvidence = 'Local sample catalogue only. The source files illustrate the product type and carry separate image licences.';
const illustration = 'Local demo. This photograph illustrates the item type. Price and stock are sample values.';
const loadToken = randomUUID();

function manifestFor(product, imageId) {
  const { sku, slug, name, department, variant, kind, count, unit, route, photo, notes } = product;
  const item = { sku, revision:1 };
  const photoSources = [{
    id:'photo-source', kind:'internal_review', checkedOn, title:'Photo by ' + photo.author + ' · resized and converted to WebP',
    locator:photo.source, access:'public',
  }, {
    id:'photo-license', kind:'internal_review', checkedOn, title:photo.license, locator:photo.licenseUrl, access:'public',
  }];
  const scope = {
    item, market:'GB', supplyLaneId:'sample-lane', buyer:{type:'consumer',entitlementIds:[]},
    channel:'storefront', listing:'approved', sale:'approved', reviewerId:'local-fixture', reviewedOn:checkedOn,
    profiles:[{route,intendedUse:'Illustrative development product record',evidenceIds:['sample-evidence'],assessmentSourceIds:['sample-source']}],
  };
  const specs = Object.entries(notes).map(([key,value])=>({
    key, value, label:key[0].toUpperCase()+key.slice(1).replaceAll('-',' '),
  }));
  const listing = {
    item, market:'GB', locale:'en-GB', slug, title:name, summary:product.description + ' ' + illustration,
    status:imageId ? 'approved' : 'pending',
  };
  if (imageId) listing.assets = [{
    id:'media-'+imageId, kind:'image', role:'main', altText:name,
    sourceIds:['photo-source'], rightsEvidenceIds:['photo-license'],
  }];
  return {
    schemaVersion:'1.0.0',
    sources:[{
      id:'sample-source', kind:'internal_review', checkedOn, title:'Development fixture record',
      locator:'urn:silvermedical:catalogue:sample:'+slug, access:'internal',
    }, ...photoSources],
    parties:[{id:'demo-maker',name:'Illustrative catalogue',roles:['manufacturer']},
      {id:'demo-supplier',name:'Development fixture stock',roles:['supplier']}],
    categories:[{id:department,label:department.replaceAll('-',' '),templateId:slug}],
    templates:[{id:slug,revision:1,attributes:specs.map(({key,label})=>({
      key,label,valueType:'text',role:'specification',filterable:false,comparable:true,requiredForPublish:false,
    }))}],
    families:[{id:slug,brandName:'Demo catalogue',modelName:variant,manufacturerId:'demo-maker',primaryCategoryId:department}],
    skus:[{
      ...item, familyId:slug, templateRevision:1, status:'draft', identifiers:[], sourceIds:['sample-source'],
      attributes:specs.map(({key,value})=>({key,value,sourceIds:['sample-source']})),
      pack:{level:kind,configuration:count===1?'single_item':'homogeneous_pack',quantity:count,unit},
      inventoryPolicy:{method:'own_stock',stockItemId:slug,unitsPerSellablePack:1,tracking:'lot',expiryTracking:false,deliveryProfileId:'standard'},
    }],
    supplyLanes:[{id:'sample-lane',item,supplierId:'demo-supplier',supplierCode:sku,markets:['GB'],supplierPackQty:1,sourceIds:['sample-source'],status:'approved'}],
    documents:[{id:'sample-evidence',type:'other',documentRevision:'1',items:[item],markets:['GB'],language:'en-GB',
      sourceId:'sample-source',visibility:'internal',status:'approved'}],
    listings:[listing],
    eligibility:imageId?[scope]:[],
  };
}

const app = await buildApp({logger:false});
try {
  await setupLocalStaff(app.db,app.settings);
  const {email,password} = JSON.parse(await readFile(app.settings.staffFile,'utf8'));
  const signIn = await app.inject({method:'POST',url:'/api/v1/staff/login',payload:{email,password}});
  if (signIn.statusCode !== 200) throw new Error('The local staff file could not authenticate with the development API.');
  const cookie = signIn.cookies.map(({name,value})=>name+'='+value).join('; ');
  async function request(method,path,payload,headers={}) {
    const response = await app.inject({method,url:'/api/v1'+path,payload,headers:{cookie,...headers}});
    if (response.statusCode >= 400) throw new Error(method+' '+path+' · '+response.json().error);
    return response.json();
  }
  let created = 0;
  for (const product of products) {
    const { sku,slug,name,department,variant,regime,pricePence,stock,photoBytes } = product;
    const path='/admin/products/'+sku;
    const existing=await app.db.get('SELECT sku,sample,status FROM catalog_products WHERE sku=?',[sku]);
    if (existing) {
      if (!existing.sample) throw new Error(sku+' already exists outside the sample catalogue.');
      if (existing.status==='approved') continue;
      if (existing.status!=='draft') continue;
    } else {
      await request('POST','/admin/products',{
        sku,slug,name,department,variant,regime,pricePence,pack:product.pack,
        description:product.description+' '+illustration,manufacturerRef:'DEMO-'+sku,catalogue:manifestFor(product),
      });
      await app.db.run("UPDATE catalog_products SET sample=1 WHERE sku=? AND status='draft'",[sku]);
    }
    const assets = await request('GET','/admin/media?sku='+encodeURIComponent(sku));
    const main = assets.items.find(asset=>asset.kind==='image' && asset.primary && !asset.withdrawn);
    const uploaded = main ?? await request('POST','/admin/media',
      {sku,kind:'image',filename:slug+'.webp',data:photoBytes.toString('base64')},
      {'idempotency-key':'photo-demo-image:'+sku});
    const current = await request('GET',path);
    await request('PATCH',path,{version:current.version,catalogue:manifestFor(product,uploaded.id)});
    await request('POST','/admin/receipts',{
      sku,quantity:stock,lot:'PHOTO-DEMO-'+sku,location:'Demo shelf',supplyLane:'sample-lane',
    },{'idempotency-key':'photo-demo-stock:'+sku});
    await request('POST',path+'/review',{
      status:'approved',reason:'Development photo catalogue '+loadToken,territories:['GB'],providers:['local'],evidenceRef:actorEvidence,feedApproved:false,
    });
    created += 1;
    console.log(sku+' · '+name+' · '+department);
  }
  const records = await app.db.all("SELECT sku FROM catalog_products WHERE sku LIKE 'SM-PHOTO-%' AND sample=1 AND status='approved'");
  if (products.some(product=>!records.some(row=>row.sku===product.sku))) throw new Error('One or more planned photo listings need a local review.');
  console.log('Local photo catalogue verified: '+products.length+' items across '+new Set(products.map(product=>product.department)).size+' departments. Added '+created+'.');
} finally {
  await app.close();
}
