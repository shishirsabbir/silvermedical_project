import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookies from '@fastify/cookie';
import sharp from 'sharp';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { initialiseSchema } from '../src/schema.mjs';
import { installIdentity } from '../src/identity.mjs';
import collaboration, { initStaffCollaboration, recordStaffDispatchNotice, recordStaffProfessionalNotice, recordStaffRefundNotice } from '../src/staff-collaboration.mjs';
import { digest, now } from '../src/util.mjs';

async function fixture(t) {
  const app = Fastify();
  const db = await openDatabase({ sqlitePath: ':memory:' });
  t.after(async () => { await app.close(); await db.close(); });
  await initialiseSchema(db);
  await initStaffCollaboration(db);
  app.decorate('db', db);
  await app.register(cookies);
  installIdentity(app);
  await app.register(collaboration, { prefix: '/api/v1' });

  for (const [id, role] of [['reporter', 'catalogue'], ['other', 'warehouse'], ['operator', 'support'], ['reviewer', 'admin'], ['accounts', 'finance']]) {
    await db.run(`INSERT INTO app_users(id,realm,email,name,password_hash,role,verified,created_at)
      VALUES (?,'staff',?,?,?, ?,1,?)`, [id, id + '@example.test', id, 'unused', role, now()]);
    await db.run('INSERT INTO sessions(hash,user_id,expires_at) VALUES (?,?,?)', [digest(id + '-session'), id, '2999-01-01T00:00:00.000Z']);
  }
  return {
    db,
    call: (actor, method, path, payload) => app.inject({ method, url: '/api/v1/admin' + path, payload,
      headers: actor ? { cookie: 'sm_staff=' + actor + '-session' } : {} }),
  };
}

function success(response, status = 200) {
  assert.equal(response.statusCode, status, response.body);
  return response.json();
}

test('staff bug reports enforce visibility, optimise private screenshots and require independent verification', async (t) => {
  const { db, call } = await fixture(t);
  const screenshot = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'white' } }).png().toBuffer();
  const form = { title: 'Stock count repeats', severity: 'high', page: '#stock', requestReference: 'req-2026-04',
    steps: 'Open stock and choose a lot.', expected: 'One count.', actual: 'Two counts.', screenshot: screenshot.toString('base64') };
  assert.equal((await call(null, 'GET', '/bug-reports')).statusCode, 401);
  assert.equal((await call('reporter', 'POST', '/bug-reports', { ...form, screenshot: Buffer.from('not an image').toString('base64') })).statusCode, 400);
  const report = success(await call('reporter', 'POST', '/bug-reports', form), 201);
  const path = '/bug-reports/' + report.id;
  assert.equal(success(await call('reporter', 'GET', '/bug-reports?q=stock&severity=high')).total, 1);
  assert.equal(success(await call('reporter', 'GET', '/bug-reports?q=%25')).total, 0);
  assert.equal(success(await call('other', 'GET', '/bug-reports')).total, 0);
  assert.equal((await call('other', 'GET', path)).statusCode, 404);
  assert.equal((await call('other', 'GET', path + '/screenshot')).statusCode, 404);
  const image = await call('operator', 'GET', path + '/screenshot');
  assert.equal(image.headers['content-type'], 'image/webp');
  assert.equal(image.headers['cache-control'], 'private, no-store');
  assert.equal((await sharp(image.rawPayload).metadata()).format, 'webp');
  assert.equal(success(await call('operator', 'GET', path)).requestReference, form.requestReference);
  assert.equal((await call('reporter', 'PATCH', path, { action: 'start', revision: 1 })).statusCode, 403);
  success(await call('reviewer', 'PATCH', path, { action: 'assign', revision: 1, assignee: 'operator' }));
  success(await call('operator', 'PATCH', path, { action: 'start', revision: 2 }));
  assert.equal((await call('operator', 'PATCH', path, { action: 'fix', revision: 2, note: 'Stale fix.' })).statusCode, 409);
  assert.equal((await call('operator', 'PATCH', path, { action: 'fix', revision: 3 })).statusCode, 400);
  success(await call('operator', 'PATCH', path, { action: 'fix', revision: 3, note: 'Deduplicated the lot rows.' }));
  assert.equal((await call('operator', 'PATCH', path, { action: 'verify', revision: 4, note: 'Verified.' })).statusCode, 403);
  success(await call('reporter', 'POST', path + '/comments', { message: 'Testing the fix now.' }), 201);
  success(await call('reporter', 'PATCH', path, { action: 'verify', revision: 4, note: 'Verified with the original lot.' }));
  const resolved = success(await call('reviewer', 'GET', path));
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.assignee, 'operator');
  assert.equal(resolved.fixer, 'operator');
  assert.equal(resolved.verifier, 'reporter');
  assert.equal(resolved.discussion.length, 5);
  assert.equal((await db.all('SELECT action FROM audit_events WHERE target=?', [report.id])).length, 5);

  const notices = success(await call('reporter', 'GET', '/notifications?view=unread'));
  assert.ok(notices.unread >= 1);
  assert.ok(notices.items.every((item) => item.href === '#bug-reports/' + report.id));
  const first = '/notifications/' + notices.items[0].id + '/read';
  assert.equal((await call('other', 'PATCH', first, { read: true })).statusCode, 404);
  const marked = success(await call('reporter', 'PATCH', first, { read: true }));
  assert.equal(marked.unread, notices.unread - 1);
  success(await call('reporter', 'PATCH', first, { read: false }));
  assert.equal(success(await call('reporter', 'POST', '/notifications/read-all', { before: notices.asOf })).unread, 0);
  assert.equal(success(await call('reporter', 'GET', '/notifications?view=all')).items.length, notices.items.length);
  assert.equal(success(await call('reporter', 'GET', '/notifications?view=unread')).items.length, 0);
});

