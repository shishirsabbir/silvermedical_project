import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { defaultDeliveryProfileId, requireDeliveryProfile } from '../delivery-profiles.mjs';

const schema = JSON.parse(readFileSync(new URL('../../../../docs/registers/SILVER_MEDICAL_PRODUCT_SCHEMA_V1.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function reject(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

export function gtinKey(value) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(value)) return null;
  const key = value.padStart(14, '0');
  const total = [...key.slice(0, -1)].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 === 0 ? 3 : 1), 0);
  return total && (10 - total % 10) % 10 === Number(key.at(-1)) ? key : null;
}

function unique(records, key, label) {
  const seen = new Map();
  for (const record of records) {
    const id = key(record);
    if (seen.has(id)) reject('Duplicate ' + label + ' ' + id);
    seen.set(id, record);
  }
  return seen;
}

const keyOf = ({ sku, revision }) => sku + ':' + revision;
const includesEntitlements = (wanted, actual) => wanted.every(value => actual.includes(value));
const activeDate = (expiry, today) => !expiry || expiry >= today;

function validateValue(definition, value) {
  switch (definition.valueType) {
    case 'text': return typeof value === 'string';
    case 'enum': return definition.allowedValues.includes(value);
    case 'boolean': return typeof value === 'boolean';
    case 'integer': return Number.isSafeInteger(value);
    case 'decimal': return value?.decimal !== undefined && value.unit === undefined;
    case 'measurement': return value?.decimal !== undefined && value.unit === definition.unit;
    case 'range': return value?.min !== undefined && value.unit === definition.unit && Number(value.min) <= Number(value.max);
  }
}

function packChildren(pack) {
  return pack.child ? [pack.child] : pack.components ?? [];
}

function familyData(manifest, item) {
  const family = manifest.families?.find(row => row.id === item.familyId);
  const category = manifest.categories?.find(row => row.id === family?.primaryCategoryId);
  const template = manifest.templates?.find(row => row.id === category?.templateId && row.revision === item.templateRevision);
  return { family, template };
}

export function approvedListing(manifest, territory, locale = 'en-GB') {
  const matches = manifest?.listings?.filter(row => row.market === territory && row.status === 'approved');
  return matches?.find(row => row.locale === locale) ?? matches?.[0];
}

export function publicProductData(manifest, territory, locale) {
  if (!manifest) return undefined;
  const [item] = manifest.skus;
  const { family, template } = familyData(manifest, item);
  const listing = approvedListing(manifest, territory, locale);
  const main = listing?.assets?.find(asset => asset.role === 'main');
  const sources = manifest.sources ?? [];
  const publicSource = id => sources.find(source => source.id === id && source.access === 'public'
    && source.locator.startsWith('https://'));
  const photo = main?.sourceIds.map(publicSource).find(Boolean);
  const rights = main?.rightsEvidenceIds.map(publicSource).find(Boolean);
  return {
    brand: family?.brandName,
    mpn: item.identifiers.find(row => row.type === 'mpn' && row.verification === 'verified')?.value,
    gtin: item.identifiers.find(row => row.type === 'gtin' && row.verification === 'verified')?.value,
    specifications: (template?.attributes ?? []).flatMap(def => {
      const attribute = item.attributes.find(row => row.key === def.key);
      return attribute ? [{ label: def.label, value: attribute.value }] : [];
    }),
    compatibility: (manifest.relationships ?? []).filter(row => row.status === 'approved' && ['compatible_with','requires_adapter'].includes(row.relation))
      .map(row => ({ relation: row.relation, model: row.target.modelRef ?? row.target.item.sku, conditions: row.conditions })),
    summary: listing?.summary,
    photoCredit: photo && rights ? { label:photo.title, sourceUrl:photo.locator, license:rights.title, licenseUrl:rights.locator } : undefined,
    pack: item.pack.quantity && item.pack.unit ? { level:item.pack.level, quantity:item.pack.quantity, unit:item.pack.unit } : undefined,
    minimumShelfLifeDays: item.inventoryPolicy.minimumShelfLifeDaysOnDelivery,
  };
}

