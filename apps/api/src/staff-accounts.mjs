import { audit, digest, emailOf, fail, field, id, now } from './util.mjs';

export const staffRoles = ['admin', 'catalogue', 'warehouse', 'support', 'finance'];
const permissionMatrix = [
  { area: 'Browse catalogue and stock', roles: staffRoles },
  { area: 'Manage products, listings, and media', roles: ['admin', 'catalogue'] },
  { area: 'Receive, adjust, and quarantine stock', roles: ['admin', 'warehouse'] },
  { area: 'View orders and returns', roles: ['admin', 'warehouse', 'support', 'finance'] },
  { area: 'Dispatch orders and receive returns', roles: ['admin', 'warehouse'] },
  { area: 'View professional applications', roles: ['admin', 'catalogue', 'support'] },
  { area: 'Review professional applications', roles: ['admin', 'catalogue'] },
  { area: 'Reconcile payments and issue refunds', roles: ['admin', 'finance'] },
  { area: 'Manage settings and staff access', roles: ['admin'] },
];
const defaults = { timeZone: '', hourCycle: '24h' };
const storeFields = {
  tradingName: [160, 'trading name'],
  legalName: [160, 'legal seller name'],
  companyNumber: [40, 'company number'],
  vatNumber: [40, 'VAT registration number'],
  address: [600, 'registered address'],
  supportEmail: [254, 'support email'],
  supportPhone: [60, 'support phone'],
  supportHours: [240, 'support hours'],
};
const emptyStore = Object.fromEntries(Object.keys(storeFields).map((key) => [key, '']));

