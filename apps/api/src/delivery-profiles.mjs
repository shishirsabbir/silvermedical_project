import { audit, fail, field, id } from './util.mjs';

export const defaultDeliveryProfileId = 'standard';
const defaultProfileName = 'Standard parcel';
const maxProfileNameLength = 120;
const serviceCodes = ['standard', 'express'];
const profileIdPattern = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const maximumVersion = 2147483646;

function validId(value) {
  return typeof value === 'string' && value.length <= 96 && profileIdPattern.test(value);
}

function project(row) {
  return { id: row.id, name: row.name, description: row.description, services: JSON.parse(row.services), version: row.version };
}

const nameKey = (name) => name.normalize('NFKC').toLowerCase();

function availableProfileName(label, reserved) {
  let name = label;
  for (let number = 2; reserved.has(nameKey(name)); number++) {
    const suffix = ' (' + number + ')';
    name = label.slice(0,maxProfileNameLength - suffix.length).trimEnd() + suffix;
  }
  return name;
}

async function upgradeProfileNameKeys(tx, dialect) {
  const columns = dialect === 'postgres'
    ? await tx.all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='delivery_profiles'")
    : await tx.all('PRAGMA table_info(delivery_profiles)');
  if (columns.some(column=>column.name==='name_key')) return;

  await tx.run("ALTER TABLE delivery_profiles ADD COLUMN name_key TEXT NOT NULL DEFAULT ''");
  const profiles = await tx.all("SELECT id,name FROM delivery_profiles ORDER BY CASE WHEN id='standard' THEN 0 ELSE 1 END,id");
  const reserved = new Set(profiles.map(profile=>nameKey(profile.name)));
  const assigned = new Set();
  for (const profile of profiles) {
    const name = assigned.has(nameKey(profile.name)) ? availableProfileName(profile.name,reserved) : profile.name;
    const key = nameKey(name);
    reserved.add(key);
    assigned.add(key);
    await tx.run('UPDATE delivery_profiles SET name=?,name_key=? WHERE id=?',[name,key,profile.id]);
  }
  await tx.run('CREATE UNIQUE INDEX delivery_profiles_name_key ON delivery_profiles(name_key)');
}

