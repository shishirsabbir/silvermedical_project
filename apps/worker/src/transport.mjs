import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

export function localMailbox(directory) {
  return async (row) => {
    if (!/^[a-z\d-]+$/i.test(row.id)) throw Error('Invalid message identifier.');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const filename = join(directory, row.id + '.json');
    const temporary = join(directory, '.' + randomUUID() + '.tmp');
    const message = {
      id: row.id,
      to: row.email,
      subject: row.subject,
      text: row.message,
      createdAt: row.created_at,
    };
    await writeFile(temporary, JSON.stringify(message, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    try {
      // Expose only completed records and keep the original if a lost acknowledgement is retried.
      await link(temporary, filename);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      await unlink(temporary);
    }
  };
}

export function createDelivery(config, env = process.env) {
  if (config.development) return { deliver: localMailbox(config.mailbox), close() {} };
  const { SMTP_HOST: host, SMTP_FROM: from, SMTP_USER: user, SMTP_PASS: pass } = env;
  const port = Number(env.SMTP_PORT || 587);
  if (
    !host ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    Boolean(user) !== Boolean(pass)
  ) {
    throw Error(
      'Set SMTP_HOST, SMTP_FROM, a valid SMTP_PORT, and matching SMTP_USER / SMTP_PASS if authentication is needed.',
    );
  }
  const client = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    tls: { minVersion: 'TLSv1.2' },
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 30_000,
    greetingTimeout: 30_000,
    socketTimeout: 60_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async deliver(row) {
      const info = await client.sendMail({
        from,
        to: [{ address: row.email, name: '' }],
        subject: row.subject,
        text: row.message,
        messageId: '<' + row.id + '@silver-medical.invalid>',
      });
      if (!info.accepted?.length) throw Error('SMTP relay did not accept the recipient.');
    },
    close: () => client.close(),
  };
}
