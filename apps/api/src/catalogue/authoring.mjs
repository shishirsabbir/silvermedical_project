import { containedPackLevels } from '../../../../packages/contracts/catalogue-authoring.mjs';
import { fail, string } from './products.mjs';

const prefixes = { human: 'SMH', dental: 'SMD', veterinary: 'SMV' };
const automaticSku = /^SM[HDV](\d{6})$/;

export async function assignSku(tx, department) {
  if (!Object.hasOwn(prefixes, department)) fail(400, 'Choose Human, Dental or Veterinary to generate a SKU.');
  const existing = await tx.get('SELECT last_used FROM catalog_sku_serial WHERE id=1');
  if (!existing) {
    const rows = await tx.all(`SELECT sku FROM catalog_products WHERE LENGTH(sku)=9
      AND (sku LIKE 'SMH%' OR sku LIKE 'SMD%' OR sku LIKE 'SMV%')`);
    const last = rows.reduce((max, row) => Math.max(max, Number(automaticSku.exec(row.sku)?.[1] ?? 0)), 0);
    await tx.run('INSERT INTO catalog_sku_serial(id,last_used) VALUES (1,?) ON CONFLICT(id) DO NOTHING', [last]);
  }
  for (;;) {
    const next = await tx.get('UPDATE catalog_sku_serial SET last_used=last_used+1 WHERE id=1 RETURNING last_used');
    if (next.last_used > 999999) fail(409, 'The six-digit SKU sequence is full.');
    const serial = String(next.last_used).padStart(6, '0');
    const used = await tx.get('SELECT sku FROM catalog_products WHERE sku IN (?,?,?)',
      Object.values(prefixes).map(prefix => prefix + serial));
    if (!used) return prefixes[department] + serial;
  }
}

export async function availableSlug(tx, base, sku) {
  let slug = base;
  for (let attempt = 1; await tx.get('SELECT sku FROM catalog_products WHERE slug=?', [slug]); attempt++) {
    const suffix = '-' + sku.toLowerCase() + (attempt === 1 ? '' : '-' + attempt);
    slug = base.slice(0, 96 - suffix.length).replace(/-$/, '') + suffix;
  }
  return slug;
}

export async function packCandidates(db, input) {
  const department = string(input.department, 'department', 80);
  const family = string(input.family, 'product family', 100);
  const variant = string(input.variant ?? '', 'variant', 160, false);
  const level = string(input.level, 'contained pack level', 20);
  const sku = string(input.sku ?? '', 'SKU', 80, false);
  const rows = await db.all(`SELECT p.sku,p.name,p.pack,d.manifest FROM catalog_products p
    JOIN catalog_product_data d ON d.sku=p.sku
    WHERE p.department=? AND LOWER(p.family)=LOWER(?) AND LOWER(p.variant)=LOWER(?) AND p.sku<>?
      AND p.status<>'archived' ORDER BY p.name,p.sku`, [department,family,variant,sku]);
  return rows.filter(row => JSON.parse(row.manifest).skus[0].pack.level === level)
    .map(({sku, name, pack}) => ({sku, name, pack}));
}

export async function prepareAuthoredCatalogue(tx, catalogue, product, options = {}) {
  if (!catalogue || !Array.isArray(catalogue.skus) || catalogue.skus.length !== 1) return catalogue;
  const document = structuredClone(catalogue);
  const item = document.skus[0];
  if (!item || typeof item !== 'object') return catalogue;
  if (options.generated) {
    const originalSku = item.sku;
    const rekey = ref => {
      if (typeof originalSku === 'string' && ref?.sku === originalSku) ref.sku = product.sku;
    };
    rekey(item);
    for (const key of ['supplyLanes', 'eligibility', 'offers', 'listings'])
      for (const row of Array.isArray(document[key]) ? document[key] : []) rekey(row?.item);
    for (const row of Array.isArray(document.documents) ? document.documents : [])
      for (const ref of Array.isArray(row?.items) ? row.items : []) rekey(ref);
    for (const row of Array.isArray(document.relationships) ? document.relationships : []) rekey(row?.from);
    if (options.guided) {
      for (const row of Array.isArray(document.listings) ? document.listings : [])
        if (row && typeof row === 'object') row.slug = product.slug;
      const source = Array.isArray(document.sources) && document.sources.find(row =>
        row?.id === 'editor-source' && row.kind === 'internal_review');
      if (source) source.locator = 'urn:silvermedical:catalogue:draft:' + product.sku;
      if (typeof item.familyId === 'string' && item.familyId.startsWith('draft-') && item.inventoryPolicy?.stockItemId === item.familyId)
        item.inventoryPolicy.stockItemId = 'sku-' + product.sku.toLowerCase();
    }
  }
  if (options.innerLevel && item.pack?.configuration === 'homogeneous_pack') {
    const { pack } = item;
    if (!Object.hasOwn(containedPackLevels, pack.level) || !containedPackLevels[pack.level].includes(options.innerLevel))
      fail(400, 'Choose an inner pack level below the sellable pack level.');
    if (pack.child && pack.child.sku === options.existingChild) return document;
    const choices = await packCandidates(tx, { ...product, level: options.innerLevel });
    if (pack.child) {
      if (!choices.some(row => row.sku === pack.child.sku)) fail(400, 'Choose a contained SKU that matches this family, variant and pack level.');
    } else if (choices.length > 1) {
      fail(400, 'Select a contained SKU from the matching packs.');
    } else if (choices.length === 1) {
      pack.child = { sku: choices[0].sku, quantity: pack.quantity };
      delete pack.quantity;
      delete pack.unit;
    } else if (!pack.unit) fail(400, 'Enter the counting unit for the sellable pack.');
  }
  return document;
}