function legacyProfileId(manifest) {
  try {
    return JSON.parse(manifest)?.skus?.[0]?.inventoryPolicy?.deliveryProfileId;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
}

export async function initDeliveryProfiles(db) {
  await db.transaction(async (tx) => {
    await tx.run(`CREATE TABLE IF NOT EXISTS delivery_profiles (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '',
      services TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
    )`);
    const nameMigration = await tx.run("INSERT INTO catalog_seed_versions(id) VALUES ('delivery-profile-name-keys-v2') ON CONFLICT DO NOTHING");
    if (nameMigration.changes) await upgradeProfileNameKeys(tx,db.dialect);

    const originalServices = JSON.stringify(serviceCodes);
    if (!await tx.get('SELECT id FROM delivery_profiles WHERE id=?',[defaultDeliveryProfileId])) {
      const keys = await tx.all('SELECT name_key FROM delivery_profiles');
      const name = availableProfileName(defaultProfileName,new Set(keys.map(row=>row.name_key)));
      await tx.run('INSERT INTO delivery_profiles(id,name,name_key,services) VALUES (?,?,?,?)',[
        defaultDeliveryProfileId, name, nameKey(name), originalServices,
      ]);
    }
    const migration = await tx.run("INSERT INTO catalog_seed_versions(id) VALUES ('delivery-profiles-v1') ON CONFLICT(id) DO NOTHING");
    if (!migration.changes) return;
    await tx.run("ALTER TABLE catalog_products ADD COLUMN delivery_profile_id TEXT NOT NULL DEFAULT 'standard'");

    const registered = new Set([defaultDeliveryProfileId]);
    let afterSku = '';
    while (true) {
      const rows = await tx.all('SELECT sku,manifest FROM catalog_product_data WHERE sku>? ORDER BY sku LIMIT 50', [afterSku]);
      if (!rows.length) break;
      for (const { sku, manifest } of rows) {
        const profileId = legacyProfileId(manifest);
        if (!validId(profileId) || profileId === defaultDeliveryProfileId) continue;
        if (!registered.has(profileId)) {
          const label = profileId[0].toUpperCase() + profileId.slice(1).replace(/[-_.]/g, ' ');
          const used = await tx.get('SELECT id FROM delivery_profiles WHERE name_key=?', [nameKey(label)]);
          const name = used ? 'Imported · ' + profileId : label;
          await tx.run(`INSERT INTO delivery_profiles(id,name,name_key,description,services) VALUES (?,?,?,?,?)
            ON CONFLICT(id) DO NOTHING`, [profileId, name, nameKey(name), 'Migrated from an existing product delivery profile.', originalServices]);
          registered.add(profileId);
        }
        await tx.run('UPDATE catalog_products SET delivery_profile_id=? WHERE sku=?', [profileId, sku]);
      }
      afterSku = rows.at(-1).sku;
    }
  });
}

export async function requireDeliveryProfile(db, profileId) {
  const row = validId(profileId) && await db.get('SELECT * FROM delivery_profiles WHERE id=?', [profileId]);
  if (!row) fail(400, 'Choose an existing delivery profile.');
  return project(row);
}

export async function compatibleDeliveryServices(db, ids) {
  const profileIds = [...new Set(ids)];
  if (!profileIds.length) return [...serviceCodes];
  if (profileIds.some((profileId) => !validId(profileId))) fail(400, 'Choose an existing delivery profile.');
  const rows = await db.all('SELECT services FROM delivery_profiles WHERE id IN (' + profileIds.map(() => '?').join(',') + ')', profileIds);
  if (rows.length !== profileIds.length) fail(400, 'Choose an existing delivery profile.');
  const allowed = rows.map((row) => JSON.parse(row.services));
  return serviceCodes.filter((service) => allowed.every((services) => services.includes(service)));
}

function validatedFields(body) {
  const name = field(body.name, 'delivery profile name', maxProfileNameLength);
  const rawDescription = body.description ?? '';
  const description = typeof rawDescription === 'string' && !rawDescription.trim()
    ? '' : field(rawDescription, 'delivery profile description', 500);
  const selected = body.services;
  if (!Array.isArray(selected) || !selected.length ||
      selected.length > serviceCodes.length || selected.some((service) => !serviceCodes.includes(service))) {
    fail(400, 'Select at least one supported delivery service.');
  }
  return { name, description, services: serviceCodes.filter((service) => selected.includes(service)) };
}

export async function deliveryProfileRoutes(app) {
  const { db } = app;
  const catalogue = { preHandler: app.requireStaff('catalogue') };
  const admin = { preHandler: app.requireStaff('admin') };

  app.get('/admin/delivery-profiles', catalogue, async () => ({
    items: (await db.all("SELECT * FROM delivery_profiles ORDER BY CASE WHEN id='standard' THEN 0 ELSE 1 END,LOWER(name),id")).map(project),
  }));

  app.post('/admin/delivery-profiles', admin, async (req, reply) => {
    const input = validatedFields(req.body ?? {});
    const profile = { id: 'profile-' + id(), ...input, version: 1 };
    await db.transaction(async (tx) => {
      const created = await tx.run(`INSERT INTO delivery_profiles(id,name,name_key,description,services) VALUES (?,?,?,?,?)
        ON CONFLICT(name_key) DO NOTHING`, [
        profile.id, profile.name, nameKey(profile.name), profile.description, JSON.stringify(profile.services),
      ]);
      if (!created.changes) fail(409, 'A delivery profile already uses this name.');
      await audit(tx, req.staff.id, 'delivery.profile_created', profile.id);
    });
    return reply.code(201).send({ profile });
  });

  app.put('/admin/delivery-profiles/:id', admin, async (req) => {
    const body = req.body ?? {};
    const input = validatedFields(body);
    const version = body.version;
    if (!Number.isSafeInteger(version) || version < 1 || version > maximumVersion) fail(400, 'Choose a valid profile version.');
    try {
      return await db.transaction(async (tx) => {
        const profileId = req.params.id;
        const result = await tx.run(`UPDATE delivery_profiles SET name=?,name_key=?,description=?,services=?,version=version+1
          WHERE id=? AND version=?`, [input.name, nameKey(input.name), input.description, JSON.stringify(input.services), profileId, version]);
        if (!result.changes) {
          if (!await tx.get('SELECT id FROM delivery_profiles WHERE id=?', [profileId])) fail(404, 'Delivery profile unavailable.');
          fail(409, 'This delivery profile changed. Reload it before saving again.');
        }
        await audit(tx, req.staff.id, 'delivery.profile_updated', profileId);
        return { profile: { id: profileId, ...input, version: version + 1 } };
      });
    } catch (error) {
      // The unique key is the final authority when two sessions rename at the same time.
      if (error.code === '23505' || error.errcode === 2067) fail(409, 'A delivery profile already uses this name.');
      throw error;
    }
  });
}

export default deliveryProfileRoutes;