export function sellablePackLabel(manifest,fallback) {
  if (!manifest) return fallback;
  const pack=manifest.skus[0].pack;
  const level=pack.level[0].toUpperCase()+pack.level.slice(1);
  if (pack.components) return level+' · '+pack.components.reduce((count,component)=>count+component.quantity,0)+' component packs';
  if (pack.child) return level+' · '+pack.child.quantity+' packs';
  const unit=pack.unit?.replaceAll('-',' ');
  return unit ? level+' · '+pack.quantity+(pack.quantity>1?' × ':' ')+unit : fallback;
}

export function productDeliveryProfileId(manifest) {
  return manifest?.skus?.[0]?.inventoryPolicy?.deliveryProfileId ?? defaultDeliveryProfileId;
}

export function standardOffer(manifest, { territory, professional, entitlements, currency = 'GBP', now = Date.now() }) {
  const active = (manifest.offers ?? []).filter(row=>row.market===territory && row.currency===currency && row.status==='active'
    && row.stockCondition==='standard' && Date.parse(row.startsAt)<=now && (!row.endsAt || Date.parse(row.endsAt)>now)
    && includesEntitlements(row.buyer.entitlementIds,entitlements));
  return (professional && active.find(row=>row.buyer.type==='professional')) || active.find(row=>row.buyer.type==='consumer');
}

export const grossPrice = (net,taxBps) => net+Math.round(net*taxBps/10000);

export function approvePreparedScope(manifest, product, markets, reviewer, today) {
  const next = structuredClone(manifest);
  const lane = next.supplyLanes?.find(row=>row.id==='editor-lane');
  const evidence = next.documents?.find(row=>row.id==='editor-evidence');
  const rights = next.sources?.find(row=>row.id==='editor-photo-rights');
  if (!lane || !evidence || !rights || !product.image.startsWith('/api/v1/media/') || !activeDate(evidence.validUntil,today)) {
    reject('Complete the prepared supplier, current evidence, image rights and main image before approval.');
  }
  if (!markets.length || !markets.every(market=>lane.markets.includes(market) && evidence.markets.includes(market))) reject('Review only markets covered by the prepared evidence.');
  const assetId = 'media-'+product.image.split('/').at(-1);
  lane.status='approved';
  evidence.status='approved';
  for (const market of markets) {
    const listing = next.listings?.find(row=>row.market===market && row.documentIds?.includes(evidence.id));
    const scope = next.eligibility?.find(row=>row.market===market && row.channel==='storefront' && row.supplyLaneId===lane.id);
    if (!listing || !scope) reject('The prepared listing or approval scope is missing for '+market);
    listing.status='approved';
    listing.assets=[...(listing.assets ?? []).filter(asset=>asset.role!=='main'),
      {id:assetId,kind:'image',role:'main',altText:listing.title,sourceIds:[rights.id],rightsEvidenceIds:[rights.id]}];
    Object.assign(scope,{listing:'approved',sale:'approved',reviewerId:reviewer.toLowerCase(),reviewedOn:today});
  }
  return next;
}

