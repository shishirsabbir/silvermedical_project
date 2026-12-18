import { randomBytes, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { audit, digest, emailOf, fail, field, id, notify, now, secret } from './util.mjs';
import {
  initStaffAccounts, recordStaffSession, registerStaffAccounts, requireAccountManager, staffRoles, staffTarget,
} from './staff-accounts.mjs';
import { recordStaffProfessionalNotice } from './staff-collaboration.mjs';

const scrypt = promisify(deriveKey);
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128)
    fail(400, 'Use a password between 10 and 128 characters.');
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}
async function matches(password, encoded) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [salt, hash] = (encoded || 'unregistered:' + '00'.repeat(64)).split(':');
  return timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hash, 'hex'));
}
export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: Boolean(row.active),
    verified: Boolean(row.verified),
    professionalStatus: row.professional_status,
    entitlements: JSON.parse(row.entitlements),
    addresses: JSON.parse(row.addresses),
  };
}
async function claimStaffSetup(tx, owner = null) {
  const claim = await tx.run(`INSERT INTO staff_setup(singleton,user_id,completed_at) VALUES (1,?,?)
    ON CONFLICT(singleton) DO NOTHING`, [owner, now()]);
  return Boolean(claim.changes);
}

export async function bootstrapStaff(db, { email, name, password }, workspaceSetup = false) {
  const address = emailOf(email);
  const displayName = field(name, 'name');
  const hashed = await hashPassword(password);
  const uid = id();
  return db.transaction(async (tx) => {
    const existing = await tx.get("SELECT id FROM app_users WHERE realm='staff'");
    if (existing || !(await claimStaffSetup(tx, workspaceSetup ? uid : null))) return false;
    await tx.run(
      "INSERT INTO app_users (id,realm,email,name,password_hash,role,verified,created_at) VALUES (?,'staff',?,?,?,'admin',1,?)",
      [uid, address, displayName, hashed, now()],
    );
    if (workspaceSetup) await audit(tx, uid, 'staff.setup_completed', uid);
    return true;
  });
}

async function setupComplete(db) {
  return Boolean(await db.get(`SELECT 1 AS complete FROM staff_setup WHERE singleton=1
    UNION ALL SELECT 1 FROM app_users WHERE realm='staff' LIMIT 1`));
}

function setupAccess(settings, req) {
  if (!settings.development) {
    if (req.protocol !== 'https') return 'https';
    if (settings.adminSetupToken.length < 32) return 'configuration';
  }
  if (settings.adminSetupToken) return 'token';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip) ? 'local' : 'local-only';
}

function verifySetupAccess(settings, req) {
  const access = setupAccess(settings, req);
  if (access === 'local') return;
  if (access === 'https') fail(403, 'Open WorkSpace over HTTPS to continue setup.');
  if (access === 'local-only') fail(403, 'Open WorkSpace on the development machine to continue setup.');
  if (access === 'configuration') fail(503, 'Set ADMIN_SETUP_TOKEN to at least 32 characters and restart the API.');
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!timingSafeEqual(Buffer.from(digest(token), 'hex'), Buffer.from(digest(settings.adminSetupToken), 'hex')))
    fail(403, 'Check the setup token and try again.');
}

async function workspaceUser(db, user) {
  if (!user) return null;
  const setup = await db.get('SELECT user_id FROM staff_setup WHERE singleton=1');
  return setup?.user_id === user.id ? { ...user, isSuperAdmin: true } : user;
}

