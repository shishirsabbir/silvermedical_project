import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { openDatabase } from '../../../packages/database/connection.mjs';
import deliveryProfileRoutes, {
  compatibleDeliveryServices, defaultDeliveryProfileId, initDeliveryProfiles, requireDeliveryProfile,
} from '../src/delivery-profiles.mjs';
import { initialiseSchema } from '../src/schema.mjs';

async function catalogueFixture(t) {
  const db = await openDatabase({ sqlitePath: ':memory:', databaseUrl: '' });
  t.after(() => db.close());
  await db.run('CREATE TABLE catalog_seed_versions (id TEXT PRIMARY KEY)');
  await db.run('CREATE TABLE catalog_products (sku TEXT PRIMARY KEY)');
  await db.run('CREATE TABLE catalog_product_data (sku TEXT PRIMARY KEY REFERENCES catalog_products(sku), manifest TEXT NOT NULL)');
  return db;
}

test('legacy product profile IDs survive migration and keep their original delivery options', async (t) => {
  const db = await catalogueFixture(t);
  await db.run("INSERT INTO catalog_products (sku) VALUES ('PLAIN-1'),('PACK-1'),('PACK-2'),('PACK-3'),('PACK-4')");
  const manifest = (id) => JSON.stringify({ skus: [{ inventoryPolicy: { deliveryProfileId: id } }] });
  await db.run('INSERT INTO catalog_product_data(sku,manifest) VALUES (?,?),(?,?),(?,?),(?,?)', [
    'PACK-1', manifest('oversized.legacy'), 'PACK-2', manifest('oversized.legacy'),
    'PACK-3', manifest('oversized-legacy'), 'PACK-4', manifest('standard-parcel'),
  ]);
  await initDeliveryProfiles(db);
  assert.deepEqual((await db.all('SELECT sku,delivery_profile_id FROM catalog_products ORDER BY sku')).map(
    (row) => [row.sku, row.delivery_profile_id]),
  [['PACK-1', 'oversized.legacy'], ['PACK-2', 'oversized.legacy'], ['PACK-3', 'oversized-legacy'],
    ['PACK-4', 'standard-parcel'], ['PLAIN-1', defaultDeliveryProfileId]]);
  const names = await db.all('SELECT name FROM delivery_profiles');
  assert.equal(new Set(names.map(({ name }) => name.toLowerCase())).size, 4);
  assert.deepEqual(await compatibleDeliveryServices(db, ['standard', 'oversized.legacy']), ['standard', 'express']);
  await db.run("UPDATE delivery_profiles SET services=? WHERE id='oversized.legacy'", ['["standard"]']);
  await initDeliveryProfiles(db);
  assert.deepEqual((await requireDeliveryProfile(db, 'oversized.legacy')).services, ['standard']);
  await assert.rejects(requireDeliveryProfile(db, 'missing-profile'), { statusCode: 400 });
});

test('startup adds name keys to a previously installed delivery profile registry', async (t) => {
  const db = await catalogueFixture(t);
  await db.run(`CREATE TABLE delivery_profiles (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    services TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
  )`);
  await db.run("ALTER TABLE catalog_products ADD COLUMN delivery_profile_id TEXT NOT NULL DEFAULT 'standard'");
  await db.run("INSERT INTO catalog_seed_versions(id) VALUES ('delivery-profiles-v1')");
  await db.run('INSERT INTO delivery_profiles(id,name,description,services,version) VALUES (?,?,?,?,?),(?,?,?,?,?),(?,?,?,?,?),(?,?,?,?,?)', [
    'standard', 'Standard parcel', 'Edited default profile', '["standard"]', 4,
    'wide', 'Oversized', 'Current carrier', '["express"]', 3,
    'wide-alt', 'OVERSIZED', 'Second carrier', '["standard"]', 2,
    'wide-reserved', 'Oversized (2)', '', '["standard"]', 1,
  ]);
  await db.run('INSERT INTO catalog_products(sku,delivery_profile_id) VALUES (?,?)',['PACK-1','wide']);

  await initDeliveryProfiles(db);
  await initDeliveryProfiles(db);
  assert.equal((await db.get("SELECT delivery_profile_id FROM catalog_products WHERE sku='PACK-1'")).delivery_profile_id,'wide');
  assert.deepEqual(await requireDeliveryProfile(db,'standard'),{
    id:'standard',name:'Standard parcel',description:'Edited default profile',services:['standard'],version:4,
  });
  assert.deepEqual(await requireDeliveryProfile(db,'wide'),{
    id:'wide',name:'Oversized',description:'Current carrier',services:['express'],version:3,
  });
  assert.equal((await requireDeliveryProfile(db,'wide-alt')).name,'OVERSIZED (3)');
  assert.equal((await requireDeliveryProfile(db,'wide-reserved')).name,'Oversized (2)');
  const duplicate = await db.run(`INSERT INTO delivery_profiles(id,name,name_key,services) VALUES (?,?,?,?)
    ON CONFLICT(name_key) DO NOTHING`,['duplicate','oversized','oversized','["express"]']);
  assert.equal(duplicate.changes,0);
});

