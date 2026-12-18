import { fail, insertDraft, validateProduct } from './products.mjs';
import { grossPrice, saveProductData, sellablePackLabel, validateCatalogueManifest } from './product-data.mjs';

const required = ['sku','name','department','pack','pricePence'];
const columns = new Set([...required,'slug','description','variant','family','manufacturerRef','regime','taxBps','professional','requiredEntitlement']);

// Parse commas, doubled quotes, CRLF and embedded newlines before validating each record.
export function readCsv(text) {
  if (typeof text !== 'string' || !text.trim() || text.length>2000000) fail(400,'Provide a CSV under 2 MB');
  const data = text.replace(/^\uFEFF/,'');
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  function finishRow() {
    row.push(field); if (row.some(v=>v.trim())) rows.push(row);
    row = []; field = ''; closed = false;
  }
  for (let i=0; i<data.length; i++) {
    const c = data[i];
    if (quoted) {
      if (c !== '"') field+=c;
      else if (data[i+1] === '"') { field+='"'; i++; }
      else { quoted=false; closed=true; }
    } else if (c === ',') { row.push(field); field=''; closed=false; }
    else if (c === '\n' || c === '\r') {
      if (c==='\r' && data[i+1]==='\n') i++;
      finishRow();
    } else if (c === '"' && !field && !closed) quoted=true;
    else if (closed || c === '"') fail(400,'Invalid CSV quoting');
    else field+=c;
    if (rows.length>2001) fail(400,'Import at most 2000 rows per batch');
  }
  if (quoted) fail(400,'Unterminated quoted CSV field');
  finishRow();
  if (rows.length<2) fail(400,'CSV requires a header and at least one product');
  const headers=rows.shift().map(v=>v.trim());
  if (rows.length>2000 || required.some(h=>!headers.includes(h)) || headers.some(h=>!columns.has(h)) || new Set(headers).size!==headers.length) {
    fail(400,'Invalid CSV header or batch size. Required columns: '+required.join(', '));
  }
  return rows.map((cells,i)=>{
    let sku = cells[headers.indexOf('sku')] ?? '';
    try {
      if (cells.length!==headers.length) fail(400,'Column count does not match header');
      const entry=Object.fromEntries(headers.map((h,index)=>[h,cells[index].trim()]));
      for (const key of ['pricePence','taxBps']) if (entry[key] !== undefined) {
        if (!/^\d+$/.test(entry[key])) fail(400,'Invalid '+key);
        entry[key]=Number(entry[key]);
      }
      if (entry.professional !== undefined) {
        if (!['true','false'].includes(entry.professional)) fail(400,'professional must be true or false');
        entry.professional=entry.professional==='true';
      }
      const value=validateProduct(entry); sku=value.sku;
      return {row:i+2,sku,value};
    } catch (error) { if (!error.statusCode) throw error; return {row:i+2,sku,error:error.message}; }
  });
}

export async function importProducts(db,csv,dryRun=true) {
  if (typeof dryRun !== 'boolean') fail(400,'dryRun must be boolean');
  const input=readCsv(csv);
  return db.transaction(async tx=>{
    const skus=new Set(), slugs=new Set(), rows=[]; let created=0;
    for (const {row,sku,value,error} of input) {
      if (error) { rows.push({row,sku,status:'error',message:error}); continue; }
      const conflict=skus.has(sku) || slugs.has(value.slug) || await tx.get('SELECT sku FROM catalog_products WHERE sku=? OR slug=?',[sku,value.slug]);
      skus.add(sku); slugs.add(value.slug);
      if (conflict || (!dryRun && !await insertDraft(tx,value))) {
        rows.push({row,sku,status:'duplicate',message:'SKU or slug already present'}); continue;
      }
      if (!dryRun) created++;
      rows.push({row,sku,status:dryRun?'valid':'created',message:dryRun?'Ready to import':'Imported as draft'});
    }
    return {rows,created,dryRun};
  });
}

class CataloguePreview extends Error {
  constructor(rows) {
    super('Catalogue preview completed');
    this.rows=rows;
  }
}