export function publicationIssues(manifest, { territories, professional, entitlement, image, sample = false, feed = false, today }) {
  if (!manifest) return [];
  const [item] = manifest.skus;
  const { family, template } = familyData(manifest, item);
  const issues = [];
  if (!family || !template) issues.push('Complete the manufacturer, product family and category template.');
  if (!sample && !item.identifiers.some(row => row.type === 'mpn' && row.verification === 'verified')) issues.push('Verify the manufacturer reference.');
  if (item.identifiers.some(row => row.verification === 'disputed')) issues.push('Resolve disputed identifiers.');
  for (const field of template?.attributes ?? []) {
    if (field.requiredForPublish && !item.attributes.some(row => row.key === field.key)) issues.push('Enter ' + field.label + '.');
  }
  if (!image) issues.push('Add a main product image.');
  if (item.inventoryPolicy.method !== 'own_stock' || item.inventoryPolicy.unitsPerSellablePack !== 1) {
    issues.push('This stock method requires a fulfilment workflow. Only stocked, independently counted sellable packs can be published here.');
  }
  if (item.pack.assembly === 'store_assembled') issues.push('Retailer-assembled kits need a separate fulfilment review.');
  if (item.inventoryPolicy.minimumShelfLifeDaysOnDelivery > 0) issues.push('A delivered shelf-life promise requires a configured delivery estimate.');
  for (const market of territories) {
    if (!manifest.listings?.some(row => row.market === market && row.status === 'approved'
      && row.assets?.some(asset=>asset.role==='main' && image==='/api/v1/media/'+asset.id.replace(/^media-/,'')))) {
      issues.push('Approve the listing for ' + market + '.');
    }
    const context = { territory: market, professional, entitlements: entitlement ? [entitlement] : [], today };
    if (!saleLanes(manifest, context, true).length) issues.push('Approve at least one evidenced supply lane and buyer scope for ' + market + '.');
    if (feed && !eligibleFeed(manifest, context)) issues.push('Approve the Google free listings scope for ' + market + '.');
  }
  if (!territories.length) issues.push('Select territories in the catalogue review.');
  return issues;
}

function reviewDeadline(manifest, row) {
  const lane = manifest.supplyLanes?.find(lane => lane.id === row.supplyLaneId);
  if (lane?.status !== 'approved' || !row.profiles.length) return null;
  const deadlines=[row.reviewDueOn ?? '9999-12-31'];
  for (const profile of row.profiles) {
    const ids = profile.evidenceIds ?? [];
    if (profile.route !== 'ordinary_goods' && !ids.length) return null;
    for (const id of ids) {
      const doc = manifest.documents?.find(doc=>doc.id===id && doc.status==='approved' && doc.markets.includes(row.market));
      if (!doc) return null;
      if (doc.validUntil) deadlines.push(doc.validUntil);
    }
  }
  return deadlines.sort()[0];
}

function eligibleScope(row,context) {
  return row.market===context.territory && (row.buyer.type==='consumer' || (row.buyer.type==='professional' && context.professional))
    && includesEntitlements(row.buyer.entitlementIds,context.entitlements);
}

export function saleLanes(manifest, context, requireListing = false) {
  return (manifest.eligibility ?? []).filter(row => row.channel === 'storefront'
    && row.sale === 'approved' && (!requireListing || row.listing === 'approved') && eligibleScope(row,context)
    && reviewDeadline(manifest,row)>=context.today).map(row => row.supplyLaneId);
}

export function eligibleFeed(manifest, context) {
  return (manifest.eligibility ?? []).some(row => row.channel === 'google_free_listings' && row.market === context.territory
    && row.buyer.type === 'consumer' && !row.buyer.entitlementIds.length && row.listing === 'approved'
    && reviewDeadline(manifest,row)>=context.today);
}

export async function projectPublicScopes(tx,product,manifest,territories,feed) {
  await tx.run('DELETE FROM catalog_public_scopes WHERE sku=?',[product.sku]);
  await tx.run('DELETE FROM catalog_public_feed_scopes WHERE sku=?',[product.sku]);
  if (!manifest) return;
  for (const territory of territories) {
    const context={territory,professional:product.professional,entitlements:product.requiredEntitlement?[product.requiredEntitlement]:[]};
    const lanes=new Map();
    let feedDeadline='';
    for (const row of manifest.eligibility ?? []) {
      if (row.listing!=='approved' || !eligibleScope(row,context)) continue;
      const deadline=reviewDeadline(manifest,row);
      if (!deadline) continue;
      if (row.channel==='storefront' && row.sale==='approved' && deadline>(lanes.get(row.supplyLaneId) ?? '')) {
        lanes.set(row.supplyLaneId,deadline);
      }
      if (feed && row.channel==='google_free_listings' && row.buyer.type==='consumer' && !row.buyer.entitlementIds.length
        && deadline>feedDeadline) feedDeadline=deadline;
    }
    for (const [lane,deadline] of lanes) {
      await tx.run('INSERT INTO catalog_public_scopes(sku,territory,lane_id,valid_through) VALUES(?,?,?,?)',
        [product.sku,territory,lane,deadline]);
    }
    if (feedDeadline) await tx.run('INSERT INTO catalog_public_feed_scopes(sku,territory,valid_through) VALUES(?,?,?)',
      [product.sku,territory,feedDeadline]);
  }
}

