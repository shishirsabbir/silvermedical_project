import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createTaxonomyNode, taxonomyNodes, taxonomySlug } from '../apps/api/src/catalogue/taxonomy.mjs';
import { openDatabase } from '../packages/database/connection.mjs';
import { taxonomyIcons } from '../packages/contracts/taxonomy.mjs';

const { values } = parseArgs({
  options: { apply: { type: 'boolean' }, database: { type: 'string' } },
});
if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL) {
  throw new Error('Run this importer against a development SQLite database.');
}

const data = JSON.parse(await readFile(new URL('../assets/catalogue/praxisdienst-taxonomy.json', import.meta.url), 'utf8'));
const sqlitePath = resolve(values.database ?? process.env.SILVER_SQLITE_PATH
  ?? fileURLToPath(new URL('../.local/commerce/store.sqlite', import.meta.url)));
if (!(await stat(sqlitePath)).isFile()) throw new Error('Choose an existing catalogue database.');

const key = (parentId, label) => JSON.stringify([parentId, label]);
const nameKey = (name) => name.toLocaleLowerCase('en-GB');
const counts = () => [0, 0, 0, 0];

async function importTaxonomy(tx) {
  const bySlug = new Map();
  const byName = new Map();
  function remember(node) {
    bySlug.set(key(node.parentId, node.slug), node);
    byName.set(key(node.parentId, nameKey(node.name)), node);
  }
  for (const node of await taxonomyNodes(tx)) remember(node);

  const created = counts();
  const reused = counts();
  const branches = [];
  const imported = new Set();
  for (const department of data.departments) {
    const parents = [];
    const branchCounts = counts();
    for (const row of [{ ...department, depth: 0 }, ...department.nodes]) {
      const { depth, name, icon } = row;
      if (!Number.isInteger(depth) || depth < 0 || depth > 3 || depth > parents.length
        || typeof name !== 'string' || name !== name.trim() || name.length > 80 || !Object.hasOwn(taxonomyIcons, icon)) {
        throw new Error('Invalid classification in ' + department.name + ': ' + name);
      }
      const slug = taxonomySlug(name);
      if (!slug) throw new Error('A classification needs a stable slug: ' + name);
      const parentId = parents[depth - 1]?.id ?? null;
      const slugKey = key(parentId, slug);
      const sameSlug = bySlug.get(slugKey);
      const sameName = byName.get(key(parentId, nameKey(name)));
      if (sameSlug && sameName && sameSlug.id !== sameName.id) {
        throw new Error('Conflicting existing classifications at ' + [...parents.slice(0, depth).map(parent => parent.name), name].join(' / '));
      }
      let node = sameSlug ?? sameName;
      if (node) {
        reused[depth]++;
      } else {
        node = values.apply
          ? await createTaxonomyNode(tx, { parentId, name, icon })
          : { id: 'preview:' + imported.size, parentId, slug, name, depth };
        remember(node);
        created[depth]++;
      }
      if (node.depth !== depth || imported.has(node.id)) throw new Error('Unexpected classification match at ' + name);
      imported.add(node.id);
      parents.length = depth;
      parents.push(node);
      branchCounts[depth]++;
    }
    branches.push({ department: department.name, counts: branchCounts });
  }
  return { mode: values.apply ? 'applied' : 'dry run', sqlitePath,
    levels: ['Departments', 'Categories', 'Subcategories', 'Types'], created, reused, branches };
}

const db = await openDatabase({ sqlitePath });
try {
  const result = await db.transaction(importTaxonomy);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await db.close();
}