export function installIdentity(app) {
  app.decorateRequest('customer', null);
  app.decorateRequest('staff', null);
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    for (const realm of ['customer', 'staff']) {
      const token = req.cookies['sm_' + realm];
      if (!token) continue;
      const row = await app.db.get(
        'SELECT u.* FROM sessions s JOIN app_users u ON u.id=s.user_id WHERE s.hash=? AND s.expires_at>? AND u.realm=? AND u.active=1',
        [digest(token), now(), realm],
      );
      req[realm] = publicUser(row);
    }
  });
  app.decorate('requireStaff', (...roles) => async (req) => {
    if (!req.staff) fail(401, 'Staff sign-in required.');
    if (roles.length && req.staff.role !== 'admin' && !roles.flat().includes(req.staff.role))
      fail(403, 'This action requires another staff role.');
    req.user = req.staff;
  });
}
function needsCustomer(req) {
  if (!req.customer) fail(401, 'Customer sign-in required.');
  return req.customer;
}
async function oneTimeToken(tx, uid, purpose, minutes) {
  const value = secret();
  await tx.run('DELETE FROM identity_tokens WHERE user_id=? AND purpose=?', [uid, purpose]);
  await tx.run('INSERT INTO identity_tokens (hash,user_id,purpose,expires_at) VALUES (?,?,?,?)', [
    digest(value),
    uid,
    purpose,
    new Date(Date.now() + minutes * 60000).toISOString(),
  ]);
  return value;
}
async function tokenUser(tx, token, purpose) {
  const hash = digest(field(token, 'token', 160));
  const row = await tx.get(
    'SELECT u.* FROM identity_tokens t JOIN app_users u ON u.id=t.user_id WHERE t.hash=? AND t.purpose=? AND t.expires_at>? AND u.active=1',
    [hash, purpose, now()],
  );
  if (!row || !(await tx.run('DELETE FROM identity_tokens WHERE hash=?', [hash])).changes) {
    const label = purpose === 'invite' ? 'invitation' : 'code';
    fail(400, 'This ' + label + ' has expired or has already been used.');
  }
  return row;
}

export async function inviteStaff(db, details, actor, first = false) {
  const email = emailOf(details.email),
    name = field(details.name, 'name'),
    uid = id(),
    role = details.role;
  if (!staffRoles.includes(role)) fail(400, 'Select a staff role.');
  const password = await hashPassword(secret());
  return db.transaction(async (tx) => {
    if (!first) await requireAccountManager(tx, actor, null, role);
    const existing = await tx.get(
      "SELECT id,role,verified,active FROM app_users WHERE realm='staff' AND email=?",
      [email],
    );
    if (first && (await tx.get("SELECT id FROM app_users WHERE realm='staff' AND email<>?", [email])))
      fail(409, 'Another staff account already exists.');
    if (existing) {
      if (existing.verified || !existing.active || existing.role !== role)
        fail(409, 'Staff email already exists.');
      const replacement = await oneTimeToken(tx, existing.id, 'invite', 1440);
      await notify(
        tx,
        email,
        'Silver Medical staff invitation',
        'Use this staff enrolment token: ' + replacement,
      );
      await audit(tx, actor, 'staff.invite_renewed', existing.id);
      return replacement;
    }
    if (first && !(await claimStaffSetup(tx))) fail(409, 'WorkSpace setup is already complete.');
    const result = await tx.run(
      "INSERT INTO app_users (id,realm,email,name,password_hash,role,created_at) VALUES (?,'staff',?,?,?,?,?) ON CONFLICT(realm,email) DO NOTHING",
      [uid, email, name, password, role, now()],
    );
    if (!result.changes) fail(409, 'Staff email already exists.');
    const value = await oneTimeToken(tx, uid, 'invite', 1440);
    await notify(tx, email, 'Silver Medical staff invitation', 'Use this staff enrolment token: ' + value);
    await audit(tx, actor, 'staff.invite', uid);
    return value;
  });
}

