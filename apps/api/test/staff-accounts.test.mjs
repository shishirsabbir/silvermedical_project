import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../src/app.mjs';
import { digest, now } from '../src/util.mjs';

const owner = { email: 'owner@example.test', password: 'example-owner-password', name: 'Workspace Owner' };
const staff = { email: 'teammate@example.test', password: 'example-staff-password', name: 'Workspace Teammate' };
const sessionCookie = (response) => response.cookies.map(({ name, value }) => name + '=' + value).join('; ');

function call(app, method, path, payload, cookie, status = 200) {
  return app.inject({ method, url: '/api/v1' + path, payload, headers: { ...(cookie ? { cookie } : {}) } }).then(
    (response) => {
      assert.equal(response.statusCode, status, method + ' ' + path + ' ' + response.payload);
      return response;
    },
  );
}

async function setup(app) {
  await call(app, 'POST', '/staff/setup', owner, '', 201);
  return sessionCookie(await call(app, 'POST', '/staff/login', owner));
}

async function invite(app, operator, account, role) {
  const { devToken } = (await call(app, 'POST', '/admin/staff/invite', { ...account, role }, operator)).json();
  return call(app, 'POST', '/staff/enrol', { token: devToken, password: account.password });
}

test('staff roles, session revocation and recovery are permission checked and durable', async (t) => {
  const app = await buildApp({ development: true, sqlitePath: ':memory:', databaseUrl: '', seed: false });
  t.after(() => app.close());
  const operator = await setup(app);
  const enrolled = await invite(app, operator, staff, 'warehouse');
  const firstSession = sessionCookie(enrolled);
  const secondSession = sessionCookie(await call(app, 'POST', '/staff/login', staff));
  const { id } = enrolled.json().user;
  const staffPath = '/admin/staff/' + id;

  await call(app, 'GET', '/admin/settings/store', undefined, firstSession, 403);
  await call(app, 'GET', '/admin/finance', undefined, firstSession, 403);
  await call(app, 'PATCH', staffPath + '/role', { role: 'finance', previousRole: 'warehouse' }, firstSession, 403);
  await call(app, 'PATCH', staffPath + '/role', { role: 'finance', previousRole: 'warehouse' }, operator);
  await call(app, 'PATCH', staffPath + '/role', { role: 'support', previousRole: 'warehouse' }, operator, 409);
  await call(app, 'GET', '/admin/finance', undefined, firstSession);

  const secondaryAdmin = await invite(app, operator, {
    email: 'administrator@example.test', name: 'Workspace Administrator', password: 'example-admin-password',
  }, 'admin');
  const adminCookie = sessionCookie(secondaryAdmin);
  const ownerId = (await call(app, 'GET', '/staff/session', undefined, operator)).json().user.id;
  await call(app, 'POST', '/admin/staff/' + ownerId + '/deactivate', {}, adminCookie, 403);
  await call(app, 'PATCH', staffPath + '/role', { role: 'admin', previousRole: 'finance' }, adminCookie, 403);

  const { sessions } = (await call(app, 'GET', '/admin/profile/sessions', undefined, firstSession)).json();
  assert.equal(sessions.length, 2);
  assert.ok(sessions.every((session) => Object.keys(session).sort().join() === 'createdAt,current,device,expiresAt,id'));
  const current = sessions.find((session) => session.current);
  assert.ok(current);
  const adminSessions = (await call(app, 'GET', staffPath + '/sessions', undefined, operator)).json().sessions;
  assert.equal(adminSessions.length, 2);
  assert.ok(adminSessions.every((session) => !session.current));
  await call(app, 'POST', staffPath + '/sessions/' + current.id + '/revoke', {}, operator);
  await call(app, 'GET', '/admin/profile/sessions', undefined, firstSession, 401);
  await call(app, 'GET', '/admin/profile/sessions', undefined, secondSession);

  await call(app, 'POST', '/staff/forgot', { email: 'absent@example.test' });
  assert.deepEqual((await call(app, 'POST', staffPath + '/recovery', {}, operator)).json(), { ok: true });
  await call(app, 'POST', '/staff/forgot', { email: staff.email });
  const recovery = await app.db.all("SELECT message FROM service_messages WHERE subject='Reset your WorkSpace password'");
  assert.equal(recovery.length, 1);
  const code = recovery[0].message.split(' ').at(-1);
  const changedPassword = 'changed-example-password';
  await call(app, 'POST', '/staff/reset', { code, password: changedPassword });
  await call(app, 'POST', '/staff/reset', { code, password: changedPassword }, '', 400);
  await call(app, 'GET', '/admin/profile/sessions', undefined, secondSession, 401);
  await call(app, 'POST', '/staff/login', staff, '', 401);
  const signedIn = sessionCookie(await call(app, 'POST', '/staff/login', { ...staff, password: changedPassword }));
  const updated = (await call(app, 'PATCH', '/admin/profile', { name: 'Updated Teammate' }, signedIn)).json();
  assert.equal(updated.name, 'Updated Teammate');
  const pref = { timeZone: 'Europe/London', hourCycle: '12h' };
  await call(app, 'PUT', '/admin/profile/preferences', pref, signedIn);
  assert.deepEqual((await call(app, 'GET', '/admin/profile/preferences', undefined, signedIn)).json(), pref);
});

