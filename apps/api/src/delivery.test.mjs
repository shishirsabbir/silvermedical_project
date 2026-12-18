import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { initialiseSchema } from './schema.mjs';
import routes, { initDelivery, deliveryCharge } from './delivery.mjs';

async function fixture(t, seed = false) {
  const db = await openDatabase({ sqlitePath: ':memory:' });
  await initialiseSchema(db);
  await initDelivery(db, { seed });
  const app = Fastify();
  app.decorate('db', db);
  app.decorate('requireStaff', (role) => async (req, reply) => {
    if (req.headers['x-test-role'] !== role) return reply.code(403).send();
    req.staff = { id: 'fixture-reviewer' };
  });
  await app.register(routes, { prefix: '/api/v1' });
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const api = (method, path, payload, role = 'admin') =>
    app.inject({ method, url: '/api/v1' + path, payload, headers: { 'x-test-role': role } });
  return { api, db };
}
const base = '/admin/settings/delivery';
const reviewed = {
  version: 0,
  enabled: true,
  feePence: 450,
  freeThresholdPence: null,
  vatBps: 500,
  reason: 'Reviewed test tariff',
};

test('development rates preserve standard threshold, express charge and inclusive VAT', async (t) => {
  const { db, api } = await fixture(t, true);
  for (const territory of ['GB', 'NI']) {
    assert.deepEqual(await deliveryCharge(db, territory, 'standard', 4999), {
      shippingPence: 395,
      shippingTaxPence: 66,
    });
    assert.deepEqual(await deliveryCharge(db, territory, 'standard', 5000), {
      shippingPence: 0,
      shippingTaxPence: 0,
    });
    assert.deepEqual(await deliveryCharge(db, territory, 'express', 99999), {
      shippingPence: 695,
      shippingTaxPence: 116,
    });
  }
  await initDelivery(db, { seed: true });
  const rates = (await api('GET', base)).json().rates;
  assert.equal(rates.length, 4);
  assert.ok(rates.every((r) => r.version === 1 && r.source === 'illustrative'));
});

test('unseeded destinations require separate explicit reviews and refuse invalid money', async (t) => {
  const { db, api } = await fixture(t);
  assert.deepEqual((await api('GET', '/delivery/options?territory=GB')).json().options, []);
  await assert.rejects(deliveryCharge(db, 'GB', 'standard', 1000), { statusCode: 422 });
  assert.equal((await api('PUT', base + '/GB/standard', { ...reviewed, feePence: -1 })).statusCode, 400);
  assert.equal((await api('PUT', base + '/GB/standard', { ...reviewed, vatBps: 1.5 })).statusCode, 400);
  assert.equal(
    (await api('PUT', base + '/GB/standard', { ...reviewed, freeThresholdPence: '500' })).statusCode,
    400,
  );
  assert.equal((await api('PUT', base + '/GB/standard', reviewed, 'warehouse')).statusCode, 403);
  assert.equal((await api('PUT', base + '/GB/standard', reviewed)).statusCode, 200);
  assert.deepEqual(await deliveryCharge(db, 'GB', 'standard', 99999), {
    shippingPence: 450,
    shippingTaxPence: 21,
  });
  await assert.rejects(deliveryCharge(db, 'NI', 'standard', 99999), { statusCode: 422 });
  await assert.rejects(deliveryCharge(db, 'GB', 'express', 99999), { statusCode: 422 });
  assert.deepEqual((await api('GET', '/delivery/options?territory=GB')).json().options, [
    { service: 'standard', feePence: 450, freeThresholdPence: null, vatBps: 500 },
  ]);
  assert.equal((await api('GET', '/delivery/options?territory=DE')).statusCode, 422);
  assert.equal(
    (await api('PUT', base + '/GB/standard', { ...reviewed, version: 1, freeThresholdPence: 0 })).statusCode,
    200,
  );
  assert.deepEqual(await deliveryCharge(db, 'GB', 'standard', 1), { shippingPence: 0, shippingTaxPence: 0 });
  assert.equal(
    (await api('PUT', base + '/GB/standard', { ...reviewed, version: 2, enabled: false })).statusCode,
    200,
  );
  await assert.rejects(deliveryCharge(db, 'GB', 'standard', 10), { statusCode: 422 });
  assert.deepEqual((await api('GET', '/delivery/options?territory=GB')).json().options, []);
});

test('competing reviews produce one audited revision, and reviewed rates survive an unseeded restore', async (t) => {
  const { db, api } = await fixture(t, true);
  const write = () => api('PUT', base + '/NI/express', { ...reviewed, version: 1 });
  const race = await Promise.all([write(), write()]);
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 409]);
  const { history } = (await api('GET', base)).json();
  assert.equal(history.length, 1);
  assert.equal(history[0].previous.feePence, 695);
  assert.equal(history[0].current.feePence, 450);
  assert.equal(history[0].actor, 'fixture-reviewer');
  assert.equal(history[0].reason, reviewed.reason);
  assert.equal(
    (await db.get("SELECT COUNT(*) AS n FROM audit_events WHERE action='delivery.policy_reviewed'")).n,
    1,
  );
  await initDelivery(db, { seed: false });
  await assert.rejects(deliveryCharge(db, 'GB', 'standard', 400), { statusCode: 422 });
  assert.deepEqual(await deliveryCharge(db, 'NI', 'express', 400), {
    shippingPence: 450,
    shippingTaxPence: 21,
  });
  assert.equal((await api('GET', base)).json().rates.filter((r) => r.source === 'unset').length, 3);
});
