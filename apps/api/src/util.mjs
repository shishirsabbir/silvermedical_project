import { randomBytes, createHash, randomUUID } from 'node:crypto';

export const id = () => randomUUID();
export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value) => createHash('sha256').update(String(value)).digest('hex');
export const now = () => new Date().toISOString();
export function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}
export function field(value, label, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    fail(400, 'Enter a valid ' + label + '.');
  return value.trim();
}
export function emailOf(value) {
  const email = field(value, 'email address', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
  return email;
}
export async function audit(db, actor, action, target, reason) {
  const eventId = id();
  await db.run('INSERT INTO audit_events (id, actor, action, target, created_at) VALUES (?,?,?,?,?)', [
    eventId,
    actor,
    action,
    target,
    now(),
  ]);
  if (reason) await db.run('INSERT INTO workspace_audit_reasons(event_id,reason) VALUES(?,?)', [eventId, reason]);
}
export async function notify(db, email, subject, message) {
  await db.run(
    "INSERT INTO service_messages (id,email,subject,message,state,created_at) VALUES (?,?,?,?,'queued',?)",
    [id(), email, subject, message, now()],
  );
}
export function csv(values) {
  return values
    .map((row) =>
      row
        .map((value) => {
          let text = String(value ?? '');
          if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
          return '"' + text.replaceAll('"', '""') + '"';
        })
        .join(','),
    )
    .join('\r\n');
}
