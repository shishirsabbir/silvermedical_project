import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { buildApp } from '../src/app.mjs';
import { setupLocalStaff } from '../src/bootstrap.mjs';
import { bootstrapStaff } from '../src/identity.mjs';
import { expireReservations } from '../src/orders.mjs';
import { initialiseSchema } from '../src/schema.mjs';

const sku = 'SM-DG-101';
const buyer = {
  name: 'Test Buyer',
  email: 'buyer@example.test',
  address: '1 Example Close',
  postcode: 'SW1A 1AA',
  territory: 'GB',
  delivery: 'standard',
  provider: 'local',
};
const line = (quantity) => [{ sku, quantity }];
const password = 'testing-commerce-only';
async function fixture(t, gateway) {
  let databaseUrl = '';
  if (process.env.SILVER_TEST_DATABASE_URL) {
    const source = new URL(process.env.SILVER_TEST_DATABASE_URL);
    const client = new pg.Client({ connectionString: source.href });
    await client.connect();
    const schema = 'qa_' + randomUUID().replaceAll('-', '');
    await client.query('CREATE SCHEMA ' + schema);
    t.after(async () => {
      await client.query('DROP SCHEMA ' + schema + ' CASCADE');
      await client.end();
    });
    source.searchParams.set('options', '-c search_path=' + schema);
    databaseUrl = source.href;
  }
  const app = await buildApp({
    sqlitePath: ':memory:',
    development: true,
    seed: true,
    enableLocalPayment: true,
    databaseUrl,
    gateway,
  });
  t.after(() => app.close());
  async function call(method, path, payload, headers = {}, expected = 200) {
    const response = await app.inject({ method, url: '/api/v1' + path, payload, headers });
    assert.equal(response.statusCode, expected, method + ' ' + path + ' ' + response.payload);
    const result = response.headers['content-type']?.includes('application/json')
      ? response.json()
      : { text: response.payload };
    if (response.cookies[0]) result.cookie = response.cookies[0].name + '=' + response.cookies[0].value;
    return result;
  }
  async function staff() {
    const email = 'manager@example.test';
    await bootstrapStaff(app.db, { name: 'Example Manager', email, password });
    const { cookie } = await call('POST', '/staff/login', { email, password });
    return { cookie };
  }
  async function prepare(data, headers) {
    const { quote } = await call('POST', '/checkout/quote', data, headers);
    return {
      ...data,
      expectedTotalPence: quote.totalPence,
      quoteToken: quote.token,
      idempotencyKey: randomUUID(),
    };
  }
  return { app, call, staff, prepare };
}

test('staff invitations accept a password once and staff sign-in respects activation and roles', async t => {
  const { app, call, staff } = await fixture(t);
  const manager = await staff();
  const email = 'invited@example.test';
  const details = { email, name: 'Example Editor', role: 'catalogue' };
  const invite = () => call('POST', '/admin/staff/invite', details, manager);
  const old = await invite();
  const replacement = await invite();
  await call('POST', '/staff/enrol', { token: old.devToken, password }, {}, 400);
  await app.db.run("UPDATE identity_tokens SET expires_at=? WHERE purpose='invite'", ['2000-01-01']);
  await call('POST', '/staff/enrol', { token: replacement.devToken, password }, {}, 400);
  const { devToken: token } = await invite();
  await call('POST', '/staff/enrol', { token, password: 'short' }, {}, 400);
  const enrolled = await call('POST', '/staff/enrol', { token, password });
  assert.equal(enrolled.user.role, 'catalogue');
  assert.equal(enrolled.user.verified, true);
  await call('GET', '/admin/staff', undefined, { cookie: enrolled.cookie }, 403);
  await call('POST', '/staff/enrol', { token, password }, {}, 400);
  await call('POST', '/staff/login', { email, password: 'incorrect-password' }, {}, 401);
  const login = await call('POST', '/staff/login', { email, password });
  await call('POST', '/admin/staff/' + enrolled.user.id + '/deactivate', {}, manager);
  await call('POST', '/staff/login', { email, password }, {}, 401);
  assert.equal((await call('GET', '/staff/session', undefined, { cookie: login.cookie })).user, null);
});

