import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { rootDir } from '../../api/src/config.mjs';
import { initialiseSchema } from '../../api/src/schema.mjs';
import { processMessage } from './outbox.mjs';
import { createDelivery } from './transport.mjs';

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--once')) throw Error('Usage: node src/worker.mjs [--once]');
  const development = process.env.NODE_ENV !== 'production';
  const databaseUrl = process.env.DATABASE_URL;
  if (!development && !databaseUrl) throw Error('Production requires DATABASE_URL.');
  const delivery = createDelivery({
    development,
    mailbox: process.env.SILVER_MAILBOX_DIR || resolve(rootDir, '.local/commerce/mailbox'),
  });
  const db = await openDatabase({
    databaseUrl,
    sqlitePath: process.env.SILVER_SQLITE_PATH || resolve(rootDir, '.local/commerce/store.sqlite'),
  });
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  try {
    await initialiseSchema(db);
    let nextHeartbeat = 0;
    while (!stop.signal.aborted) {
      const result = await processMessage(db, delivery.deliver);
      if (Date.now() >= nextHeartbeat || result?.state === 'sent' || result?.state === 'failed') {
        const time = new Date().toISOString();
        await db.run(`INSERT INTO workspace_service_status(service,mode,seen_at,last_sent_at,last_failed_at)
          VALUES ('mail-worker',?,?,?,?) ON CONFLICT(service) DO UPDATE SET
          mode=excluded.mode, seen_at=excluded.seen_at,
          last_sent_at=COALESCE(NULLIF(excluded.last_sent_at,''),workspace_service_status.last_sent_at),
          last_failed_at=COALESCE(NULLIF(excluded.last_failed_at,''),workspace_service_status.last_failed_at)`,
        [development ? 'Local mailbox' : 'SMTP', time, result?.state === 'sent' ? time : '', result?.state === 'failed' ? time : '']);
        nextHeartbeat = Date.now() + 30000;
      }
      if (result) {
        console.info('Outbox', result.state, result.id, 'attempt', result.attempts);
      } else if (args.includes('--once')) break;
      else {
        try {
          await sleep(2_000, undefined, { signal: stop.signal });
        } catch (error) {
          if (error.name !== 'AbortError') throw error;
        }
      }
    }
  } finally {
    delivery.close();
    await db.close();
  }
}

main().catch((error) => {
  console.error('Outbox stopped.', error.message);
  process.exitCode = 1;
});