test('store identity and pre-existing staff sessions survive restart', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'silver-staff-accounts-'));
  const options = { development: true, sqlitePath: join(folder, 'store.sqlite'), databaseUrl: '', seed: false };
  let app = await buildApp(options);
  t.after(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  });
  const operator = await setup(app);
  const { user } = (await call(app, 'GET', '/staff/session', undefined, operator)).json();
  const details = { tradingName: 'Test Medical Workspace', supportEmail: 'service@example.test' };
  const update = { details, version: 0 };
  await call(app, 'PUT', '/admin/settings/store', update, operator);
  await call(app, 'PUT', '/admin/settings/store', update, operator, 409);
  await app.db.run('INSERT INTO sessions (hash,user_id,expires_at) VALUES (?,?,?)', [
    digest('old-session'), user.id, new Date(Date.parse(now()) + 3600_000).toISOString(),
  ]);

  await app.close();
  app = await buildApp(options);
  const store = (await call(app, 'GET', '/admin/settings/store', undefined, operator)).json();
  assert.equal(store.version, 1);
  assert.equal(store.details.tradingName, details.tradingName);
  assert.equal(store.details.supportEmail, details.supportEmail);
  const { sessions } = (await call(app, 'GET', '/admin/profile/sessions', undefined, 'sm_staff=old-session')).json();
  assert.equal(sessions.find((session) => session.current).device, 'Existing session');
});

test('only a new pending professional review generates a staff notice', async (t) => {
  const app = await buildApp({ development: true, sqlitePath: ':memory:', databaseUrl: '', seed: false });
  t.after(() => app.close());
  const operator = await setup(app);
  const incoming = await call(app, 'POST', '/account/register', {
    email: 'professional@example.test', name: 'Test Professional', password: 'example-customer-password',
  });
  const customer = sessionCookie(incoming);
  await call(app, 'POST', '/account/verify', { token: incoming.json().devToken }, customer);
  const application = { organisation: 'Test Clinic', registration: 'Test reference' };
  const apply = () => call(app, 'POST', '/account/professional', application, customer);
  const notifications = () => app.db.all("SELECT target FROM staff_notifications WHERE kind='professional'");
  const [submission] = await Promise.all([apply(), apply()]);
  const applicant = submission.json().user.id;
  assert.deepEqual((await notifications()).map((item) => item.target), [applicant]);
  await call(app, 'POST', '/admin/professionals/' + applicant, { status: 'rejected' }, operator);
  await apply();
  assert.equal((await notifications()).length, 2);
});
