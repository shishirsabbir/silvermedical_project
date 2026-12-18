import { randomUUID } from 'node:crypto';
import { initTaxonomy, setProductTaxonomy } from './taxonomy.mjs';
import { installCatalogueDefaults, productClassification } from './taxonomy-defaults.mjs';
import { initDeliveryProfiles } from '../delivery-profiles.mjs';

const tables = [
  `CREATE TABLE IF NOT EXISTS catalog_products (
    sku TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    department TEXT NOT NULL, pack TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    family TEXT NOT NULL DEFAULT '', variant TEXT NOT NULL DEFAULT '', manufacturer_ref TEXT NOT NULL DEFAULT '',
    regime TEXT NOT NULL DEFAULT 'unclassified', price_pence INTEGER NOT NULL CHECK(price_pence >= 0),
    tax_bps INTEGER NOT NULL DEFAULT 2000 CHECK(tax_bps BETWEEN 0 AND 10000),
    professional INTEGER NOT NULL DEFAULT 0, required_entitlement TEXT NOT NULL DEFAULT '', sample INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft', territories TEXT NOT NULL DEFAULT '[]',
    providers TEXT NOT NULL DEFAULT '[]', feed_approved INTEGER NOT NULL DEFAULT 0,
    evidence_ref TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS catalog_lots (
    id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog_products(sku),
    lot TEXT NOT NULL, location TEXT NOT NULL, expiry TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL CHECK(quantity >= 0),
    reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved >= 0 AND reserved <= quantity),
    quarantined INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS catalog_lot_sku ON catalog_lots(sku,expiry)`,
  `CREATE TABLE IF NOT EXISTS catalog_lot_serials (
    lot_id TEXT PRIMARY KEY REFERENCES catalog_lots(id), sku TEXT NOT NULL REFERENCES catalog_products(sku),
    serial TEXT NOT NULL, is_receipt INTEGER NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS catalog_serial_original ON catalog_lot_serials(sku,serial) WHERE is_receipt=1',
  `CREATE TABLE IF NOT EXISTS catalog_allocations (
    order_id TEXT NOT NULL, lot_id TEXT NOT NULL REFERENCES catalog_lots(id),
    sku TEXT NOT NULL REFERENCES catalog_products(sku), quantity INTEGER NOT NULL CHECK(quantity > 0),
    shipped INTEGER NOT NULL DEFAULT 0, released INTEGER NOT NULL DEFAULT 0, returned INTEGER NOT NULL DEFAULT 0,
    CHECK(shipped >= 0 AND released >= 0 AND shipped+released <= quantity),
    CHECK(returned >= 0 AND returned <= shipped), PRIMARY KEY(order_id, lot_id))`,
  `CREATE TABLE IF NOT EXISTS catalog_movements (
    id TEXT PRIMARY KEY, lot_id TEXT NOT NULL REFERENCES catalog_lots(id), sku TEXT NOT NULL,
    type TEXT NOT NULL, quantity INTEGER NOT NULL, order_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS catalog_movement_sku ON catalog_movements(sku,created_at)`,
  `CREATE TABLE IF NOT EXISTS catalog_reviews (
    id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog_products(sku), status TEXT NOT NULL,
    reason TEXT NOT NULL, evidence_ref TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS catalog_media (
    id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog_products(sku), kind TEXT NOT NULL,
    filename TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
    actor TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS catalog_withdrawn_documents (
    media_id TEXT PRIMARY KEY REFERENCES catalog_media(id), reason TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS catalog_gallery_images (
    media_id TEXT PRIMARY KEY REFERENCES catalog_media(id), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)))`,
  `CREATE TABLE IF NOT EXISTS catalog_image_sequences (
    sku TEXT PRIMARY KEY REFERENCES catalog_products(sku), last_used INTEGER NOT NULL CHECK(last_used >= 0))`,
  `CREATE TABLE IF NOT EXISTS catalog_image_assets (
    media_id TEXT PRIMARY KEY REFERENCES catalog_media(id) ON DELETE CASCADE,
    formats TEXT NOT NULL, editor_project TEXT NOT NULL, source_types TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS catalog_media_product ON catalog_media(sku,kind,created_at,id)`,
  `CREATE INDEX IF NOT EXISTS catalog_media_recent ON catalog_media(created_at DESC,id DESC)`,
  `CREATE INDEX IF NOT EXISTS catalog_media_kind_recent ON catalog_media(kind,created_at DESC,id DESC)`,
  `CREATE TABLE IF NOT EXISTS catalog_media_requests (
    actor TEXT NOT NULL, request_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
    media_id TEXT NOT NULL REFERENCES catalog_media(id), product_version INTEGER NOT NULL,
    PRIMARY KEY(actor,request_key))`,
  `CREATE TABLE IF NOT EXISTS catalog_product_requests (
    actor TEXT NOT NULL, request_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
    sku TEXT NOT NULL REFERENCES catalog_products(sku), response TEXT NOT NULL,
    PRIMARY KEY(actor,request_key))`,
  `CREATE TABLE IF NOT EXISTS catalog_receipt_keys (
    id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, lot_id TEXT NOT NULL REFERENCES catalog_lots(id))`,
  `CREATE TABLE IF NOT EXISTS catalog_seed_versions (id TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS catalog_product_data (
    sku TEXT PRIMARY KEY REFERENCES catalog_products(sku), revision INTEGER NOT NULL, manifest TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '', gtin_key TEXT UNIQUE, expiry_required INTEGER NOT NULL DEFAULT 0,
    shelf_days INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS catalog_product_revisions (
    sku TEXT NOT NULL REFERENCES catalog_products(sku), revision INTEGER NOT NULL, manifest TEXT NOT NULL,
    actor TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(sku,revision))`,
  `CREATE TABLE IF NOT EXISTS catalog_lot_lanes (
    lot_id TEXT PRIMARY KEY REFERENCES catalog_lots(id), lane_id TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS catalog_public_scopes (
    sku TEXT NOT NULL REFERENCES catalog_products(sku), territory TEXT NOT NULL, lane_id TEXT NOT NULL,
    valid_through TEXT NOT NULL, PRIMARY KEY(sku,territory,lane_id))`,
  `CREATE TABLE IF NOT EXISTS catalog_public_feed_scopes (
    sku TEXT NOT NULL REFERENCES catalog_products(sku), territory TEXT NOT NULL, valid_through TEXT NOT NULL,
    PRIMARY KEY(sku,territory))`,
];

const examples = [
  ['SM-DG-101','stethoscope','Dual-head stethoscope','diagnostics','Single instrument',3850,18,'stethoscope','Forest green'],
  ['SM-CS-201-M','gloves','Nitrile examination gloves','consumables','Box of 100 · Medium',595,30,'gloves','Medium'],
  ['SM-DG-102','otoscope','Pocket diagnostic otoscope','diagnostics','Single instrument',5900,0,'otoscope','Pocket format'],
  ['SM-EQ-401','monitor','Upper-arm blood pressure monitor','equipment','Monitor & cuff',4200,8,'monitor','Monitor and cuff'],
  ['SM-WC-301','gauze','Gauze dressings & bandage','wound-care','Dressing pack',480,25,'gauze','Dressing pack'],
  ['SM-DN-501','instruments','Stainless steel instrument set','dental','Set of 3 instruments',2450,7,'instruments','Three-piece set'],
  ['SM-VT-601','vet','Veterinary examination stethoscope','veterinary','Single instrument',4200,4,'stethoscope','Forest green'],
  ['SM-LB-701','forceps','Laboratory instrument set','laboratory','Set of 3 instruments',2200,11,'instruments','Three-piece set'],
  ['SM-IC-801-L','hygiene','Disposable nitrile gloves','infection-control','Box of 100 · Large',625,16,'gloves','Large'],
  ['SM-CS-201-S','gloves-small','Nitrile examination gloves','consumables','Box of 100 · Small',595,12,'gloves','Small'],
];

export async function initCatalogue(db, { seed = false } = {}) {
  await db.transaction(async tx => {
    for (const statement of tables) await tx.run(statement);
    const authoring = await tx.run("INSERT INTO catalog_seed_versions(id) VALUES ('product-authoring-v1') ON CONFLICT DO NOTHING");
    if (authoring.changes) {
      await tx.run("ALTER TABLE catalog_products ADD COLUMN fulfilment_method TEXT NOT NULL DEFAULT 'own_stock' CHECK(fulfilment_method IN ('own_stock','dropshipping'))");
      await tx.run("ALTER TABLE catalog_products ADD COLUMN supplier_sku TEXT NOT NULL DEFAULT ''");
      await tx.run("ALTER TABLE catalog_products ADD COLUMN supplier_url TEXT NOT NULL DEFAULT ''");
      await tx.run("ALTER TABLE catalog_products ADD COLUMN description_content TEXT NOT NULL DEFAULT ''");
    }
    await tx.run('CREATE TABLE IF NOT EXISTS catalog_sku_serial (id INTEGER PRIMARY KEY CHECK(id=1), last_used INTEGER NOT NULL)');
    await tx.run('CREATE INDEX IF NOT EXISTS catalog_pack_family ON catalog_products(department,LOWER(family),LOWER(variant))');
    await initTaxonomy(tx);
    await installCatalogueDefaults(tx);
    // Only the selected photograph was eligible under the old single-image model.
    await tx.run(`INSERT INTO catalog_gallery_images(media_id)
      SELECT m.id FROM catalog_media m JOIN catalog_products p ON p.sku=m.sku
      WHERE m.kind='image' AND p.image=('/api/v1/media/' || m.id) ON CONFLICT DO NOTHING`);
    if (!seed) return;
    const marker = await tx.run('INSERT INTO catalog_seed_versions (id) VALUES (?) ON CONFLICT(id) DO NOTHING', ['demo-v1']);
    if (!marker.changes) return;
    for (const [sku,slug,name,dept,pack,price,stock,photo,variant] of examples) {
      const now = new Date().toISOString();
      const { department, taxonomyId } = await productClassification(tx, { sku, department: dept });
      // A demo seed never overwrites an existing SKU, receipt or review.
      const result = await tx.run(`INSERT INTO catalog_products
        (sku,slug,name,department,pack,price_pence,professional,sample,status,territories,providers,
         description,family,variant,image,manufacturer_ref,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,1,'approved',?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      [sku,slug,name,department,pack,price,Number(slug === 'instruments'),'["GB"]','["local"]',
        'Illustrative catalogue record for development.',slug.startsWith('gloves') ? 'exam-gloves' : slug,
        variant,'/images/catalogue/'+photo+'.webp','SAMPLE-'+sku,now,now]);
      if (!result.changes) continue;
      await setProductTaxonomy(tx, sku, department, taxonomyId);
      if (!stock) continue;
      const id = randomUUID();
      await tx.run(`INSERT INTO catalog_lots(id,sku,lot,location,quantity,created_at) VALUES(?,?,?,?,?,?)`,
        [id,sku,'DEMO-'+sku,'Demo shelf',stock,now]);
      await tx.run(`INSERT INTO catalog_movements(id,lot_id,sku,type,quantity,reason,actor,created_at)
        VALUES(?,?,?,'receipt',?,'Synthetic opening balance','seed',?)`,[randomUUID(),id,sku,stock,now]);
    }
  });
  await initDeliveryProfiles(db);
}