export function validateCatalogueManifest(document) {
  if (!validate(document)) {
    const issue = validate.errors.find(error => !['if','oneOf','not'].includes(error.keyword)) ?? validate.errors[0];
    reject('Catalogue data ' + (issue.instancePath || '/') + ' ' + issue.message);
  }
}

export async function saveProductData(tx, sku, document, actor) {
  validateCatalogueManifest(document);
  if (document.skus.length !== 1 || document.skus[0].sku !== sku) reject('Provide one structured record for the product SKU.');
  const manifest = structuredClone(document);
  const [item] = manifest.skus;
  const deliveryProfileId = productDeliveryProfileId(manifest);
  await requireDeliveryProfile(tx,deliveryProfileId);
  const previous = await tx.get('SELECT revision,manifest FROM catalog_product_data WHERE sku=?',[sku]);
  const previousManifest = previous && JSON.parse(previous.manifest);
  const existingItem = previousManifest?.skus[0];
  const incomingKey = keyOf(item);
  if (existingItem && !isDeepStrictEqual(existingItem.pack,item.pack)) {
    const history = await tx.get('SELECT id FROM catalog_lots WHERE sku=? LIMIT 1',[sku]);
    const reviewed = await tx.get("SELECT id FROM catalog_reviews WHERE sku=? AND status='approved' LIMIT 1",[sku]);
    if (history || reviewed) reject('A different physical pack needs a new SKU once stock has been received or the pack approved.',409);
  }
  const sources = unique(manifest.sources ?? [],row=>row.id,'source');
  const parties = unique(manifest.parties ?? [],row=>row.id,'party');
  const families = unique(manifest.families ?? [],row=>row.id,'family');
  const categories = unique(manifest.categories ?? [],row=>row.id,'category');
  const templates = unique(manifest.templates ?? [],row=>row.id+':'+row.revision,'template');
  const documents = unique(manifest.documents ?? [],row=>row.id,'document');
  const lanes = unique(manifest.supplyLanes ?? [],row=>row.id,'supply lane');
  if (previousManifest?.supplyLanes?.some(lane=>!lanes.has(lane.id))) {
    const receipts=await tx.all(`SELECT DISTINCT s.lane_id FROM catalog_lot_lanes s JOIN catalog_lots l ON l.id=s.lot_id WHERE l.sku=?`,[sku]);
    if (receipts.some(row=>!lanes.has(row.lane_id))) reject('Keep supply lanes that have received stock and change their decision to held or denied.',409);
  }
  const requireRef = (index, id, label) => { if (!index.has(id)) reject('Unknown ' + label + ' ' + id); };
  const requireSources = ids => { for (const id of ids ?? []) requireRef(sources,id,'source'); };
  const requireItem = row => { if (keyOf(row) !== incomingKey) reject('Reference must match the product SKU and revision.'); };
  for (const row of sources.values()) if (row.issuerId) requireRef(parties,row.issuerId,'issuer');
  for (const row of families.values()) {
    requireRef(parties,row.manufacturerId,'manufacturer');
    for (const id of [row.primaryCategoryId,...(row.additionalCategoryIds ?? [])]) requireRef(categories,id,'category');
  }
  for (const row of categories.values()) {
    if (row.parentId) requireRef(categories,row.parentId,'parent category');
    if (![...templates.values()].some(template=>template.id===row.templateId)) reject('Unknown category template '+row.templateId);
    const seen = new Set([row.id]);
    for (let parent = row.parentId; parent; parent = categories.get(parent)?.parentId) {
      if (seen.has(parent)) reject('Category relationships cannot form a cycle.');
      seen.add(parent);
    }
  }
  requireRef(families,item.familyId,'family');
  requireSources(item.sourceIds);
  const { family, template } = familyData(manifest,item);
  if (!template) reject('The selected template revision is missing.');
  const definitions = unique(template.attributes,row=>row.key,'template attribute');
  for (const row of unique(item.attributes,row=>row.key,'attribute').values()) {
    if (!definitions.has(row.key) || !validateValue(definitions.get(row.key),row.value)) reject('Invalid value or unit for ' + row.key);
    requireSources(row.sourceIds);
  }
  let verifiedGtin = null;
  for (const row of item.identifiers) {
    requireSources(row.sourceIds);
    if (row.issuerId) requireRef(parties,row.issuerId,'issuer');
    if (row.verification === 'verified' && !row.sourceIds.some(id=>['manufacturer','physical_label'].includes(sources.get(id).kind))) {
      reject('A verified identifier needs a manufacturer or packaging source.');
    }
    if (row.type !== 'gtin') continue;
    const key = gtinKey(row.value);
    if (!key) reject('GTIN check digit is invalid.');
    if (row.verification !== 'verified') continue;
    if (verifiedGtin && verifiedGtin !== key) reject('Choose one verified GTIN for this sellable pack.');
    verifiedGtin = key;
  }
  requireSources(item.pack.compositionEvidenceIds);
  async function visitPack(pack, trail) {
    for (const part of unique(packChildren(pack),row=>row.sku,'pack component').values()) {
      if (trail.includes(part.sku)) reject('Pack and kit components cannot form a cycle.');
      const linked = await tx.get('SELECT d.manifest FROM catalog_products p LEFT JOIN catalog_product_data d ON d.sku=p.sku WHERE p.sku=?',[part.sku]);
      if (!linked) reject('Unknown pack component ' + part.sku);
      if (linked.manifest) await visitPack(JSON.parse(linked.manifest).skus[0].pack,[...trail,part.sku]);
    }
  }
  await visitPack(item.pack,[sku]);
  for (const lane of lanes.values()) {
    requireItem(lane.item);
    requireRef(parties,lane.supplierId,'supplier');
    requireSources(lane.sourceIds);
    const old = previousManifest?.supplyLanes?.find(row=>row.id===lane.id);
    if (old) {
      const oldSupplier=previousManifest.parties?.find(party=>party.id===old.supplierId);
      if (old.supplierId!==lane.supplierId || oldSupplier?.name!==parties.get(lane.supplierId).name
        || old.supplierCode!==lane.supplierCode || old.supplierPackQty!==lane.supplierPackQty) {
        const receipt=await tx.get(`SELECT l.id FROM catalog_lots l JOIN catalog_lot_lanes s ON l.id=s.lot_id
          WHERE l.sku=? AND s.lane_id=? LIMIT 1`,[sku,lane.id]);
        if (receipt) reject('Create a new supply lane for a different supplier, code or purchase pack after stock is received.',409);
      }
    }
  }
  for (const doc of documents.values()) {
    for (const referenced of doc.items) requireItem(referenced);
    requireRef(sources,doc.sourceId,'document source');
    if (doc.issuedOn && doc.validUntil && doc.validUntil < doc.issuedOn) reject('Document expiry precedes its issue date.');
  }
  for (const row of unique(manifest.listings ?? [],row=>row.market+':'+row.locale,'listing').values()) {
    requireItem(row.item);
    for (const id of row.documentIds ?? []) requireRef(documents,id,'document');
    for (const asset of row.assets ?? []) {
      requireSources(asset.sourceIds);
      requireSources(asset.rightsEvidenceIds);
    }
  }
  for (const row of manifest.relationships ?? []) {
    requireItem(row.from);
    requireSources(row.sourceIds);
    if (row.target.manufacturerId) requireRef(parties,row.target.manufacturerId,'relationship manufacturer');
    if (row.target.item) {
      const target = await tx.get('SELECT revision FROM catalog_product_data WHERE sku=?',[row.target.item.sku]);
      const historic = target && await tx.get('SELECT sku FROM catalog_product_revisions WHERE sku=? AND revision=?',[row.target.item.sku,row.target.item.revision]);
      if (row.target.item.sku === sku || !historic) reject('Select a different, existing SKU revision for the relationship.');
    }
  }
  for (const row of unique(manifest.eligibility ?? [],row=>[row.market,row.supplyLaneId,row.channel,row.buyer.type,...row.buyer.entitlementIds.slice().sort()].join(':'),'eligibility scope').values()) {
    requireItem(row.item);
    requireRef(lanes,row.supplyLaneId,'supply lane');
    if (!lanes.get(row.supplyLaneId).markets.includes(row.market)) reject('Supply lane does not cover '+row.market);
    if (row.reviewDueOn && row.reviewedOn && row.reviewDueOn < row.reviewedOn) reject('Review due date precedes review date.');
    for (const profile of unique(row.profiles,p=>p.route,'regulatory route').values()) {
      requireSources(profile.assessmentSourceIds);
      for (const id of profile.evidenceIds ?? []) requireRef(documents,id,'regulatory evidence');
      for (const assignment of profile.roleAssignments ?? []) requireRef(parties,assignment.partyId,'regulatory party');
    }
  }
  for (const row of manifest.offers ?? []) {
    requireItem(row.item);
    if (row.endsAt && Date.parse(row.endsAt) <= Date.parse(row.startsAt)) reject('Offer end must follow its start.');
    if (row.minPacks % row.orderMultiple) reject('Order minimum must be a whole order multiple.');
    for (const tier of unique(row.tiers ?? [],tier=>tier.minPacks,'quantity tier').values()) {
      if (tier.minPacks <= row.minPacks || tier.minPacks % row.orderMultiple) reject('Quantity tier must exceed the minimum and follow the order multiple.');
    }
  }
  if (verifiedGtin && await tx.get('SELECT sku FROM catalog_product_data WHERE gtin_key=? AND sku<>?',[verifiedGtin,sku])) reject('This verified GTIN belongs to another SKU.',409);
  const revision = (previous?.revision ?? 0) + 1;
  item.revision = revision;
  for (const row of manifest.documents ?? []) row.items.forEach(ref=>{ref.revision=revision;});
  for (const row of [...(manifest.supplyLanes ?? []),...(manifest.listings ?? []),...(manifest.eligibility ?? []),...(manifest.offers ?? [])]) row.item.revision=revision;
  for (const row of manifest.relationships ?? []) row.from.revision=revision;
  const raw = JSON.stringify(manifest);
  await tx.run(`INSERT INTO catalog_product_revisions(sku,revision,manifest,actor,created_at) VALUES(?,?,?,?,?)`,[sku,revision,raw,actor,new Date().toISOString()]);
  const saved = await tx.run(`INSERT INTO catalog_product_data(sku,revision,manifest,brand,gtin_key,expiry_required,shelf_days) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(sku) DO UPDATE SET revision=excluded.revision,manifest=excluded.manifest,brand=excluded.brand,
      gtin_key=excluded.gtin_key,expiry_required=excluded.expiry_required,shelf_days=excluded.shelf_days
      WHERE catalog_product_data.revision=?`,[sku,revision,raw,family.brandName,verifiedGtin,Number(item.inventoryPolicy.expiryTracking),item.inventoryPolicy.minimumShelfLifeDaysOnDelivery ?? 0,revision-1]);
  if (!saved.changes) reject('Catalogue data changed. Reload before saving.',409);
  const partNumber=item.identifiers.find(row=>row.type==='mpn' && row.verification==='verified');
  await tx.run('UPDATE catalog_products SET delivery_profile_id=?,manufacturer_ref=COALESCE(?,manufacturer_ref) WHERE sku=?',
    [deliveryProfileId,partNumber?.value ?? null,sku]);
}
