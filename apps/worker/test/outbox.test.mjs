import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { initialiseSchema } from '../../api/src/schema.mjs';
import { notify } from '../../api/src/util.mjs';
import { processMessage } from '../src/outbox.mjs';
import { createDelivery, localMailbox } from '../src/transport.mjs';

async function fixture(t) {
  const db = await openDatabase({ sqlitePath: ':memory:' });
  t.after(() => db.close());
  await initialiseSchema(db);
  await notify(db, 'staff@example.test', 'Invitation', 'Example token');
  return db;
}

test('two pollers deliver each message once into the local mailbox', async (t) => {
  const db = await fixture(t);
  const dir = await mkdtemp(join(tmpdir(), 'silver-mail-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { deliver } = createDelivery({ development: true, mailbox: dir }, { SMTP_HOST: 'ignored.example' });
  let count = 0;
  const send = async (row) => {
    count++;
    await deliver(row);
  };
  await Promise.all([processMessage(db, send), processMessage(db, send)]);
  const row = await db.get('SELECT * FROM service_messages');
  assert.equal(count, 1);
  assert.equal(row.state, 'sent');
  await localMailbox(dir)(row);
  assert.deepEqual(await readdir(dir), [row.id + '.json']);
  const mail = JSON.parse(await readFile(join(dir, row.id + '.json'), 'utf8'));
  assert.equal(mail.to, row.email);
  assert.equal(mail.text, row.message);
});

test('transient delivery retries after backoff and permanent rejection stops', async (t) => {
  const db = await fixture(t);
  let time = Date.now();
  const clock = () => time;
  const fail = () => {
    throw Error('Temporary connection failure');
  };
  assert.equal((await processMessage(db, fail, clock)).state, 'queued');
  assert.equal(await processMessage(db, fail, clock), null);
  time += 30_000;
  assert.equal(
    (
      await processMessage(
        db,
        () => {
          throw Object.assign(Error('Rejected'), { responseCode: 550 });
        },
        clock,
      )
    ).state,
    'failed',
  );
  assert.equal(await processMessage(db, fail, clock), null);
});

test('expired claims are recovered and a delayed acknowledgement cannot overwrite a newer claim', async (t) => {
  const db = await fixture(t);
  let time = Date.now();
  const clock = () => time;
  let entered, release;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const paused = processMessage(
    db,
    async () => {
      entered();
      await waiting;
    },
    clock,
  );
  await started;
  assert.equal(await processMessage(db, () => {}, clock), null);
  time += 5 * 60_000;
  assert.equal((await processMessage(db, () => {}, clock)).state, 'sent');
  release();
  assert.equal((await paused).state, 'lease-expired');
  const row = await db.get('SELECT * FROM service_messages');
  assert.equal(row.state, 'sent');
  assert.equal(row.attempts, 2);
});

test('repeated failures stop after eight attempts and production requires relay configuration', async (t) => {
  const db = await fixture(t);
  let time = Date.now();
  const fail = () => {
    throw Error('Unavailable');
  };
  for (let attempt = 1; attempt <= 8; attempt++) {
    const result = await processMessage(db, fail, () => time);
    assert.equal(result.attempts, attempt);
    assert.equal(result.state, attempt === 8 ? 'failed' : 'queued');
    time += 3_600_000;
  }
  assert.equal(await processMessage(db, fail, () => time), null);
  assert.throws(() => createDelivery({ development: false }, {}), /SMTP_HOST/);
});
