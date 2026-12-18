import { randomUUID } from 'node:crypto';
import { digest } from '../util.mjs';
import { fail, getProduct, listProducts, publicTaxonomy, insertDraft, validateProduct, integer, choices, string, bool, states } from './products.mjs';
import { createTaxonomyNode, setProductTaxonomy, taxonomyNodes, updateTaxonomyNode } from './taxonomy.mjs';
import { productClassification } from './taxonomy-defaults.mjs';
import { receive, changeLot, stockView, stockExport } from './inventory.mjs';
import { importCatalogue, importProducts } from './imports.mjs';
import { registerMedia, createMediaStorage } from './media.mjs';
import { approvePreparedScope, productDeliveryProfileId, projectPublicScopes, publicationIssues, saveProductData } from './product-data.mjs';
import { assignSku, availableSlug, packCandidates, prepareAuthoredCatalogue } from './authoring.mjs';
import { marketForTerritory } from '../markets.mjs';
import { requireDeliveryProfile } from '../delivery-profiles.mjs';

export { initCatalogue } from './schema.mjs';
export { quoteProduct } from './products.mjs';
export { reserveStock, releaseStock, validateReservation, dispatchStock, quarantineReturn } from './inventory.mjs';

function versionOf(input,current) {
  if (input.version !== undefined && input.version !== current.version) fail(409,'Product changed. Reload it before saving.');
  return current.version;
}
function checkProfileAgreement(profileId,catalogue) {
  if (profileId && catalogue?.skus?.[0]?.inventoryPolicy && profileId!==productDeliveryProfileId(catalogue))
    fail(400,'Use the same delivery profile in the product and catalogue record.');
}
function staffProjection(product, actor) {
  if (!actor || ['admin','catalogue'].includes(actor.role)) return product;
  const { catalogue, publicationIssues, evidenceRef, supplierUrl, supplierSku, ...summary } = product;
  if (actor.role!=='warehouse' || !catalogue) return summary;
  const policy=catalogue.skus[0].inventoryPolicy;
  return {...summary,receiving:{expiryTracking:policy.expiryTracking,tracking:policy.tracking,
    lanes:(catalogue.supplyLanes ?? []).filter(row=>row.status==='approved').map(row=>({id:row.id,supplierCode:row.supplierCode}))}};
}
async function review(tx,sku,input,actor,development,markets) {
  const p=await getProduct(tx,sku,{staff:true,bySku:true});
  const version=versionOf(input,p);
  const {status}=input;
  if (!states.includes(status)) fail(400,'Invalid publication status');
  const reason=string(input.reason,'review reason',1000);
  const evidence=string(input.evidenceRef ?? p.evidenceRef,'evidence reference',600,false);
  const requestedTerritories=input.territories ?? p.territories;
  const allowedTerritories=['GB','NI'];
  if (markets && Array.isArray(requestedTerritories)) {
    for (const territory of requestedTerritories) {
      if (typeof territory === 'string' && !allowedTerritories.includes(territory) && await marketForTerritory(tx,territory))
        allowedTerritories.push(territory);
    }
  }
  const territories=choices(requestedTerritories,allowedTerritories,'territories');
  const providers=choices(input.providers ?? p.providers,['local','revolut','paypal'],'payment providers');
  const feed=bool(input.feedApproved ?? false,'feed setting');
  const now=new Date().toISOString();
  let reviewedData;
  if (status==='approved') {
    if (p.sample && !development) fail(400,'Samples are limited to development');
    if (!evidence || !p.manufacturerRef || !territories.length || !providers.length || (p.regime==='unclassified' && !p.sample)) {
      fail(400,'Approval needs evidence, manufacturer reference, product regime, territory and payment scope');
    }
    if (p.sample && (feed || providers.some(v=>v!=='local'))) fail(400,'Samples are limited to local checkout and excluded from external feeds');
    if (p.professional && !p.sample && !p.requiredEntitlement) fail(400,'Define the required professional entitlement before approval');
    const confirm = bool(input.approvePreparedScope ?? false,'prepared scope review');
    const reviewed = p.catalogue && confirm ? approvePreparedScope(p.catalogue,p,territories,'staff-'+actor,now.slice(0,10)) : p.catalogue;
    const issues = publicationIssues(reviewed,{territories,professional:p.professional,entitlement:p.requiredEntitlement,
      image:p.image,sample:p.sample,feed,today:now.slice(0,10)});
    if (issues.length) fail(400,issues.join(' '));
    if (reviewed && confirm) reviewedData=reviewed;
    if (evidence.startsWith('media:')) {
      const attached=await tx.get("SELECT id FROM catalog_media WHERE id=? AND sku=? AND kind='evidence'",[evidence.slice(6),sku]);
      if (!attached) fail(400,'Choose private evidence attached to this SKU');
    }
  }
  const changed=await tx.run(`UPDATE catalog_products SET status=?,territories=?,providers=?,feed_approved=?,evidence_ref=?,
    updated_at=?,version=version+1 WHERE sku=? AND version=?`,[status,JSON.stringify(territories),JSON.stringify(providers),Number(status==='approved' && feed),evidence,now,sku,version]);
  if (!changed.changes) fail(409,'Product changed. Reload it before reviewing.');
  if (reviewedData) await saveProductData(tx,sku,reviewedData,actor);
  await projectPublicScopes(tx,p,status==='approved' ? reviewedData ?? p.catalogue : undefined,territories,feed);
  await tx.run('INSERT INTO catalog_reviews(id,sku,status,reason,evidence_ref,actor,created_at) VALUES(?,?,?,?,?,?,?)',
    [randomUUID(),sku,status,reason,evidence,actor,now]);
  return getProduct(tx,sku,{staff:true,bySku:true});
}