export default async function identityRoutes(app) {
  const { db, settings } = app;
  const guard = (...roles) => ({ preHandler: app.requireStaff(...roles) });
  const limited = { config: { rateLimit: { max: 12, timeWindow: '10 minutes' } } };
  const opts = { path: '/', httpOnly: true, sameSite: 'strict', secure: !settings.development };
  await initStaffAccounts(db);
  registerStaffAccounts(app, opts);
  app.post('/staff/setup/verify', { ...limited, bodyLimit: 4096 }, async (req) => {
    if (await setupComplete(db)) fail(409, 'WorkSpace setup is already complete.');
    verifySetupAccess(settings, req);
    return { ok: true };
  });
  app.post('/staff/setup', { ...limited, bodyLimit: 4096 }, async (req, reply) => {
    if (await setupComplete(db)) fail(409, 'WorkSpace setup is already complete.');
    verifySetupAccess(settings, req);
    if (!(await bootstrapStaff(db, req.body ?? {}, true))) fail(409, 'WorkSpace setup is already complete.');
    return reply.code(201).send({ ok: true });
  });
  app.get('/staff/session', async (req) => ({
    user: await workspaceUser(db, req.staff),
    setup: await setupComplete(db) ? 'complete' : setupAccess(settings, req),
  }));
  async function session(req, reply, row) {
    const cookie = 'sm_' + row.realm;
    const key = secret();
    const hash = digest(key);
    const lifetime = row.realm === 'staff' ? 8 * 3600 : 7 * 86400;
    await db.transaction(async (tx) => {
      if (row.realm === 'staff') {
        const current = await tx.get("SELECT password_hash,active FROM app_users WHERE realm='staff' AND id=?", [row.id]);
        if (!current?.active || current.password_hash !== row.password_hash) fail(401, 'Check your sign-in details.');
      }
      if (req.cookies[cookie])
        await tx.run('DELETE FROM sessions WHERE hash=?', [digest(req.cookies[cookie])]);
      await tx.run('INSERT INTO sessions (hash,user_id,expires_at) VALUES (?,?,?)', [
        hash,
        row.id,
        new Date(Date.now() + lifetime * 1000).toISOString(),
      ]);
      if (row.realm === 'staff') {
        await recordStaffSession(tx, hash, req);
        await audit(tx, row.id, 'staff.sign_in', row.id);
      }
    });
    reply.setCookie(cookie, key, {
      ...opts,
      maxAge: lifetime,
      sameSite: row.realm === 'staff' ? 'strict' : 'lax',
    });
    const user = publicUser(row);
    return { user: row.realm === 'staff' ? await workspaceUser(db, user) : user };
  }
  async function get(uid) {
    return publicUser(await db.get('SELECT * FROM app_users WHERE id=?', [uid]));
  }
  for (const [path, realm] of [
    ['/account', 'customer'],
    ['/staff', 'staff'],
  ]) {
    if (realm === 'customer') app.get(path + '/session', async (req) => ({ user: req[realm] }));
    app.post(path + '/logout', async (req, reply) => {
      if (req.cookies['sm_' + realm]) {
        const sessionHash = digest(req.cookies['sm_' + realm]);
        await db.transaction(async (tx) => {
          const removed = await tx.run('DELETE FROM sessions WHERE hash=?', [sessionHash]);
          if (removed.changes && realm === 'staff' && req.staff) {
            await audit(tx, req.staff.id, 'staff.sign_out', req.staff.id);
          }
        });
      }
      reply.clearCookie('sm_' + realm, opts);
      return { ok: true };
    });
    app.post(path + '/login', limited, async (req, reply) => {
      const b = req.body ?? {};
      const row = await db.get('SELECT * FROM app_users WHERE realm=? AND email=? AND active=1', [
        realm,
        emailOf(b.email),
      ]);
      const valid = await matches(b.password, row?.password_hash);
      if (!valid || !row || (realm === 'staff' && !row.verified)) fail(401, 'Check your sign-in details.');
      return session(req, reply, row);
    });
  }
  app.post('/account/register', limited, async (req, reply) => {
    const b = req.body ?? {},
      email = emailOf(b.email),
      name = field(b.name, 'name'),
      password = await hashPassword(b.password),
      uid = id();
    const token = await db.transaction(async (tx) => {
      const result = await tx.run(
        "INSERT INTO app_users (id,realm,email,name,password_hash,role,created_at) VALUES (?,'customer',?,?,?,'customer',?) ON CONFLICT(realm,email) DO NOTHING",
        [uid, email, name, password, now()],
      );
      if (!result.changes) fail(409, 'This email address already has an account.');
      const value = await oneTimeToken(tx, uid, 'verify', 60);
      await notify(
        tx,
        email,
        'Verify your Silver Medical email',
        'Enter this verification code in your account: ' + value,
      );
      return value;
    });
    const response = await session(req, reply, await db.get('SELECT * FROM app_users WHERE id=?', [uid]));
    return { ...response, ...(settings.development ? { devToken: token } : {}) };
  });
  app.post('/account/verify', limited, async (req) => {
    const uid = await db.transaction(async (tx) => {
      const row = await tokenUser(tx, req.body?.token, 'verify');
      await tx.run('UPDATE app_users SET verified=1 WHERE id=?', [row.id]);
      return row.id;
    });
    return { ok: true, user: req.customer?.id === uid ? await get(uid) : null };
  });
  app.post('/account/verification-code', limited, async (req) => {
    const user = needsCustomer(req);
    await db.transaction(async (tx) => {
      const current = await tx.get('SELECT verified,email FROM app_users WHERE id=?', [user.id]);
      if (current.verified) return;
      const value = await oneTimeToken(tx, user.id, 'verify', 60);
      await notify(
        tx,
        current.email,
        'Verify your Silver Medical email',
        'Enter this verification code in your account: ' + value,
      );
    });
    return { ok: true };
  });
  app.post('/account/forgot', limited, async (req) => {
    const row = await db.get(
      "SELECT id,email FROM app_users WHERE email=? AND realm='customer' AND active=1",
      [emailOf(req.body?.email)],
    );
    if (!row) return { ok: true };
    await db.transaction(async (tx) => {
      const value = await oneTimeToken(tx, row.id, 'reset', 20);
      await notify(
        tx,
        row.email,
        'Reset your Silver Medical password',
        'Use this password reset code: ' + value,
      );
    });
    return { ok: true };
  });
  app.post('/account/reset', limited, async (req) => {
    const hashed = await hashPassword(req.body?.password);
    await db.transaction(async (tx) => {
      const row = await tokenUser(tx, req.body?.token, 'reset');
      await tx.run('UPDATE app_users SET password_hash=? WHERE id=?', [hashed, row.id]);
      await tx.run('DELETE FROM sessions WHERE user_id=?', [row.id]);
    });
    return { ok: true };
  });
  app.put('/account/addresses', async (req) => {
    const { id: uid } = needsCustomer(req),
      input = req.body?.addresses;
    if (!Array.isArray(input) || input.length > 10) fail(400, 'Supply up to ten addresses.');
    const addresses = input.map((a) => ({
      name: field(a?.name, 'address name'),
      address: field(a?.address, 'address', 350),
      postcode: field(a?.postcode, 'postcode', 24),
      territory: field(a?.territory, 'territory', 64),
    }));
    await db.run('UPDATE app_users SET addresses=? WHERE id=?', [JSON.stringify(addresses), uid]);
    return { user: await get(uid) };
  });
  app.post('/account/professional', async (req) => {
    const user = needsCustomer(req);
    if (!user.verified) fail(403, 'Verify your email before applying.');
    const organisation = field(req.body?.organisation, 'organisation');
    const registration = field(req.body?.registration, 'registration', 220);
    await db.transaction(async (tx) => {
      const current = await tx.get(`SELECT professional_status FROM app_users
        WHERE realm='customer' AND id=? AND active=1 AND verified=1`, [user.id]);
      if (!current) fail(403, 'Verify your email before applying.');
      await tx.run(
        "UPDATE app_users SET organisation=?,registration=?,professional_status='pending' WHERE id=?",
        [organisation, registration, user.id],
      );
      if (current.professional_status !== 'pending') await recordStaffProfessionalNotice(tx, user.id);
    });
    return { user: await get(user.id) };
  });
  app.get('/admin/professionals', guard('catalogue', 'support'), async () => ({
    applications: (
      await db.all(
        "SELECT id,name,email,organisation,registration,professional_status AS status,entitlements FROM app_users WHERE realm='customer' AND professional_status<>'none' ORDER BY email",
      )
    ).map((row) => ({ ...row, entitlements: JSON.parse(row.entitlements) })),
  }));
  app.post('/admin/professionals/:id', guard('catalogue'), async (req) => {
    const status = req.body?.status;
    if (!['approved', 'rejected', 'revoked'].includes(status)) fail(400, 'Select a review decision.');
    await db.transaction(async (tx) => {
      const grants = req.body?.entitlements ?? [];
      if (
        !Array.isArray(grants) ||
        grants.length > 100 ||
        grants.some((code) => typeof code !== 'string' || !code.trim() || code.length > 100)
      )
        fail(400, 'Invalid entitlement codes.');
      const result = await tx.run(
        "UPDATE app_users SET professional_status=?,entitlements=? WHERE id=? AND realm='customer' AND professional_status<>'none'",
        [status, JSON.stringify(status === 'approved' ? grants : []), req.params.id],
      );
      if (!result.changes) fail(404, 'Application unavailable.');
      await audit(tx, req.staff.id, 'professional.' + status, req.params.id);
    });
    return { ok: true };
  });
  app.get('/admin/staff', guard('admin'), async () => ({
    users: (await db.all(`SELECT u.*, s.user_id AS setup_owner FROM app_users u
      LEFT JOIN staff_setup s ON s.user_id=u.id WHERE u.realm='staff' ORDER BY u.email`))
      .map((row) => row.setup_owner ? { ...publicUser(row), isSuperAdmin: true } : publicUser(row)),
  }));
  app.post('/admin/staff/invite', guard('admin'), async (req) => {
    const token = await inviteStaff(db, req.body ?? {}, req.staff.id);
    return { ok: true, ...(settings.development ? { devToken: token } : {}) };
  });
  app.post('/staff/enrol', limited, async (req, reply) => {
    const password = await hashPassword(req.body?.password);
    const row = await db.transaction(async (tx) => {
      const staff = await tokenUser(tx, req.body?.token, 'invite');
      await tx.run('UPDATE app_users SET password_hash=?,verified=1 WHERE id=?', [password, staff.id]);
      await audit(tx, staff.id, 'staff.invite_accepted', staff.id);
      return { ...staff, password_hash: password, verified: 1 };
    });
    return session(req, reply, row);
  });
  app.post('/admin/staff/:id/deactivate', guard('admin'), async (req) => {
    await db.transaction(async (tx) => {
      const target = await staffTarget(tx, req.params.id);
      await requireAccountManager(tx, req.staff.id, target);
      const result = await tx.run("UPDATE app_users SET active=0 WHERE realm='staff' AND id=? AND active=1", [
        target.id,
      ]);
      if (!result.changes) fail(409, 'Staff account is already inactive.');
      await tx.run('DELETE FROM sessions WHERE user_id=?', [target.id]);
      await tx.run('DELETE FROM identity_tokens WHERE user_id=?', [target.id]);
      await audit(tx, req.staff.id, 'staff.deactivate', target.id);
    });
    return { ok: true };
  });
  async function sendStaffRecovery(tx, staff, actor) {
    const existing = await tx.get(`SELECT expires_at FROM identity_tokens
      WHERE user_id=? AND purpose='staff-recovery' AND expires_at>?`, [staff.id, now()]);
    if (existing) return;
    const code = await oneTimeToken(tx, staff.id, 'staff-recovery', 30);
    await notify(
      tx, staff.email, 'Reset your WorkSpace password',
      'Enter this code on the WorkSpace staff sign-in page under Forgot your password? The code expires in 30 minutes: ' + code,
    );
    await audit(tx, actor, 'staff.recovery_requested', staff.id);
  }
  app.post('/staff/forgot', limited, async (req) => {
    const email = emailOf(req.body?.email);
    await db.transaction(async (tx) => {
      const staff = await tx.get("SELECT id,email FROM app_users WHERE realm='staff' AND email=? AND active=1 AND verified=1", [email]);
      if (staff) await sendStaffRecovery(tx, staff, 'staff-recovery');
    });
    return { ok: true };
  });
  app.post('/admin/staff/:id/recovery', guard('admin'), async (req) => {
    await db.transaction(async (tx) => {
      const target = await staffTarget(tx, req.params.id);
      await requireAccountManager(tx, req.staff.id, target);
      if (!target.active || !target.verified) fail(409, 'Activate this staff account before sending a recovery code.');
      await sendStaffRecovery(tx, target, req.staff.id);
    });
    return { ok: true };
  });
  app.post('/staff/reset', limited, async (req) => {
    const password = await hashPassword(req.body?.password);
    await db.transaction(async (tx) => {
      const staff = await tokenUser(tx, req.body?.code, 'staff-recovery');
      await tx.run('UPDATE app_users SET password_hash=? WHERE id=?', [password, staff.id]);
      await tx.run('DELETE FROM sessions WHERE user_id=?', [staff.id]);
      await audit(tx, staff.id, 'staff.password_reset', staff.id);
    });
    return { ok: true };
  });
}
