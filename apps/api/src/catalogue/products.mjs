import { approvedListing, grossPrice, gtinKey, publicProductData, publicationIssues, saleLanes, sellablePackLabel, standardOffer } from './product-data.mjs';
import { marketForTerritory } from '../markets.mjs';
import { compatibleDeliveryServices, defaultDeliveryProfileId, requireDeliveryProfile } from '../delivery-profiles.mjs';
import { departmentAlias, setProductTaxonomy, taxonomyNode, taxonomyNodes } from './taxonomy.mjs';
import { productClassification } from './taxonomy-defaults.mjs';
import { productDescription, productSlug, webUrl } from '../../../../packages/contracts/catalogue-authoring.mjs';

export function fail(statusCode, message) {
  throw Object.assign(new Error(message), {statusCode});
}
export function string(value, name, max = 256, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(400, 'Invalid '+name);
  return value.trim();
}
export function integer(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(400, 'Invalid '+name);
  return value;
}
export function bool(value, name) {
  if (typeof value !== 'boolean') fail(400, 'Invalid '+name);
  return value;
}
export const regimes = ['unclassified','device','ivd','ppe','biocide','medicine','ordinary','other'];
export const states = ['draft','approved','held','archived'];
export function choices(value, allowed, name) {
  if (!Array.isArray(value) || value.some(item => !allowed.includes(item))) fail(400, 'Invalid '+name);
  return [...new Set(value)];
}
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function validateProduct(input, current, { generateSku = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Product details are required');
  const p = {...current, ...input};
  const sku = generateSku && p.sku === undefined ? null : string(p.sku,'SKU',80).toUpperCase();
  if (sku && !/^[A-Z0-9][A-Z0-9._-]*$/.test(sku)) fail(400,'Use letters, numbers, dots, underscores or hyphens in the SKU');
  const name = string(p.name,'name',200);
  const slug = string(p.slug ?? (sku ? sku.toLowerCase().replace(/[._]+/g,'-') : productSlug(name) || 'product'),'slug',96);
  const department = string(p.department,'department',80);
  if (!slugPattern.test(slug) || !slugPattern.test(department)) fail(400,'Use lowercase URL slugs for slug and department');
  const classification = input.taxonomyId === undefined
    ? (current?.department === department ? current.taxonomyId : undefined)
    : string(input.taxonomyId, 'catalogue classification', 80);
  const regime = p.regime ?? 'unclassified';
  if (!regimes.includes(regime)) fail(400,'Invalid product regime');
  const fulfilmentMethod = p.fulfilmentMethod ?? 'own_stock';
  if (!['own_stock','dropshipping'].includes(fulfilmentMethod)) fail(400,'Choose a fulfilment method.');
  const supplierSku = fulfilmentMethod === 'dropshipping' ? string(p.supplierSku,'supplier SKU / Article number',160) : '';
  const supplierUrl = fulfilmentMethod === 'dropshipping' ? webUrl(string(p.supplierUrl,'source product URL',2048)) : '';
  if (supplierUrl === null || supplierUrl.length > 2048) fail(400,'Enter a valid HTTP or HTTPS source product URL.');
  const rich = input.descriptionContent === undefined && input.description !== undefined && input.description !== current?.description
    ? null : p.descriptionContent;
  let description = string(p.description ?? '','description',4000,false);
  let descriptionContent = null;
  if (rich !== undefined && rich !== null) {
    try { ({content: descriptionContent, text: description} = productDescription(rich)); }
    catch (error) { fail(400,error.message); }
  }
  return {
    sku, slug, department, name, pack:string(p.pack,'pack',170),
    pricePence:integer(p.pricePence,'price in pence',0,100000000), taxBps:integer(p.taxBps ?? 2000,'tax basis points',0,10000),
    description, descriptionContent, fulfilmentMethod, supplierSku, supplierUrl, variant:string(p.variant ?? '','variant',160,false),
    family:string(p.family ?? slug,'family',100), manufacturerRef:string(p.manufacturerRef ?? '','manufacturer reference',160,false),
    professional:bool(p.professional ?? false,'professional control'), requiredEntitlement:string(p.requiredEntitlement ?? '','entitlement code',100,false), regime,
    catalogue: p.catalogue,
    taxonomyId: classification,
    ...(input.deliveryProfileId !== undefined ? { deliveryProfileId:string(input.deliveryProfileId,'delivery profile',96) } : {}),
  };
}
export async function insertDraft(tx,p) {
  const now = new Date().toISOString();
  const { department, taxonomyId } = await productClassification(tx, p);
  const deliveryProfileId = p.deliveryProfileId ?? defaultDeliveryProfileId;
  await requireDeliveryProfile(tx,deliveryProfileId);
  const row = await tx.run(`INSERT INTO catalog_products
    (sku,slug,department,name,pack,price_pence,tax_bps,description,variant,family,manufacturer_ref,professional,required_entitlement,regime,
      fulfilment_method,supplier_sku,supplier_url,description_content,delivery_profile_id,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    [p.sku,p.slug,department,p.name,p.pack,p.pricePence,p.taxBps,p.description,p.variant,p.family,p.manufacturerRef,Number(p.professional),p.requiredEntitlement,p.regime,
      p.fulfilmentMethod,p.supplierSku,p.supplierUrl,p.descriptionContent ? JSON.stringify(p.descriptionContent) : '',deliveryProfileId,now,now]);
  if (row.changes) await setProductTaxonomy(tx, p.sku, department, taxonomyId);
  return Boolean(row.changes);
}

export const today = () => new Date().toISOString().slice(0,10);
const mediaPrefix = '/api/v1/media/';
function projection(publicRead, market) {
  const marketStock = publicRead ? `AND (d.manifest IS NULL OR EXISTS (
    SELECT 1 FROM catalog_lot_lanes t JOIN catalog_public_scopes s ON s.sku=l.sku AND s.lane_id=t.lane_id
    WHERE t.lot_id=l.id AND s.territory=? AND s.valid_through>=?))` : '';
  const marketPrice = market ? marketPriceSql : 'NULL';
  return `SELECT p.*, ${marketPrice} AS market_price, d.manifest, d.brand, d.gtin_key, COALESCE(a.node_id,p.department) AS taxonomy_id,
    image_asset.formats AS image_formats,
    COALESCE((SELECT SUM(l.quantity-l.reserved) FROM catalog_lots l
    WHERE l.sku=p.sku AND l.quarantined=0 AND (l.expiry>=? OR (l.expiry='' AND COALESCE(d.expiry_required,0)=0))
    ${marketStock}),0) AS available FROM catalog_products p LEFT JOIN catalog_product_data d ON d.sku=p.sku
    LEFT JOIN catalog_taxonomy_assignments a ON a.sku=p.sku
    LEFT JOIN catalog_image_assets image_asset ON image_asset.media_id =
      CASE WHEN p.image LIKE '${mediaPrefix}%' THEN SUBSTR(p.image,${mediaPrefix.length + 1}) END`;
}

const marketPriceSql = `(SELECT mp.price_minor FROM commerce_market_prices mp WHERE mp.market_id=?
  AND mp.currency=? AND mp.sku=p.sku AND mp.price_minor IS NOT NULL)`;
const priceParams = market => market ? [market.id,market.currency] : [];

async function publicMarket(db,territory,markets) {
  if (markets) {
    const market = await marketForTerritory(db,territory);
    if (market) return market;
  } else if (['GB','NI'].includes(territory)) return null;
  fail(400,'Unsupported catalogue territory');
}

async function laneStock(db,sku,lanes,expiryRequired) {
  if (!lanes.length) return 0;
  const row = await db.get(`SELECT COALESCE(SUM(l.quantity-l.reserved),0) AS available
    FROM catalog_lots l JOIN catalog_lot_lanes s ON s.lot_id=l.id WHERE l.sku=? AND l.quarantined=0
    AND (l.expiry>=? OR (l.expiry='' AND ?=0)) AND s.lane_id IN (${lanes.map(()=>'?').join(',')})`,
  [sku,today(),Number(expiryRequired),...lanes]);
  return Number(row.available);
}

export function publicMediaUrl(id, territory = 'GB', size = false) {
  const query = new URLSearchParams();
  if (territory !== 'GB') query.set('territory',territory);
  if (size && size !== 'master') query.set('size', size === true ? 'thumb' : String(size));
  return mediaPrefix+id+(query.size ? '?'+query : '');
}
export function imageDisplayInfo(raw, urlFor) {
  if (!raw) return {};
  const formats = JSON.parse(raw);
  const master = formats.find(entry => entry.size === 'master');
  return {
    width: master.width, height: master.height,
    sizes: formats.map(({ size, width, height, bytes }) => ({ url: urlFor(size), width, height, bytes })),
  };
}
function mapProduct(p, staff, territory, withDescription = true, market = null) {
  const catalogue = p.manifest ? JSON.parse(p.manifest) : undefined;
  const data = publicProductData(catalogue,territory,market?.locale);
  const listing = approvedListing(catalogue,territory,market?.locale);
  const offer = !staff && catalogue && standardOffer(catalogue,{territory,professional:false,entitlements:[],currency:market?.currency});
  const taxBps = market?.taxBps ?? p.tax_bps;
  const product = {
    sku:p.sku,slug:p.slug,name:!staff && listing ? listing.title : p.name,department:p.department,
    pack:staff ? p.pack : sellablePackLabel(catalogue,p.pack),
    description:p.description_content ? p.description : !staff && listing?.description ? listing.description : p.description,
    descriptionContent:withDescription && p.description_content ? JSON.parse(p.description_content) : undefined,
    pricePence:p.market_price ?? (offer?.checkoutMode==='online'?grossPrice(offer.netMinor,taxBps):p.price_pence),
    currency:market?.currency ?? 'GBP',
    taxBps,family:p.family,variant:p.variant,manufacturerRef:!staff && data ? data.mpn ?? '' : p.manufacturer_ref,
    professional:Boolean(p.professional || market?.buyerPolicy==='professional'),requiredEntitlement:p.required_entitlement,stock:Number(p.available),sample:Boolean(p.sample),
    image:!staff && p.image.startsWith(mediaPrefix) ? publicMediaUrl(p.image.slice(mediaPrefix.length),territory) : p.image,
    ...(!staff && p.image_formats ? imageDisplayInfo(p.image_formats, size =>
      publicMediaUrl(p.image.slice(mediaPrefix.length), territory, size)) : {}),
    territories:JSON.parse(p.territories),providers:JSON.parse(p.providers),
    productData:data,
    buying:offer?.checkoutMode==='online' ? { minimumPacks:offer.minPacks, orderMultiple:offer.orderMultiple } : undefined,
  };
  return staff ? {...product,taxonomyId:p.taxonomy_id,status:p.status,version:p.version,regime:p.regime,feedApproved:Boolean(p.feed_approved),
    fulfilmentMethod:p.fulfilment_method,supplierSku:p.supplier_sku,supplierUrl:p.supplier_url,
    deliveryProfileId:p.delivery_profile_id,
    evidenceRef:p.evidence_ref,updatedAt:p.updated_at,catalogue,
    publicationIssues:publicationIssues(catalogue,{territories:product.territories,professional:product.professional,
      entitlement:product.requiredEntitlement,image:p.image,sample:product.sample,today:today()})} : product;
}
export async function getProduct(db,key,{staff=false, territory='GB', bySku=false, includeSamples=true, withDocuments=false, markets=false} = {}) {
  const market = staff ? null : await publicMarket(db,territory,markets);
  if (market && market.state!=='open') fail(404,'Product not found');
  const cond = bySku ? 'p.sku=?' : '(p.slug=? OR p.sku=?)';
  const params = bySku ? [key] : [key,key.toUpperCase()];
  const visibility = staff ? '' : ` AND p.status='approved' AND p.territories LIKE ?
    AND (d.manifest IS NULL OR EXISTS (SELECT 1 FROM catalog_public_scopes s WHERE s.sku=p.sku AND s.territory=? AND s.valid_through>=?))`;
  const row = await db.get(projection(!staff,market)+' WHERE '+cond + (includeSamples ? '' : ' AND p.sample=0') + visibility,
    [...priceParams(market),today(),...(staff ? [] : [territory,today()]),...params,...(staff ? [] : ['%"'+territory+'"%',territory,today()])]);
  if (!row || (market?.pricingMode==='price-list' && row.market_price===null)) fail(404,'Product not found');
  const product=mapProduct(row,staff,territory,true,market);
  if (!staff && withDocuments) {
    product.deliveryServices = await compatibleDeliveryServices(db,[row.delivery_profile_id]);
  }
  if (staff && product.catalogue?.skus[0]?.pack.child) {
    const child=await db.get('SELECT manifest FROM catalog_product_data WHERE sku=?',[product.catalogue.skus[0].pack.child.sku]);
    if (child) product.containedPackLevel=JSON.parse(child.manifest).skus[0].pack.level;
  }
  if (withDocuments) {
    const docs=await db.all(`SELECT m.id,m.filename FROM catalog_media m WHERE m.sku=? AND m.kind='document' AND
      NOT EXISTS(SELECT 1 FROM catalog_withdrawn_documents w WHERE w.media_id=m.id) ORDER BY m.created_at,m.id`,[row.sku]);
    product.documents=docs.filter(doc=>staff || publicDocumentAllowed(row.manifest,doc.id,territory))
      .map(d=>({id:d.id,filename:d.filename,url:publicMediaUrl(d.id,territory)}));
    const images=await db.all(`SELECT m.id,a.formats FROM catalog_media m
      JOIN catalog_gallery_images g ON g.media_id=m.id LEFT JOIN catalog_image_assets a ON a.media_id=m.id
      WHERE m.sku=? AND g.active=1 ORDER BY CASE WHEN ('${mediaPrefix}' || m.id)=? THEN 0 ELSE 1 END,m.created_at,m.id`,
      [row.sku,row.image]);
    product.images=images.map(({id, formats})=>({
      id,primary:publicMediaUrl(id)===row.image,url:publicMediaUrl(id,territory),thumbUrl:publicMediaUrl(id,territory,true),
      ...imageDisplayInfo(formats, size => publicMediaUrl(id, territory, size)),
    }));
  }
  return product;
}
export function publicDocumentAllowed(raw,id,territory) {
  if (!raw) return true;
  const manifest=JSON.parse(raw);
  return Boolean(manifest.documents?.some(doc=>doc.assetId==='media-'+id &&
    manifest.listings?.some(row=>row.market===territory && row.status==='approved' && row.documentIds?.includes(doc.id))
    && doc.markets.includes(territory) && doc.visibility==='public' && doc.status==='approved'
    && (!doc.validUntil || doc.validUntil>=today())));
}
export async function listProducts(db,query={}, {staff=false,feed=false,includeSamples=true,markets=false}={}) {
  const filters = [];
  const publicRead = !staff || feed;
  const term = query.q ?? query.query;
  const territory = query.territory ?? 'GB';
  const market = publicRead ? await publicMarket(db,territory,markets) : null;
  if (market && market.state!=='open') return {items:[],total:0};
  const params = publicRead ? [...priceParams(market),today(),territory,today()] : [today()];
  if (publicRead) {
    filters.push("status='approved' AND territories LIKE ?");
    filters.push('(manifest IS NULL OR EXISTS (SELECT 1 FROM catalog_public_scopes s WHERE s.sku=products.sku AND s.territory=? AND s.valid_through>=?))');
    params.push('%"'+territory+'"%',territory,today());
    if (market?.pricingMode==='price-list') filters.push('market_price IS NOT NULL');
  } else if (query.status) {
    if (!states.includes(query.status)) fail(400,'Invalid publication status');
    filters.push('status=?'); params.push(query.status);
  }
  if (!includeSamples || feed) filters.push('sample=0');
  if (feed) {
    filters.push('feed_approved=1 AND available>0');
    filters.push('(manifest IS NULL OR EXISTS (SELECT 1 FROM catalog_public_feed_scopes s WHERE s.sku=products.sku AND s.territory=? AND s.valid_through>=?))');
    params.push(territory,today());
  }
  if (term) {
    const search = '%'+string(term,'search',200).toLowerCase().replace(/[!%_]/g,'!$&')+'%';
    filters.push("(LOWER(name) LIKE ? ESCAPE '!' OR LOWER(sku) LIKE ? ESCAPE '!' OR LOWER(manufacturer_ref) LIKE ? ESCAPE '!' OR LOWER(brand) LIKE ? ESCAPE '!' OR gtin_key=?)");
    params.push(search,search,search,search,gtinKey(term.trim()) ?? '');
  }
  const department = query.department ? string(query.department,'department',80) : '';
  const alias = department ? await departmentAlias(db, department) : null;
  if (department) { filters.push('department=?'); params.push(alias?.department ?? department); }
  const classification = query.taxonomy
    ? await departmentAlias(db, query.taxonomy) ?? await taxonomyNode(db, query.taxonomy)
    : null;
  for (const node of [alias, classification]) {
    if (!node) continue;
    if (node === classification) { filters.push('department=?'); params.push(node.department); }
    if (node.depth) {
      filters.push(`taxonomy_id IN (WITH RECURSIVE descendants(id) AS (
        SELECT id FROM catalog_taxonomy_nodes WHERE id=?
        UNION ALL SELECT child.id FROM catalog_taxonomy_nodes child JOIN descendants parent ON child.parent_id=parent.id
      ) SELECT id FROM descendants)`);
      params.push(node.id);
    }
  }
  if (query.family) { filters.push('family=?'); params.push(string(query.family,'family',100)); }
  for (const field of ['available','professional']) {
    if (query[field] === undefined) continue;
    if (!['true','false'].includes(String(query[field]))) fail(400,'Invalid '+field);
    const enabled = String(query[field]) === 'true';
    filters.push(field === 'available' ? (enabled ? 'available>0' : 'available=0') : 'professional='+Number(enabled));
  }
  const order = {low:'COALESCE(market_price,price_pence) ASC',high:'COALESCE(market_price,price_pence) DESC',az:'LOWER(name) ASC',featured:'created_at ASC'};
  if (!publicRead) {
    Object.assign(order,{za:'LOWER(name) DESC','stock-low':'available ASC','stock-high':'available DESC'});
  }
  const sort = String(query.sort ?? 'featured');
  if (!Object.hasOwn(order,sort)) fail(400,'Invalid sort');
  const limit = integer(Number(query.limit ?? (feed ? 250 : 50)),'limit',1,250);
  const offset = integer(Number(query.offset ?? 0),'offset',0,10000000);
  const source = ' FROM ('+projection(publicRead,market)+') AS products'+(filters.length ? ' WHERE '+filters.join(' AND ') : '');
  const count = await db.get('SELECT COUNT(*) AS total'+source,params);
  const items = await db.all('SELECT *'+source+' ORDER BY '+order[sort]+',sku ASC LIMIT ? OFFSET ?',[...params,limit,offset]);
  return {items:items.map(p=>mapProduct(p,!publicRead,territory,false,market)),total:Number(count.total)};
}

export async function publicTaxonomy(db, territory, includeSamples, markets=false) {
  const market = await publicMarket(db,territory,markets);
  if (market && market.state!=='open') return [];
  const requirePrices = market?.pricingMode==='price-list';
  const rows = await db.all(`SELECT DISTINCT COALESCE(a.node_id,p.department) AS id
    FROM catalog_products p LEFT JOIN catalog_taxonomy_assignments a ON a.sku=p.sku
    LEFT JOIN catalog_product_data d ON d.sku=p.sku
    WHERE p.status='approved' AND p.territories LIKE ?
    AND (d.manifest IS NULL OR EXISTS (SELECT 1 FROM catalog_public_scopes s
      WHERE s.sku=p.sku AND s.territory=? AND s.valid_through>=?))
    ${requirePrices ? 'AND '+marketPriceSql+' IS NOT NULL' : ''}
    ${includeSamples ? '' : 'AND p.sample=0'}`, ['%"'+territory+'"%',territory,today(),...(requirePrices ? priceParams(market) : [])]);
  const nodes = await taxonomyNodes(db);
  const byId = new Map(nodes.map(node=>[node.id,node]));
  const visible = new Set();
  for (const row of rows) {
    for (let node = byId.get(row.id); node && !visible.has(node.id); node = byId.get(node.parentId)) {
      visible.add(node.id);
    }
  }
  return nodes.filter(node=>visible.has(node.id));
}
export async function quoteProduct(db,sku,{territory='GB',professional=false,entitlements=[],provider='local',quantity,market,prices}={}) {
  const row = await getProduct(db,sku,{staff:true,bySku:true});
  if (row.status !== 'approved' || !row.territories.includes(territory) || !row.providers.includes(provider)
    || (row.professional && !professional) || (row.requiredEntitlement && !entitlements.includes(row.requiredEntitlement))
    || (row.sample && provider !== 'local')) fail(409,'Product is unavailable for this buyer, destination or payment method');
  if (row.fulfilmentMethod === 'dropshipping') fail(409,'This product is unavailable for online checkout.');
  if (market?.pricingMode==='price-list' && !prices?.has(sku)) fail(409,'This SKU has no price for the destination.');
  row.taxBps=market?.taxBps ?? row.taxBps;
  if (row.catalogue) {
    row.pack=sellablePackLabel(row.catalogue,row.pack);
    row.allowedSupplyLanes = saleLanes(row.catalogue,{territory,professional,entitlements,today:today()});
    if (!row.allowedSupplyLanes.length) fail(409,'Product has no current approval for this buyer and destination');
    row.stock = await laneStock(db,sku,row.allowedSupplyLanes,row.catalogue.skus[0].inventoryPolicy.expiryTracking);
    if (row.catalogue.offers?.some(offer=>offer.status==='active' &&
      (!market || market.pricingMode==='catalogue' || offer.market===territory)) && quantity !== undefined) {
      const offer=standardOffer(row.catalogue,{territory,professional,entitlements,currency:market?.currency});
      if (!offer || offer.checkoutMode!=='online') fail(409,'This SKU has no current online offer for this buyer');
      if (quantity<offer.minPacks || quantity%offer.orderMultiple) fail(400,'Check the order minimum and pack multiple for '+sku);
      const tier=(offer.tiers ?? []).filter(tier=>tier.minPacks<=quantity).sort((a,b)=>b.minPacks-a.minPacks)[0];
      row.pricePence=grossPrice(tier?.netMinor ?? offer.netMinor,row.taxBps);
    }
  }
  row.pricePence=prices?.get(sku) ?? row.pricePence;
  return row;
}