test('existing staff keep their password when upgrading the database and local credential file', async t => {
  const { app, call, staff } = await fixture(t);
  const manager = await staff();
  await app.db.run('ALTER TABLE app_users ADD COLUMN mfa_secret TEXT');
  await app.db.run('ALTER TABLE app_users ADD COLUMN last_otp BIGINT NOT NULL DEFAULT -1');
  await app.db.run("UPDATE app_users SET mfa_secret='obsolete-test-key',last_otp=42");
  await app.db.run('DELETE FROM schema_versions WHERE version=4');
  await initialiseSchema(app.db);
  const row = await app.db.get("SELECT * FROM app_users WHERE realm='staff'");
  assert.ok(!Object.hasOwn(row, 'mfa_secret') && !Object.hasOwn(row, 'last_otp'));
  assert.equal((await call('GET', '/staff/session', undefined, manager)).user.id, row.id);
  const dir = await mkdtemp(join(tmpdir(), 'sm-staff-'));
  const file = join(dir, 'staff.json');
  const credentials = { email: row.email, name: row.name, password };
  await writeFile(file, JSON.stringify({ ...credentials, key: 'obsolete-test-key' }), { mode: 0o600 });
  t.after(async () => { await unlink(file); await rmdir(dir); });
  await setupLocalStaff(app.db, { development: true, staffFile: file });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), credentials);
  assert.equal((await call('POST', '/staff/login', credentials)).user.id, row.id);
});

test('customer and staff identity, single-use recovery, role isolation and professional entitlement changes', async (t) => {
  const { app, call, staff } = await fixture(t);
  const manager = await staff();
  const person = { email: buyer.email, name: buyer.name, password };
  const account = await call('POST', '/account/register', person);
  const member = { cookie: account.cookie };
  await call('GET', '/admin/staff', undefined, member, 401);
  await call(
    'POST',
    '/account/professional',
    { organisation: 'Sample Clinic', registration: 'example' },
    member,
    403,
  );
  await call('POST', '/account/verify', { token: account.devToken }, member);
  await call('POST', '/account/verify', { token: account.devToken }, member, 400);
  await call('PUT', '/account/addresses', { addresses: [{ ...buyer }] }, member);
  const professionalSku = 'SM-DN-501';
  await app.db.run('UPDATE catalog_products SET required_entitlement=? WHERE sku=?', [
    'instruments',
    professionalSku,
  ]);
  const basket = { ...buyer, lines: [{ sku: professionalSku, quantity: 1 }] };
  await call('POST', '/checkout/quote', basket, member, 409);
  await call(
    'POST',
    '/account/professional',
    { organisation: 'Sample Clinic', registration: 'example' },
    member,
  );
  const review = '/admin/professionals/' + account.user.id;
  await call('POST', review, { status: 'approved', entitlements: ['other'] }, manager);
  await call('POST', '/checkout/quote', basket, member, 409);
  await call('POST', review, { status: 'approved', entitlements: ['instruments'] }, manager);
  await call('POST', '/checkout/quote', basket, member);
  await call('POST', review, { status: 'revoked' }, manager);
  await call('POST', '/checkout/quote', basket, member, 409);
  await call('POST', '/account/forgot', { email: person.email }, { origin: 'https://example.invalid' }, 403);
  const requested = await call('POST', '/account/forgot', { email: person.email });
  assert.deepEqual(requested, { ok: true });
  const message = await app.db.get(
    "SELECT message FROM service_messages WHERE email=? AND subject LIKE 'Reset%' ",
    [person.email],
  );
  const token = message.message.split(': ').at(-1);
  await call('POST', '/account/reset', { token, password: password + '2' });
  assert.equal((await call('GET', '/account/session', undefined, member)).user, null);
  await call('POST', '/account/login', person, {}, 401);
  await call('POST', '/account/login', { ...person, password: password + '2' });
  await call('POST', '/account/reset', { token, password }, {}, 400);
});

