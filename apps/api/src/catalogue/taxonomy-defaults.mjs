import { readFileSync } from 'node:fs';
import { catalogueDepartments } from '../../../../packages/contracts/taxonomy.mjs';
import { createTaxonomyNode, departmentAlias, setProductTaxonomy, taxonomyNode, taxonomySlug } from './taxonomy.mjs';

const starter = JSON.parse(readFileSync(new URL('../../../../assets/catalogue/praxisdienst-taxonomy.json', import.meta.url), 'utf8'));
const formerNames = {
  'Infusion/Injection': 'Injection & Infusion',
  'Dressing Material': 'Dressings & Wound Care',
  Hygiene: 'Hygiene & Infection Control',
  Emergency: 'Emergency & First Aid',
  'Lab Equipment': 'Laboratory Equipment & Supplies',
  Furniture: 'Clinical Furniture',
  Organisation: 'Practice Organisation',
  'Medical Clothing': 'Clinical Workwear',
};
const formerDepartments = {
  'clinical-supplies': null,
  consumables: 'Hygiene',
  diagnostics: 'Diagnostics',
  'wound-care': 'Dressing Material',
  equipment: 'Furniture',
  laboratory: 'Lab Equipment',
  'infection-control': 'Hygiene',
};
const roots = new Set(catalogueDepartments.map(root => root.id));

const stethoscope = ['Diagnostics', 'General Diagnostics', 'Stethoscopes'];
const monitor = ['Diagnostics', 'General Diagnostics', 'Digital Blood Pressure Monitors'];
const gloves = ['Hygiene', 'Protective Equipment', 'Examination Gloves'];
const bandages = ['Dressing Material', 'Bandages & Wound Dressings'];
const fixturePaths = new Map([
  ['SM-DG-101', stethoscope],
  ['SM-DG-102', ['Diagnostics', 'General Diagnostics', 'Otoscopes']],
  ['SM-EQ-401', monitor],
  ['SM-CS-201-M', gloves],
  ['SM-CS-201-S', gloves],
  ['SM-IC-801-L', gloves],
  ['SM-WC-301', bandages],
  ['SM-DN-501', ['Dental Instruments', 'Dental Tools & Instruments']],
  ['SM-VT-601', ['Diagnostics & Emergency Care', 'General Examination', 'Veterinary Stethoscopes']],
  ['SM-LB-701', ['Lab Equipment', 'Laboratory Instruments']],
  ['SM-PHOTO-001', stethoscope],
  ['SM-PHOTO-002', monitor],
  ['SM-PHOTO-003', gloves],
  ['SM-PHOTO-004', bandages],
  ['SM-PHOTO-005', ['Dental Instruments', 'Dental Tools & Instruments', 'Dental Mirrors']],
  ['SM-PHOTO-006', ['Lab Equipment', 'Laboratory Accessories', 'Test Tubes']],
  ['SM-PHOTO-007', ['Dressings & Wound Care', 'Wound Protection', 'Elizabethan Collars']],
  ['SM-PHOTO-008', ['Hygiene', 'Disinfectants', 'Hand Sanitiser']],
  ['SM-PHOTO-009', ['Furniture', 'Seating', 'Wheelchairs']],
  ['SM-PHOTO-010', ['Dental Treatment', 'Preventive Dental Care']],
]);

function child(db, parent, name, slug = taxonomySlug(name)) {
  return db.get(`SELECT * FROM catalog_taxonomy_nodes WHERE parent_id=? AND (slug=? OR LOWER(name)=LOWER(?))
    ORDER BY CASE WHEN slug=? THEN 0 ELSE 1 END LIMIT 1`,
    [parent, slug, name, slug]);
}

async function alias(db, slug, id) {
  await db.run('INSERT INTO catalog_department_aliases(slug,node_id) VALUES(?,?) ON CONFLICT(slug) DO NOTHING', [slug,id]);
}

async function formerDepartment(db, slug) {
  const existing = await departmentAlias(db, slug);
  if (existing) return existing;
  const name = slug.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase());
  const category = await child(db, 'human', name) ?? await createTaxonomyNode(db, { parentId: 'human', name });
  await alias(db, slug, category.id);
  return taxonomyNode(db, category.id);
}

export async function productClassification(db, { sku, department, taxonomyId }) {
  const legacy = roots.has(department) ? null : await formerDepartment(db, department);
  const root = legacy?.department ?? department;
  if (taxonomyId && taxonomyId !== department) return { department: root, taxonomyId };
  if (!taxonomyId && fixturePaths.has(sku)) {
    let node = { id: root };
    for (const label of fixturePaths.get(sku)) {
      node = await child(db, node.id, label);
      if (!node) break;
    }
    if (node) return { department: root, taxonomyId: node.id };
  }
  return { department: root, taxonomyId: legacy?.id };
}