test('staff can list profiles and administrators can create or revise their delivery services', async (t) => {
  const db = await catalogueFixture(t);
  await initialiseSchema(db);
  await initDeliveryProfiles(db);
  const app = Fastify();
  t.after(() => app.close());
  app.decorate('db', db);
  app.decorate('requireStaff', (...roles) => async (req, reply) => {
    const role = req.headers['x-fixture-role'];
    if (!role) return reply.code(401).send();
    if (role !== 'admin' && !roles.includes(role)) return reply.code(403).send();
    req.staff = { id: 'fixture-' + role };
  });
  await app.register(deliveryProfileRoutes, { prefix: '/api/v1' });
  const path = '/api/v1/admin/delivery-profiles';
  const call = (method, suffix, role, payload) => app.inject({
    method, url: path + suffix, headers: role ? { 'x-fixture-role': role } : {}, payload,
  });
  assert.equal((await call('GET', '')).statusCode, 401);
  assert.equal((await call('GET', '', 'finance')).statusCode, 403);
  assert.deepEqual((await call('GET', '', 'catalogue')).json().items, [{
    id: 'standard', name: 'Standard parcel', description: '', services: ['standard', 'express'], version: 1,
  }]);
  const input = { name: 'Oversized parcel', services: ['standard'] };
  assert.equal((await call('POST', '', 'catalogue', input)).statusCode, 403);
  assert.equal((await call('POST', '', 'admin', { ...input, services: ['unavailable'] })).statusCode, 400);
  const created = await call('POST', '', 'admin', input);
  assert.equal(created.statusCode, 201, created.payload);
  const { profile } = created.json();
  assert.equal(profile.name, input.name);
  assert.deepEqual(await compatibleDeliveryServices(db, [profile.id, 'standard', profile.id]), ['standard']);
  const simultaneous = await Promise.all([
    call('POST', '', 'admin', { ...input, name: 'Cold-chain delivery' }),
    call('POST', '', 'admin', { ...input, name: 'COLD-CHAIN DELIVERY' }),
  ]);
  assert.deepEqual(simultaneous.map(({ statusCode }) => statusCode).sort(), [201, 409]);

  const updated = await call('PUT', '/' + profile.id, 'admin', {
    name: 'Oversized express delivery', description: 'Reviewed shipping route', services: ['express'], version: profile.version,
  });
  assert.equal(updated.statusCode, 200, updated.payload);
  assert.equal(updated.json().profile.id, profile.id);
  assert.equal(updated.json().profile.version, 2);
  assert.equal((await call('PUT', '/' + profile.id, 'admin', { ...input, version: 1 })).statusCode, 409);
  assert.equal((await call('PUT', '/' + profile.id, 'admin', {
    ...input, name: 'standard PARCEL', version: 2,
  })).statusCode, 409);
  const standardOnly = await call('PUT', '/standard', 'admin', { ...input, version: 1 });
  assert.equal(standardOnly.statusCode, 200, standardOnly.payload);
  assert.deepEqual(await compatibleDeliveryServices(db, [profile.id, 'standard']), []);
  await assert.rejects(compatibleDeliveryServices(db, [profile.id, 'missing-profile']), { statusCode: 400 });
  assert.deepEqual((await db.all('SELECT action FROM audit_events WHERE target=? ORDER BY action', [profile.id]))
    .map((row) => row.action), ['delivery.profile_created', 'delivery.profile_updated']);
});