export default async function cataloguePlugin(app,options={}) {
  const development=app.settings?.development ?? process.env.NODE_ENV!=='production';
  const roles={
    list:app.requireStaff('catalogue','warehouse','finance','support'),
    catalogue:app.requireStaff('catalogue'),
    warehouse:app.requireStaff('warehouse'),
  };
  const markets=Boolean(options.markets);
  app.get('/catalog/products',req=>listProducts(app.db,req.query,{includeSamples:development,markets}));
  app.get('/catalog/taxonomy',async req=>({items:await publicTaxonomy(app.db,req.query.territory ?? 'GB',development,markets)}));
  app.get('/catalog/products/:key',req=>getProduct(app.db,req.params.key,{territory:req.query.territory??'GB',includeSamples:development,withDocuments:true,markets}));
  app.get('/catalog/feed',req=>listProducts(app.db,req.query,{feed:true,markets}));
  app.get('/admin/products',{preHandler:roles.list},async req=>{
    const result=await listProducts(app.db,req.query,{staff:true});
    return {...result,items:result.items.map(item=>staffProjection(item,req.staff))};
  });
  app.get('/admin/product-departments',{preHandler:roles.list},async ()=>{
    const rows=await app.db.all('SELECT department FROM catalog_taxonomy_nodes WHERE depth=0 ORDER BY department');
    return {departments:rows.map(row=>row.department)};
  });
  app.get('/admin/catalogue/taxonomy',{preHandler:roles.list},async ()=>({items:await taxonomyNodes(app.db)}));
  app.get('/admin/catalogue/pack-candidates',{preHandler:roles.catalogue},async req=>({items:await packCandidates(app.db,req.query)}));
  app.post('/admin/catalogue/taxonomy',{preHandler:roles.catalogue},async (req,reply)=>{
    const node=await app.db.transaction(tx=>createTaxonomyNode(tx,req.body ?? {}));
    return reply.code(201).send(node);
  });
  app.patch('/admin/catalogue/taxonomy/:id',{preHandler:roles.catalogue},req=>
    app.db.transaction(tx=>updateTaxonomyNode(tx,req.params.id,req.body ?? {})));
  app.get('/admin/products/:sku',{preHandler:roles.list},async req=>staffProjection(
    await getProduct(app.db,req.params.sku,{staff:true,bySku:true}),req.staff));
  app.get('/admin/products/:sku/reviews',{preHandler:roles.catalogue},async req=>{
    const rows=await app.db.all('SELECT * FROM catalog_reviews WHERE sku=? ORDER BY created_at DESC,id DESC',[req.params.sku]);
    return {items:rows.map(r=>({id:r.id,sku:r.sku,status:r.status,reason:r.reason,evidenceRef:r.evidence_ref,actor:r.actor,createdAt:r.created_at}))};
  });
  app.post('/admin/products',{preHandler:roles.catalogue},async (req,reply)=>{
    const p=validateProduct(req.body, undefined, { generateSku:true });
    const generated=!p.sku;
    const guided=req.body.guidedCatalogue===true;
    const innerLevel=req.body.containedPackLevel;
    const actor=req.user.id;
    const key=req.headers['idempotency-key']===undefined ? null : string(req.headers['idempotency-key'],'draft creation key',160);
    const fingerprint=key && digest(JSON.stringify(guided || innerLevel ? {...p,guided,innerLevel} : p));
    const result=await app.db.transaction(async tx=>{
      if (key) {
        const previous=await tx.get('SELECT fingerprint,response FROM catalog_product_requests WHERE actor=? AND request_key=?',[actor,key]);
        if (previous) {
          if (previous.fingerprint!==fingerprint) {
            const {descriptionContent,fulfilmentMethod,supplierSku,supplierUrl,...legacy}=p;
            const compatible=!generated && !guided && !innerLevel && !descriptionContent
              && fulfilmentMethod==='own_stock' && previous.fingerprint===digest(JSON.stringify(legacy));
            if (!compatible) fail(409,'Draft creation key already belongs to different product details.');
          }
          return {status:200,product:JSON.parse(previous.response)};
        }
      }
      const draft={...p};
      if (generated) {
        draft.sku=await assignSku(tx,p.department);
        if (req.body.slug===undefined) draft.slug=await availableSlug(tx,p.slug,draft.sku);
        if (req.body.family===undefined) draft.family=draft.slug;
      }
      if (!await insertDraft(tx,draft)) fail(409,'SKU or slug already exists');
      if (draft.catalogue !== undefined) {
        const catalogue=await prepareAuthoredCatalogue(tx,draft.catalogue,draft,{generated,guided,innerLevel});
        checkProfileAgreement(draft.deliveryProfileId,catalogue);
        await saveProductData(tx,draft.sku,catalogue,actor);
      }
      const product=await getProduct(tx,draft.sku,{staff:true,bySku:true});
      if (key) {
        const recorded=await tx.run('INSERT INTO catalog_product_requests(actor,request_key,fingerprint,sku,response) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',
          [actor,key,fingerprint,draft.sku,JSON.stringify(product)]);
        if (!recorded.changes) fail(409,'Draft creation key already in use. Reload before saving.');
      }
      return {status:201,product};
    });
    return reply.code(result.status).send(result.product);
  });
  app.patch('/admin/products/:sku',{preHandler:roles.catalogue},async req=>app.db.transaction(async tx=>{
    const sku=req.params.sku;
    const current=await getProduct(tx,sku,{staff:true,bySku:true});
    const input=req.body??{};
    if (input.sku && input.sku!==sku) fail(400,'SKU cannot change');
    const version=versionOf(input,current);
    const p=validateProduct({...input,sku},current);
    const deliveryProfileId=p.deliveryProfileId ?? current.deliveryProfileId;
    await requireDeliveryProfile(tx,deliveryProfileId);
    const { department, taxonomyId } = await productClassification(tx, p);
    if (p.fulfilmentMethod==='dropshipping' && current.fulfilmentMethod!=='dropshipping' &&
      await tx.get('SELECT id FROM catalog_lots WHERE sku=? AND quantity>0 LIMIT 1',[sku]))
      fail(409,'Clear the remaining warehouse balance before switching to dropshipping.');
    const slugTaken=await tx.get('SELECT sku FROM catalog_products WHERE slug=? AND sku<>?',[p.slug,sku]);
    if (slugTaken) fail(409,'Slug already exists');
    const now=new Date().toISOString();
    const changed=await tx.run(`UPDATE catalog_products SET slug=?,name=?,department=?,pack=?,description=?,family=?,variant=?,
      manufacturer_ref=?,required_entitlement=?,regime=?,price_pence=?,tax_bps=?,professional=?,
      fulfilment_method=?,supplier_sku=?,supplier_url=?,description_content=?,delivery_profile_id=?,
      status='draft',feed_approved=0,version=version+1,updated_at=?
      WHERE sku=? AND version=?`,[p.slug,p.name,department,p.pack,p.description,p.family,p.variant,p.manufacturerRef,p.requiredEntitlement,p.regime,p.pricePence,p.taxBps,Number(p.professional),
      p.fulfilmentMethod,p.supplierSku,p.supplierUrl,p.descriptionContent ? JSON.stringify(p.descriptionContent) : '',deliveryProfileId,now,sku,version]);
    if (!changed.changes) fail(409,'Product changed. Reload it before saving.');
    await setProductTaxonomy(tx,sku,department,taxonomyId);
    if (input.catalogue !== undefined) {
      const catalogue=await prepareAuthoredCatalogue(tx,p.catalogue,{...p,department},{
        innerLevel:input.containedPackLevel,
        existingChild:department===current.department && p.family===current.family && p.variant===current.variant &&
          p.catalogue?.skus?.[0]?.pack?.level===current.catalogue?.skus[0]?.pack.level
          ? current.catalogue?.skus[0]?.pack.child?.sku : undefined,
      });
      checkProfileAgreement(p.deliveryProfileId,catalogue);
      await saveProductData(tx,sku,catalogue,req.user.id);
    } else if (current.catalogue && deliveryProfileId!==current.deliveryProfileId) {
      const catalogue=structuredClone(current.catalogue);
      catalogue.skus[0].inventoryPolicy.deliveryProfileId=deliveryProfileId;
      await saveProductData(tx,sku,catalogue,req.user.id);
    }
    await tx.run('INSERT INTO catalog_reviews(id,sku,status,reason,evidence_ref,actor,created_at) VALUES(?,?,?,?,?,?,?)',
      [randomUUID(),sku,'draft','Product edited',current.evidenceRef,req.user.id,now]);
    return getProduct(tx,sku,{staff:true,bySku:true});
  }));
  app.post('/admin/products/:sku/review',{preHandler:roles.catalogue},req=>app.db.transaction(tx=>review(tx,req.params.sku,req.body??{},req.user.id,development,markets)));
  app.post('/admin/imports',{preHandler:roles.catalogue,bodyLimit:2100000},req=>importProducts(app.db,req.body?.csv,req.body?.dryRun??true));
  app.post('/admin/imports/catalogue',{preHandler:roles.catalogue,bodyLimit:2100000},req=>importCatalogue(app.db,req.body?.catalogue,req.user.id,req.body?.dryRun??true));
  app.post('/admin/receipts',{preHandler:roles.warehouse},async (req,reply)=>{
    const result=await app.db.transaction(tx=>receive(tx,req.body??{},req.user.id,req.headers['idempotency-key']));
    return reply.code(result.duplicate?200:201).send(result);
  });
  app.get('/admin/stock',{preHandler:roles.list},req=>stockView(app.db,req.query.sku,
    integer(Number(req.query.limit??250),'limit',1,1000),integer(Number(req.query.offset??0),'offset',0,10000000),
    {lot:req.query.lot,filter:req.query.filter}));
  app.get('/admin/stock/export',{preHandler:roles.list},async(req,reply)=>reply
    .header('Content-Disposition','attachment; filename="stock.csv"').type('text/csv; charset=utf-8')
    .send(await stockExport(app.db,req.query)));
  for (const action of ['adjust','quarantine']) {
    app.post('/admin/stock/:id/'+action,{preHandler:roles.warehouse},async req=>{
      const input=req.body??{};
      if (action==='adjust' && input.delta===undefined) fail(400,'Quantity adjustment is required');
      if (action==='quarantine' && typeof input.quarantined!=='boolean') fail(400,'Quarantine decision is required');
      await app.db.transaction(tx=>changeLot(tx,req.params.id,action==='adjust'
        ? {delta:input.delta,reason:input.reason} : {quarantined:input.quarantined,reason:input.reason},req.user.id));
      return {ok:true};
    });
  }
  await registerMedia(app,options.mediaStorage??createMediaStorage(process.env,{development}),roles,development,markets);
}
