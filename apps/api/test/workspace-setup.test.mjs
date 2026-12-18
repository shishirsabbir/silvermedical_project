import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { buildApp } from '../src/app.mjs';

async function verifyFirstRun(t, options, { production = false } = {}) {
  const token = randomUUID();
  const account = { email: 'first@example.test', name: 'First Administrator', password: 'example-password-only', token };
  let app = await buildApp({ ...options, adminSetupToken: production ? '' : token });
  t.after(() => app.close());
  const secure = { 'x-forwarded-proto': 'https' };
  const call = (method, path, payload, headers = secure) =>
    app.inject({ method, url: '/api/v1/staff' + path, payload, headers });

  if (production) {
    assert.equal((await call('GET', '/session')).json().setup, 'configuration');
    assert.equal((await call('POST', '/setup', account)).statusCode, 503);
    await app.close();
    app = await buildApp({ ...options, adminSetupToken: token });
    assert.equal((await call('POST', '/setup', account, {})).statusCode, 403);
  }
  assert.deepEqual((await call('GET', '/session')).json(), { user: null, setup: 'token' });
  assert.equal((await call('POST', '/setup/verify', { token: 'invalid' })).statusCode, 403);
  assert.equal((await call('POST', '/setup/verify', { token })).statusCode, 200);
  assert.equal((await call('POST', '/setup', { ...account, token: '' })).statusCode, 403);
  assert.equal((await call('POST', '/setup', { ...account, email: 'invalid' })).statusCode, 400);
  const attempts = await Promise.all([
    call('POST', '/setup', account),
    call('POST', '/setup', { ...account, email: 'second@example.test' }),
  ]);
  assert.deepEqual(attempts.map(result => result.statusCode).sort(), [201, 409]);
  const users = await app.db.all("SELECT email FROM app_users WHERE realm='staff'");
  assert.equal(users.length, 1);
  assert.equal((await call('GET', '/session')).json().setup, 'complete');

  await app.close();
  app = await buildApp({ ...options, adminSetupToken: randomUUID() });
  assert.equal((await call('POST', '/setup', account)).statusCode, 409);
  const login = await call('POST', '/login', { ...account, email: users[0].email });
  assert.equal(login.statusCode, 200, login.payload);
  assert.equal(login.json().user.isSuperAdmin, true);
  assert.equal(login.json().user.role, 'admin');
  const cookie = login.cookies[0].name + '=' + login.cookies[0].value;
  const invite = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/staff/invite',
    headers: { ...secure, cookie },
    payload: { name: 'Invited staff', email: 'staff@example.test', role: 'catalogue' },
  });
  assert.equal(invite.statusCode, 200, invite.payload);
}

test('development setup accepts only one first account and stays locked after restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sm-setup-'));
  const options = { development: true, seed: false, databaseUrl: '', sqlitePath: join(directory, 'store.sqlite') };
  try {
    await t.test('first-run HTTP flow', t => verifyFirstRun(t, options));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('production setup requires HTTPS and a deployment token and serialises concurrent requests',
  { skip: !process.env.SILVER_TEST_DATABASE_URL }, async t => {
    const source = new URL(process.env.SILVER_TEST_DATABASE_URL);
    const client = new pg.Client({ connectionString: source.href });
    await client.connect();
    const schema = 'qa_setup_' + randomUUID().replaceAll('-', '');
    try {
      await client.query('CREATE SCHEMA ' + schema);
      source.searchParams.set('options', '-c search_path=' + schema);
      const priorSecret = process.env.SILVER_ORDER_SECRET;
      process.env.SILVER_ORDER_SECRET = randomUUID();
      try {
        await t.test('first-run HTTP flow', t => verifyFirstRun(t, {
          development: false, seed: false, enableLocalPayment: false, trustLoopbackProxy: true,
          databaseUrl: source.href, origins: ['https://staff.example.test'],
        }, { production: true }));
      } finally {
        if (priorSecret === undefined) delete process.env.SILVER_ORDER_SECRET;
        else process.env.SILVER_ORDER_SECRET = priorSecret;
      }
    } finally {
      await client.query('DROP SCHEMA ' + schema + ' CASCADE');
      await client.end();
    }
  });
