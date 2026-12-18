const leaseMs = 5 * 60_000;
const maxAttempts = 8;

// The attempt counter identifies the current lease even if a paused worker later resumes.
async function claim(db, clock) {
  const now = new Date(clock()).toISOString();
  const expires = new Date(Date.parse(now) + leaseMs).toISOString();
  return db.transaction(async (tx) => {
    await tx.run(
      "UPDATE service_messages SET state='failed' WHERE state='sending' AND attempts>=? AND next_attempt<=?",
      [maxAttempts, now],
    );
    const row = await tx.get(
      "SELECT * FROM service_messages WHERE state IN ('queued','sending') AND attempts<? AND next_attempt<=? ORDER BY created_at,id LIMIT 1",
      [maxAttempts, now],
    );
    if (!row) return null;
    const update = await tx.run(
      "UPDATE service_messages SET state='sending',attempts=attempts+1,next_attempt=? WHERE id=? AND attempts=? AND state IN ('queued','sending') AND next_attempt<=?",
      [expires, row.id, row.attempts, now],
    );
    return update.changes ? { ...row, attempts: row.attempts + 1 } : null;
  });
}

export async function processMessage(db, deliver, clock = Date.now) {
  const row = await claim(db, clock);
  if (!row) return null;
  let state = 'sent';
  let next = '';
  try {
    await deliver(row);
  } catch (error) {
    const smtpCode = Number(error?.responseCode);
    state = row.attempts >= maxAttempts || (smtpCode >= 500 && smtpCode < 600) ? 'failed' : 'queued';
    if (state === 'queued') {
      const delay = Math.min(3_600_000, 30_000 * 2 ** (row.attempts - 1));
      next = new Date(clock() + delay).toISOString();
    }
  }
  const settled = await db.run(
    "UPDATE service_messages SET state=?,next_attempt=? WHERE id=? AND state='sending' AND attempts=?",
    [state, next, row.id, row.attempts],
  );
  return { id: row.id, state: settled.changes ? state : 'lease-expired', attempts: row.attempts };
}