export async function initStaffAccounts(db) {
  await db.transaction(async (tx) => {
    await tx.run('CREATE INDEX IF NOT EXISTS sessions_user_expiry ON sessions(user_id,expires_at)');
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_session_details (
      session_hash TEXT PRIMARY KEY REFERENCES sessions(hash) ON DELETE CASCADE,
      id TEXT UNIQUE NOT NULL, device TEXT NOT NULL, created_at TEXT)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_preferences (
      user_id TEXT PRIMARY KEY REFERENCES app_users(id), time_zone TEXT NOT NULL, hour_cycle TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS workspace_identity (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), details TEXT NOT NULL,
      version INTEGER NOT NULL, updated_at TEXT)`);
    await tx.run("INSERT INTO workspace_identity(singleton,details,version) VALUES (1,'{}',0) ON CONFLICT DO NOTHING");
    const existing = await tx.all(`SELECT s.hash FROM sessions s JOIN app_users u ON s.user_id=u.id
      WHERE u.realm='staff' AND s.expires_at>? AND NOT EXISTS
        (SELECT 1 FROM staff_session_details d WHERE d.session_hash=s.hash)`, [now()]);
    for (const row of existing) {
      await tx.run(`INSERT INTO staff_session_details(session_hash,id,device)
        VALUES (?,?,'Existing session') ON CONFLICT(session_hash) DO NOTHING`, [row.hash, id()]);
    }
  });
}

export async function staffPreferences(db, userId) {
  const row = await db.get('SELECT time_zone,hour_cycle FROM staff_preferences WHERE user_id=?', [userId]);
  return row ? { timeZone: row.time_zone, hourCycle: row.hour_cycle } : defaults;
}

function getDevice(agent) {
  const browser = /Edg[A-Za-z]*\//i.test(agent) ? 'Edge' :
    /Firefox|FxiOS/i.test(agent) ? 'Firefox' :
    /Chrome|CriOS/i.test(agent) ? 'Chrome' :
    /Safari/i.test(agent) ? 'Safari' : '';
  const platform = /iPhone|iPad/i.test(agent) ? 'iOS' :
    /Android/i.test(agent) ? 'Android' :
    /Windows/i.test(agent) ? 'Windows' :
    /Macintosh/i.test(agent) ? 'macOS' :
    /Linux/i.test(agent) ? 'Linux' : '';
  return [browser, platform].filter(Boolean).join(' · ') || 'Unknown browser';
}

export async function recordStaffSession(tx, hash, request) {
  await tx.run('INSERT INTO staff_session_details(session_hash,id,device,created_at) VALUES (?,?,?,?)', [
    hash, id(), getDevice(request.headers['user-agent'] ?? ''), now(),
  ]);
}

export async function staffTarget(db, staffId) {
  const target = await db.get(`SELECT id,name,email,role,active,verified FROM app_users
    WHERE realm='staff' AND id=?`, [staffId]);
  if (!target) fail(404, 'Staff account unavailable.');
  return target;
}

export async function requireAccountManager(db, actor, target = null, nextRole = null) {
  const admin = await db.get("SELECT id FROM app_users WHERE id=? AND active=1 AND realm='staff' AND role='admin'", [actor]);
  if (!admin) fail(403, 'Administrator access required.');
  const setup = await db.get('SELECT user_id FROM staff_setup WHERE singleton=1');
  const owner = setup?.user_id;
  if (target?.id === actor) fail(409, 'Use your profile to manage your own account.');
  if (target?.id && target.id === owner) fail(403, 'The Super Admin manages their own account.');
  if (owner && owner !== actor && (target?.role === 'admin' || nextRole === 'admin')) {
    fail(403, 'Only the Super Admin can manage administrator access.');
  }
}

function activeSessions(db, userId) {
  return db.all(`SELECT d.id,d.device,d.created_at,s.expires_at,s.hash
    FROM sessions s JOIN staff_session_details d ON d.session_hash=s.hash
    WHERE s.user_id=? AND s.expires_at>? ORDER BY d.created_at DESC NULLS LAST,d.id`, [userId, now()]);
}

async function sessionList(db, userId, currentHash = '') {
  const rows = await activeSessions(db, userId);
  return {
    sessions: rows.map((row) => ({
      id: row.id, device: row.device, createdAt: row.created_at,
      expiresAt: row.expires_at, current: row.hash === currentHash,
    })),
  };
}

async function revokeSession(db, userId, sessionId, actor, currentHash = '') {
  const session = await db.get(`SELECT s.hash FROM sessions s JOIN staff_session_details d ON d.session_hash=s.hash
    WHERE s.user_id=? AND s.expires_at>? AND d.id=?`, [userId, now(), sessionId]);
  if (!session || !(await db.run('DELETE FROM sessions WHERE hash=?', [session.hash])).changes) {
    fail(404, 'This session has already ended.');
  }
  await audit(db, actor, 'staff.session_revoked', userId);
  return { ok: true, current: session.hash === currentHash };
}

function validatePreferences(body) {
  if (typeof body.timeZone !== 'string' || body.timeZone.length > 100 || !['12h', '24h'].includes(body.hourCycle)) {
    fail(400, 'Choose a valid time zone and clock format.');
  }
  if (body.timeZone) {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: body.timeZone });
    } catch {
      fail(400, 'Choose a supported time zone.');
    }
  }
  return { timeZone: body.timeZone, hourCycle: body.hourCycle };
}

function storeIdentity(row) {
  return {
    details: { ...emptyStore, ...JSON.parse(row.details) },
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export function registerStaffAccounts(app, cookieOptions) {
  const { db } = app;
  const staff = { preHandler: app.requireStaff() };
  const admin = { preHandler: app.requireStaff('admin') };
  const currentHash = (req) => digest(req.cookies.sm_staff ?? '');
  app.get('/admin/profile/preferences', staff, (req) => staffPreferences(db, req.staff.id));
  app.put('/admin/profile/preferences', staff, async (req) => {
    const { timeZone, hourCycle } = validatePreferences(req.body ?? {});
    await db.run(`INSERT INTO staff_preferences(user_id,time_zone,hour_cycle) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET time_zone=excluded.time_zone,hour_cycle=excluded.hour_cycle`,
      [req.staff.id, timeZone, hourCycle]);
    return { timeZone, hourCycle };
  });
  app.patch('/admin/profile', staff, async (req) => {
    const name = field(req.body?.name, 'staff name');
    return db.transaction(async (tx) => {
      const changed = await tx.run("UPDATE app_users SET name=? WHERE id=? AND realm='staff' AND active=1 AND name<>?",
        [name, req.staff.id, name]);
      if (changed.changes) await audit(tx, req.staff.id, 'staff.profile_updated', req.staff.id);
      return { name };
    });
  });
  app.get('/admin/profile/sessions', staff, (req) => sessionList(db, req.staff.id, currentHash(req)));
  app.post('/admin/profile/sessions/:session/revoke', staff, async (req, reply) => {
    const result = await db.transaction((tx) =>
      revokeSession(tx, req.staff.id, req.params.session, req.staff.id, currentHash(req)));
    if (result.current) reply.clearCookie('sm_staff', cookieOptions);
    return result;
  });
  app.get('/admin/staff/permissions', admin, async () => ({ roles: staffRoles, capabilities: permissionMatrix }));
  app.get('/admin/staff/:id/sessions', admin, async (req) => db.transaction(async (tx) => {
    const target = await staffTarget(tx, req.params.id);
    await requireAccountManager(tx, req.staff.id, target);
    return sessionList(tx, target.id);
  }));
  app.post('/admin/staff/:id/sessions/:session/revoke', admin, async (req) => db.transaction(async (tx) => {
    const target = await staffTarget(tx, req.params.id);
    await requireAccountManager(tx, req.staff.id, target);
    return revokeSession(tx, target.id, req.params.session, req.staff.id);
  }));
  app.patch('/admin/staff/:id/role', admin, async (req) => {
    const { role, previousRole } = req.body ?? {};
    if (!staffRoles.includes(role) || !staffRoles.includes(previousRole)) fail(400, 'Select a staff role.');
    return db.transaction(async (tx) => {
      const target = await staffTarget(tx, req.params.id);
      await requireAccountManager(tx, req.staff.id, target, role);
      if (!target.active) fail(409, 'Staff account is inactive.');
      if (target.role !== previousRole) fail(409, 'This role changed. Refresh staff access and try again.');
      if (role !== target.role) {
        await tx.run('UPDATE app_users SET role=? WHERE id=?', [role, target.id]);
        await audit(tx, req.staff.id, 'staff.role_changed', target.id);
      }
      return { role };
    });
  });
  app.get('/admin/settings/store', admin, async () =>
    storeIdentity(await db.get('SELECT * FROM workspace_identity WHERE singleton=1')));
  app.put('/admin/settings/store', admin, async (req) => {
    const { details = {}, version } = req.body ?? {};
    if (!details || typeof details !== 'object' || Array.isArray(details) ||
        !Number.isSafeInteger(version) || version < 0 || version >= 2147483647) fail(400, 'Reload store settings and try again.');
    const values = Object.fromEntries(Object.entries(storeFields).map(([key, [max, label]]) => {
      const value = details[key] ?? '';
      if (typeof value !== 'string') fail(400, 'Enter a valid ' + label + '.');
      if (!value.trim()) return [key, ''];
      return [key, key === 'supportEmail' ? emailOf(value) : field(value, label, max)];
    }));
    return db.transaction(async (tx) => {
      const changed = await tx.run(`UPDATE workspace_identity SET details=?,version=version+1,updated_at=?
        WHERE singleton=1 AND version=?`, [JSON.stringify(values), now(), version]);
      if (!changed.changes) fail(409, 'Store settings changed. Refresh before editing them again.');
      await audit(tx, req.staff.id, 'settings.store_updated', 'store identity v' + (version + 1));
      return storeIdentity(await tx.get('SELECT * FROM workspace_identity WHERE singleton=1'));
    });
  });
}