// Move custom branches in place. Where paths overlap, move SKU references to
// the existing node and merge its children. The last level always stays Type.
async function mergeChildren(db, sourceId, target) {
  const children = await db.all('SELECT * FROM catalog_taxonomy_nodes WHERE parent_id=? ORDER BY id', [sourceId]);
  for (const source of children) {
    const parentId = target.depth === 3 ? target.parent_id : target.id;
    const depth = Math.min(3, target.depth + 1);
    const qualified = target.depth === 3 ? (source.name.slice(0, 53) + ' (' + target.name.slice(0, 24) + ')') : source.name;
    const slug = qualified === source.name ? source.slug : taxonomySlug(qualified);
    const match = await child(db, parentId, qualified, slug);
    if (match && match.id !== source.id) {
      await mergeNode(db, source.id, match);
    } else {
      const moved = { ...source, department: target.department, parent_id: parentId, depth, name: qualified };
      await db.run(`UPDATE catalog_taxonomy_nodes SET parent_id=?,department=?,depth=?,slug=?,name=?,version=version+1 WHERE id=?`,
        [parentId, moved.department, depth, slug, qualified, source.id]);
      await mergeChildren(db, source.id, moved);
    }
  }
}

async function mergeNode(db, source, target) {
  await mergeChildren(db, source, target);
  await db.run('UPDATE catalog_taxonomy_assignments SET node_id=? WHERE node_id=?', [target.id, source]);
  await db.run('UPDATE catalog_department_aliases SET node_id=? WHERE node_id=?', [target.id, source]);
  await db.run('DELETE FROM catalog_taxonomy_nodes WHERE id=?', [source]);
}

export async function installCatalogueDefaults(db) {
  const marker = await db.run("INSERT INTO catalog_seed_versions(id) VALUES ('three-departments-v1') ON CONFLICT DO NOTHING");
  if (!marker.changes) return;
  for (const { id, name, icon } of catalogueDepartments) {
    await db.run(`INSERT INTO catalog_taxonomy_nodes(id,department,depth,slug,name,icon)
      VALUES(?,?,0,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name`, [id,id,id,name,icon]);
  }
  if (await db.get("SELECT id FROM catalog_taxonomy_nodes WHERE id='clinical-supplies' AND depth=0")) {
    await mergeNode(db, 'clinical-supplies', { id: 'human', department: 'human', depth: 0 });
  }
  for (const branch of starter.departments) {
    const department = taxonomySlug(branch.name);
    const path = [department];
    for (const { depth, name, icon } of branch.nodes) {
      const parentId = path[depth - 1];
      let node = await child(db, parentId, name);
      const formerName = department === 'human' && depth === 1 ? formerNames[name] : undefined;
      const former = formerName && await child(db, parentId, formerName);
      if (former && former.id !== node?.id) {
        if (node) await mergeNode(db, former.id, node);
        else {
          await db.run('UPDATE catalog_taxonomy_nodes SET name=?,slug=?,version=version+1 WHERE id=?',
            [name, taxonomySlug(name), former.id]);
          node = former;
        }
      }
      path[depth] = (node ?? await createTaxonomyNode(db, { parentId, name, icon })).id;
    }
  }
  for (const [slug, name] of Object.entries(formerDepartments)) {
    const target = name ? await child(db, 'human', name) : { id: 'human' };
    await alias(db, slug, target.id);
  }
  const old = await db.all('SELECT * FROM catalog_taxonomy_nodes WHERE depth=0 ORDER BY id');
  for (const source of old.filter(node => !roots.has(node.id))) {
    const target = await formerDepartment(db, source.department);
    const targetRow = await db.get('SELECT * FROM catalog_taxonomy_nodes WHERE id=?', [target.id]);
    await mergeNode(db, source.id, targetRow);
  }
  const products = await db.all(`SELECT p.sku,p.department,a.node_id AS "taxonomyId"
    FROM catalog_products p LEFT JOIN catalog_taxonomy_assignments a ON a.sku=p.sku`);
  for (const product of products) {
    const classification = await productClassification(db, product);
    if (classification.department !== product.department) {
      await db.run('UPDATE catalog_products SET department=? WHERE sku=?', [classification.department, product.sku]);
    }
    if (classification.taxonomyId !== (product.taxonomyId ?? undefined)) {
      await setProductTaxonomy(db, product.sku, classification.department, classification.taxonomyId);
    }
  }
}