test('pending refund notices stay scoped to finance and respect durable read state and preferences', async (t) => {
  const { db, call } = await fixture(t);
  const formatOrder = `INSERT INTO orders(id,reference,guest_hash,request_key,request_hash,email,name,address,postcode,territory,delivery,
    provider,status,subtotal,shipping,tax,total,lines,expires_at,created_at)
    VALUES ('test-order','SM-TEST','h','key','rh','fixture@example.test','Fixture','Test','AA1 1AA','GB','Standard',
      'local','paid',500,0,0,500,'[]',?,?)`;
  await db.run(formatOrder, [now(), now()]);
  await db.run('INSERT INTO refund_requests(id,order_id,amount,reason,actor,created_at) VALUES (?,?,?,?,?,?)',
    ['test-refund', 'test-order', 100, 'private fixture reason', 'accounts', now()]);
  assert.equal(success(await call('reporter', 'GET', '/notifications/summary')).unread, 0);
  assert.equal((await call('reporter', 'PUT', '/notifications/preferences', { bugReports: true, finance: true })).statusCode, 403);
  assert.equal(success(await call('reviewer', 'PUT', '/notifications/preferences', { bugReports: true, finance: false })).finance, false);
  assert.equal(success(await call('reviewer', 'GET', '/notifications/summary')).unread, 0);
  const before = success(await call('accounts', 'GET', '/notifications'));
  assert.equal(before.unread, 1);
  assert.equal(before.items[0].href, '#finance/refunds/test-order?refund=test-refund');
  assert.ok(!JSON.stringify(before).includes('private fixture reason'));
  success(await call('accounts', 'PATCH', '/notifications/' + before.items[0].id + '/read', { read: true }));
  assert.equal(success(await call('accounts', 'GET', '/notifications/summary')).unread, 0);
  await db.run("UPDATE refund_requests SET state='complete' WHERE id='test-refund'");
  assert.equal(success(await call('accounts', 'GET', '/notifications')).items.length, 1);
  await db.run("UPDATE app_users SET role='catalogue' WHERE id='accounts'");
  assert.equal(success(await call('accounts', 'GET', '/notifications')).items.length, 0);
});

test('live queue emissions reach only eligible staff and retain exact record links', async (t) => {
  const { db, call } = await fixture(t);
  success(await call('reviewer', 'PUT', '/notifications/preferences', { bugReports: true, workQueues: false }));
  await recordStaffDispatchNotice(db, { id: 'dispatch-order', reference: 'SM-DISPATCH' });
  await recordStaffDispatchNotice(db, { id: 'dispatch-order', reference: 'SM-DISPATCH' });
  await recordStaffProfessionalNotice(db, 'test-applicant');
  await db.run(`INSERT INTO orders(id,reference,guest_hash,request_key,request_hash,email,name,address,postcode,territory,delivery,
    provider,status,subtotal,shipping,tax,total,lines,expires_at,created_at) VALUES ('refund-order','SM-REFUND','h','key','rh',
      'test@example.test','Fixture','Test','AA1 1AA','GB','Standard','local','paid',500,0,0,500,'[]',?,?)`, [now(), now()]);
  await db.run('INSERT INTO refund_requests(id,order_id,amount,reason,actor,created_at) VALUES (?,?,?,?,?,?)',
    ['refund-event', 'refund-order', 100, 'Fixture', 'accounts', now()]);
  await recordStaffRefundNotice(db, 'refund-event');
  await db.run("UPDATE refund_requests SET state='complete' WHERE id='refund-event'");

  const noticeLinks = async (actor) => success(await call(actor, 'GET', '/notifications')).items.map((item) => item.href);
  assert.deepEqual(await noticeLinks('other'), ['#orders/dispatch-order']);
  assert.deepEqual(await noticeLinks('reporter'), ['#professionals?status=pending&application=test-applicant']);
  assert.deepEqual(await noticeLinks('operator'), []);
  assert.deepEqual(await noticeLinks('accounts'), ['#finance/refunds/refund-order?refund=refund-event']);
  assert.deepEqual(await noticeLinks('reviewer'), ['#finance/refunds/refund-order?refund=refund-event']);
});