function importRecord(document,item) {
  const owns = row => row.sku===item.sku && row.revision===item.revision;
  return {
    ...document,
    skus:[{...item,status:'draft'}],
    supplyLanes:(document.supplyLanes ?? []).filter(row=>owns(row.item)),
    documents:(document.documents ?? []).flatMap(row=>{
      const items=row.items.filter(owns);
      return items.length ? [{...row,items}] : [];
    }),
    listings:(document.listings ?? []).filter(row=>owns(row.item)),
    eligibility:(document.eligibility ?? []).filter(row=>owns(row.item)),
    offers:(document.offers ?? []).filter(row=>owns(row.item)),
    relationships:(document.relationships ?? []).filter(row=>owns(row.from)),
  };
}

export async function importCatalogue(db,document,actor,dryRun=true) {
  if (typeof dryRun!=='boolean') fail(400,'dryRun must be true or false');
  validateCatalogueManifest(document);
  if (!document.skus.length || document.skus.length>250) fail(400,'Import between 1 and 250 distinct SKU drafts.');
  const batch=new Map(document.skus.map(row=>[row.sku,row.revision]));
  if (batch.size!==document.skus.length) fail(400,'Include one revision per SKU in an import.');
  const ownReferences=[
    ...(document.documents ?? []).flatMap(row=>row.items),
    ...(document.relationships ?? []).map(row=>row.from),
    ...['supplyLanes','listings','eligibility','offers'].flatMap(key=>(document[key] ?? []).map(row=>row.item)),
  ];
  for (const {sku,revision} of ownReferences) {
    if (batch.get(sku)!==revision) fail(400,'Catalogue batch references a SKU revision missing from the intake: '+sku);
  }
  let current='catalogue';
  try {
    return await db.transaction(async tx=>{
      const records=[];
      for (const item of document.skus) {
        current=item.sku;
        const record=importRecord(document,item);
        const family=document.families?.find(row=>row.id===item.familyId);
        const listing=record.listings.find(row=>row.market==='GB' && row.locale==='en-GB') ?? record.listings[0];
        const offer=record.offers.find(row=>row.market==='GB' && row.currency==='GBP' && row.buyer.type==='consumer');
        const scoped=record.eligibility.find(row=>row.market==='GB' && row.channel==='storefront');
        const route=scoped?.profiles[0]?.route;
        const draft=validateProduct({
          sku:item.sku,slug:listing?.slug,name:listing?.title ?? family?.modelName ?? item.sku,
          department:family?.primaryCategoryId,pack:sellablePackLabel(record,item.pack.level),
          description:listing?.description ?? listing?.summary,
          manufacturerRef:item.identifiers.find(row=>row.type==='mpn' && row.verification==='verified')?.value,
          regime:route==='ordinary_goods'?'ordinary':route,
          pricePence:grossPrice(offer?.netMinor ?? 0,2000),
        });
        if (!await insertDraft(tx,draft)) fail(409,'SKU or slug already exists');
        records.push(record);
      }
      for (const record of records) {
        current=record.skus[0].sku;
        await saveProductData(tx,current,{...record,relationships:[]},actor);
      }
      for (const record of records.filter(record=>record.relationships.length)) {
        current=record.skus[0].sku;
        record.relationships=record.relationships.map(row=>{
          const ref=row.target.item;
          return ref && batch.has(ref.sku) ? {...row,target:{item:{sku:ref.sku,revision:1}}} : row;
        });
        await saveProductData(tx,current,record,actor);
      }
      const rows=records.map((record,index)=>({row:index+1,sku:record.skus[0].sku,status:dryRun?'valid':'created',message:dryRun?'Ready to import as draft':'Imported as draft'}));
      if (dryRun) throw new CataloguePreview(rows);
      return {rows,created:rows.length,dryRun};
    });
  } catch (error) {
    if (error instanceof CataloguePreview) return {rows:error.rows,created:0,dryRun};
    if (error.statusCode) fail(error.statusCode,current+' · '+error.message+' The batch was not saved.');
    throw error;
  }
}
