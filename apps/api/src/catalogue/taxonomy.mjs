import { randomUUID } from 'node:crypto';
import { catalogueDepartments, defaultTaxonomyIcons, taxonomyIcons } from '../../../../packages/contracts/taxonomy.mjs';

const taxonomyTables = [
  `CREATE TABLE IF NOT EXISTS catalog_taxonomy_nodes (
    id TEXT PRIMARY KEY, parent_id TEXT REFERENCES catalog_taxonomy_nodes(id),
    department TEXT NOT NULL, depth INTEGER NOT NULL CHECK(depth BETWEEN 0 AND 3),
    slug TEXT NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    CHECK((depth=0 AND parent_id IS NULL) OR (depth>0 AND parent_id IS NOT NULL)),
    UNIQUE(parent_id, slug))`,
  `CREATE TABLE IF NOT EXISTS catalog_taxonomy_assignments (
    sku TEXT PRIMARY KEY REFERENCES catalog_products(sku) ON DELETE CASCADE,
    node_id TEXT NOT NULL REFERENCES catalog_taxonomy_nodes(id))`,
  `CREATE TABLE IF NOT EXISTS catalog_department_aliases (
    slug TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES catalog_taxonomy_nodes(id))`,
  'CREATE INDEX IF NOT EXISTS catalog_taxonomy_node_skus ON catalog_taxonomy_assignments(node_id,sku)',
  'CREATE INDEX IF NOT EXISTS catalog_products_department ON catalog_products(department)',
];

function reject(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

export async function initTaxonomy(db) {
  for (const sql of taxonomyTables) await db.run(sql);
}

function project(row) {
  return { id: row.id, parentId: row.parent_id, department: row.department, depth: row.depth,
    slug: row.slug, name: row.name, icon: row.icon, version: row.version };
}

export async function taxonomyNodes(db) {
  const rows = await db.all('SELECT * FROM catalog_taxonomy_nodes ORDER BY depth,LOWER(name),id');
  return rows.map(project);
}

export async function taxonomyNode(db, id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) reject(400, 'Choose a catalogue classification.');
  const row = await db.get('SELECT * FROM catalog_taxonomy_nodes WHERE id=?', [id]);
  if (!row) reject(404, 'Catalogue classification not found.');
  return project(row);
}

export async function departmentAlias(db, slug) {
  const row = await db.get(`SELECT n.* FROM catalog_department_aliases a
    JOIN catalog_taxonomy_nodes n ON n.id=a.node_id WHERE a.slug=?`, [slug]);
  return row ? project(row) : null;
}

function nodeFields(input, defaultIcon) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) reject(400, 'Enter a name of up to 80 characters.');
  const icon = input.icon ?? defaultIcon;
  if (typeof icon !== 'string' || !Object.hasOwn(taxonomyIcons, icon)) reject(400, 'Choose a catalogue icon.');
  return { name, icon };
}

async function checkName(db, name, parentId, excluding = '') {
  const sibling = parentId
    ? await db.get('SELECT id FROM catalog_taxonomy_nodes WHERE parent_id=? AND LOWER(name)=LOWER(?) AND id<>?', [parentId,name,excluding])
    : await db.get('SELECT id FROM catalog_taxonomy_nodes WHERE parent_id IS NULL AND LOWER(name)=LOWER(?) AND id<>?', [name,excluding]);
  if (sibling) reject(409, 'This name already exists at the selected level.');
}

export function taxonomySlug(name) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0,80).replace(/^-|-$/g, '');
}

export async function createTaxonomyNode(db, input) {
  if (input.parentId == null) reject(400, 'Choose Human, Dental or Veterinary as the department.');
  const parent = await taxonomyNode(db, input.parentId);
  const depth = parent.depth + 1;
  if (depth > 3) reject(400, 'Type is the last level of the catalogue.');
  const { name, icon } = nodeFields(input, defaultTaxonomyIcons[depth]);
  const identity = randomUUID();
  const slug = taxonomySlug(name) || 'classification-' + identity;
  await checkName(db, name, parent.id);
  const result = await db.run(`INSERT INTO catalog_taxonomy_nodes(id,parent_id,department,depth,slug,name,icon)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`, [identity,parent.id,parent.department,depth,slug,name,icon]);
  if (!result.changes) reject(409, 'A classification with this URL name already exists at this level.');
  return taxonomyNode(db, identity);
}

export async function updateTaxonomyNode(db, id, input) {
  const current = await taxonomyNode(db, id);
  if (!Number.isSafeInteger(input.version) || input.version < 1) reject(400, 'A classification version is required.');
  const { name, icon } = nodeFields({ name: input.name ?? current.name, icon: input.icon }, current.icon);
  if (current.depth === 0 && name !== catalogueDepartments.find(department => department.id === id)?.name)
    reject(400, 'Department names are fixed.');
  await checkName(db, name, current.parentId, id);
  const changed = await db.run('UPDATE catalog_taxonomy_nodes SET name=?,icon=?,version=version+1 WHERE id=? AND version=?',
    [name,icon,id,input.version]);
  if (!changed.changes) reject(409, 'This classification changed. Reload and try again.');
  return taxonomyNode(db, id);
}

export async function setProductTaxonomy(db, sku, department, id) {
  if (!catalogueDepartments.some(root => root.id === department)) reject(400, 'Choose a catalogue department.');
  const node = id ? await taxonomyNode(db, id) : null;
  if (node && node.department !== department) reject(400, 'The classification must belong to the selected department.');
  if (!node?.depth) {
    await db.run('DELETE FROM catalog_taxonomy_assignments WHERE sku=?', [sku]);
    return;
  }
  await db.run(`INSERT INTO catalog_taxonomy_assignments(sku,node_id) VALUES(?,?)
    ON CONFLICT(sku) DO UPDATE SET node_id=excluded.node_id`, [sku,node.id]);
}