test('authoritative checkout, concurrent allocation, duplicates, cancellation and expiry', async (t) => {
  const { app, call, prepare } = await fixture(t);
  await call('POST', '/checkout/quote', { ...buyer, postcode: 'BT1 5GS', lines: line(1) }, {}, 422);
  await call('POST', '/checkout/quote', { ...buyer, lines: line(-2) }, {}, 400);
  const order = await prepare({ ...buyer, lines: line(18) });
  await call('POST', '/orders', { ...order, quoteToken: '1000000000000.' + '0'.repeat(64) }, {}, 409);
  await call('POST', '/orders', { ...order, postcode: 'SW1A 2AA' }, {}, 409);
  await call('POST', '/orders', { ...order, expectedTotalPence: 10 }, {}, 409);
  const attempts = await Promise.all(
    [order, { ...order, idempotencyKey: randomUUID() }].map((payload) =>
      app.inject({ method: 'POST', url: '/api/v1/orders', payload }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 409]);
  const i = attempts.findIndex((r) => r.statusCode === 200);
  const reservation = attempts[i].json(),
    path = '/orders/' + reservation.order.id;
  const guest = { 'x-order-token': reservation.accessToken };
  await call('GET', path, undefined, {}, 404);
  await call('POST', path + '/payment', { outcome: 'declined' }, guest, 402);
  await call('POST', path + '/payment', { outcome: 'cancelled' }, guest);
  assert.equal((await call('GET', '/catalog/products/' + sku)).stock, 18);
  const second = await call('POST', '/orders', { ...order, idempotencyKey: randomUUID() });
  await app.db.run('UPDATE orders SET expires_at=? WHERE id=?', ['2000-01-01', second.order.id]);
  await expireReservations(app.db);
  assert.equal((await call('GET', '/catalog/products/' + sku)).stock, 18);
  await call(
    'POST',
    '/orders/' + second.order.id + '/payment',
    { outcome: 'approved' },
    { 'x-order-token': second.accessToken },
    409,
  );
});

test('guest purchase, two shipments, quarantined return, bounded refunds and settlement comparison', async (t) => {
  const { app, call, staff, prepare } = await fixture(t);
  const manager = await staff(),
    form = await prepare({ ...buyer, lines: line(2) });
  const created = await call('POST', '/orders', form),
    order = created.order;
  assert.equal((await call('POST', '/orders', form)).order.id, order.id);
  await call('POST', '/orders', { ...form, name: 'Other' }, {}, 409);
  const path = '/orders/' + order.id,
    admin = '/admin' + path,
    guest = { 'x-order-token': created.accessToken };
  await call('POST', path + '/payment', { outcome: 'approved' }, guest);
  await call('POST', path + '/payment', { outcome: 'approved' }, guest);
  const shipment = { carrier: 'Example Carrier', tracking: 'TEST-1', lines: line(1) };
  await call('POST', admin + '/dispatch', shipment, manager);
  assert.equal((await call('POST', admin + '/dispatch', shipment, manager)).order.shipments.length, 1);
  const dispatched = await call(
    'POST',
    admin + '/dispatch',
    { carrier: shipment.carrier, tracking: 'TEST-2' },
    manager,
  );
  assert.equal(dispatched.order.status, 'dispatched');
  assert.equal(dispatched.order.shipments.length, 2);
  await call(
    'POST',
    '/orders/track',
    { reference: order.reference, email: 'other@example.test', postcode: buyer.postcode },
    {},
    404,
  );
  assert.equal(
    (
      await call('POST', '/orders/track', {
        reference: order.reference,
        email: buyer.email,
        postcode: buyer.postcode,
      })
    ).order.id,
    order.id,
  );
  await call('POST', path + '/return', { reason: 'Example return' }, guest);
  const returned = { sku, quantity: 2, idempotencyKey: randomUUID() };
  await call('POST', admin + '/receive-return', returned, manager);
  await call('POST', admin + '/receive-return', returned, manager);
  await call('POST', admin + '/receive-return', { ...returned, idempotencyKey: randomUUID() }, manager, 409);
  const refund = { amountPence: 1000, reason: 'Example partial refund', idempotencyKey: randomUUID() };
  await call('POST', admin + '/refund', refund, manager);
  await call('POST', admin + '/refund', refund, manager);
  await call(
    'POST',
    admin + '/refund',
    { ...refund, amountPence: order.totalPence, idempotencyKey: randomUUID() },
    manager,
    409,
  );
  const full = await call(
    'POST',
    admin + '/refund',
    { ...refund, amountPence: order.totalPence - 1000, idempotencyKey: randomUUID() },
    manager,
  );
  assert.equal(full.order.status, 'refunded');
  const docs = await call('GET', path + '/documents', undefined, guest);
  assert.deepEqual(docs.documents.map((d) => d.type).sort(), ['credit-note', 'credit-note', 'receipt']);
  await call('GET', path + '/documents', undefined, {}, 404);
  const { entries } = await call('GET', '/admin/finance', undefined, manager);
  assert.equal(entries.length, 3);
  const rows = entries.map((e) => ({ externalRef: e.external_ref, kind: e.kind, amountPence: e.amount }));
  const comparison = await call(
    'POST',
    '/admin/finance/reconcile',
    { rows: [...rows, { externalRef: 'unknown', kind: 'capture', amountPence: 20 }] },
    manager,
  );
  assert.equal(comparison.matched, 3);
  assert.equal(comparison.exceptions.length, 1);
  const today = order.createdAt.slice(0, 10);
  const complete = await call(
    'POST',
    '/admin/finance/reconcile',
    {
      rows: rows.slice(1),
      scope: { provider: 'local', from: today, to: today },
    },
    manager,
  );
  assert.equal(complete.matched, 2);
  assert.deepEqual(complete.exceptions, [
    { externalRef: rows[0].externalRef, detail: 'Ledger entry missing from the complete statement' },
  ]);
  assert.match((await call('GET', '/admin/finance/export', undefined, manager)).text, /local-refund/);
  assert.equal(
    Number(
      (
        await app.db.get('SELECT SUM(quantity) AS units FROM catalog_lots WHERE sku=? AND quarantined=1', [
          sku,
        ])
      ).units,
    ),
    2,
  );
});

test('provider retries, signed callback contract, late capture on held stock and terminal cancellation', async (t) => {
  let outcome = null;
  let refundState = 'pending',
    submissions = 0;
  const gateway = {
    methods: ['paypal'],
    async create(row) {
      return { externalId: row.id, url: 'https://example.test/pay' };
    },
    async verify() {
      return outcome;
    },
    async refund(row, external, request) {
      if (!request.external_id) submissions++;
      return { id: 'PP-REFUND', done: refundState === 'complete', failed: refundState === 'failed' };
    },
    async webhook(provider, req) {
      if (req.headers['x-fixture-signature'] !== 'verified')
        throw Object.assign(Error('Rejected test event'), { statusCode: 401 });
      return req.body.external;
    },
  };
  const { app, call, staff, prepare } = await fixture(t, gateway);
  const manager = await staff();
  await app.db.run('UPDATE catalog_products SET sample=0,providers=? WHERE sku=?', [
    JSON.stringify(['paypal']),
    sku,
  ]);
  async function handoff() {
    const order = await call(
      'POST',
      '/orders',
      await prepare({ ...buyer, provider: 'paypal', lines: line(1) }),
    );
    const path = '/orders/' + order.order.id,
      guest = { 'x-order-token': order.accessToken };
    assert.equal((await call('POST', path + '/payment', {}, guest)).approvalUrl, 'https://example.test/pay');
    return { id: order.order.id, path, guest };
  }
  const first = await handoff();
  await call('POST', first.path + '/payment/confirm', {}, first.guest, 409);
  await call('POST', '/webhooks/paypal', { external: first.id }, {}, 401);
  outcome = { cancelled: true };
  assert.equal(
    (await call('POST', '/admin' + first.path + '/reconcile', {}, manager)).order.status,
    'cancelled',
  );
  const second = await handoff();
  await app.db.run("UPDATE catalog_products SET status='held' WHERE sku=?", [sku]);
  outcome = 'capture-fixture';
  for (let i = 0; i < 2; i++)
    await call('POST', '/webhooks/paypal', { external: second.id }, { 'x-fixture-signature': 'verified' });
  assert.equal((await call('GET', second.path, undefined, second.guest)).order.status, 'paid_hold');
  assert.equal((await call('GET', '/admin/finance', undefined, manager)).entries.length, 1);
  await call(
    'POST',
    '/admin' + second.path + '/dispatch',
    { carrier: 'Example', tracking: 'TEST' },
    manager,
    409,
  );
  const intent = { amountPence: 100, reason: 'Partial credit', idempotencyKey: randomUUID() };
  const refundPath = '/admin' + second.path + '/refund';
  assert.equal((await call('POST', refundPath, intent, manager)).pending, true);
  const { pendingRefunds } = await call('GET', '/admin/finance', undefined, manager);
  assert.equal(pendingRefunds.length, 1);
  assert.equal((await call('GET', '/admin' + second.path, undefined, manager)).pendingRefunds[0].id, pendingRefunds[0].id);
  assert.equal((await call('GET', '/admin/workspace/overview', undefined, manager)).queues.find(q => q.id === 'refunds').items[0].href,
    '#finance/refunds/' + pendingRefunds[0].order_id + '?refund=' + pendingRefunds[0].id);
  refundState = 'complete';
  const recheck = '/admin/finance/refunds/' + pendingRefunds[0].id + '/reconcile';
  assert.equal((await call('POST', recheck, {}, manager)).order.refundedPence, 100);
  assert.equal((await call('POST', recheck, {}, manager)).order.refundedPence, 100);
  assert.equal(submissions, 1);
  const {events} = await call('GET', '/admin/audit?area=orders&action=refund&q=Partial%20credit', undefined, manager);
  assert.deepEqual(events.map(event => event.action).sort(), ['order.refund','refund.requested']);
  assert.ok(events.every(event => event.actor === 'Example Manager' && event.href === '#orders/' + pendingRefunds[0].order_id));
  assert.match((await call('GET', '/admin/audit/export?area=orders&action=refund', undefined, manager)).text, /Partial credit/);
});
