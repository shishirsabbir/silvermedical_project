import sharp from 'sharp';
import { audit, fail, field, id, now } from './util.mjs';

const states = ['open', 'in-progress', 'ready-to-verify', 'resolved'];
const severities = ['low', 'medium', 'high', 'critical'];
const triageRoles = ['admin', 'support'];
const financeRoles = ['admin', 'finance'];
const dispatchRoles = ['admin', 'warehouse'];
const professionalRoles = ['admin', 'catalogue'];
const screenshotLimit = 3 * 1024 * 1024;
const identifier = /^[a-z0-9-]{1,80}$/i;

export async function initStaffCollaboration(db) {
  await db.transaction(async (tx) => {
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_bug_reports (
      id TEXT PRIMARY KEY, reporter TEXT NOT NULL, assignee TEXT, title TEXT NOT NULL, severity TEXT NOT NULL,
      page TEXT NOT NULL, request_reference TEXT NOT NULL, steps TEXT NOT NULL, expected TEXT NOT NULL, actual TEXT NOT NULL,
      status TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      fixer TEXT, verifier TEXT)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_bug_discussion (
      id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES staff_bug_reports(id), actor TEXT NOT NULL,
      kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_bug_screenshots (
      report_id TEXT PRIMARY KEY REFERENCES staff_bug_reports(id), base64 TEXT NOT NULL)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_notification_preferences (
      user_id TEXT PRIMARY KEY, bug_reports INTEGER NOT NULL, finance INTEGER NOT NULL, work_queues INTEGER NOT NULL DEFAULT 1)`);
    await tx.run(`CREATE TABLE IF NOT EXISTS staff_notifications (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL, event_key TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
      title TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT, UNIQUE(recipient,event_key))`);
    await tx.run('CREATE INDEX IF NOT EXISTS staff_bug_updated ON staff_bug_reports(updated_at,id)');
    await tx.run('CREATE INDEX IF NOT EXISTS staff_bug_reporter ON staff_bug_reports(reporter,updated_at)');
    await tx.run('CREATE INDEX IF NOT EXISTS staff_bug_discussion_report ON staff_bug_discussion(report_id,created_at,id)');
    await tx.run('CREATE INDEX IF NOT EXISTS staff_notice_recipient ON staff_notifications(recipient,created_at,id)');
    await tx.run('CREATE INDEX IF NOT EXISTS staff_notice_unread ON staff_notifications(recipient,read_at)');
    await tx.run("CREATE INDEX IF NOT EXISTS staff_notice_pending_refund ON refund_requests(created_at,id) WHERE state='pending'");
  });
}

function optionalText(value, label, max) {
  return value == null || value === '' ? '' : field(value, label, max);
}

function selection(value, choices, label) {
  if (!choices.includes(value)) fail(400, 'Select a valid ' + label + '.');
  return value;
}

function reference(value, pattern, label, max) {
  const text = optionalText(value, label, max);
  if (text && !pattern.test(text)) fail(400, 'Enter a valid ' + label + '.');
  return text;
}

function pageNumbers(query, max) {
  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? max);
  if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(limit) || limit < 1 || limit > max)
    fail(400, 'Check the page and page size.');
  return { page, limit, offset: (page - 1) * limit };
}

function canTriage(user) {
  return triageRoles.includes(user.role);
}

function canViewBug(user, report) {
  return canTriage(user) || report.reporter === user.id;
}

function reportCapabilities(user, report) {
  const ownsWork = report.assignee === user.id || user.role === 'admin';
  return {
    canAssign: canTriage(user) && ['open', 'in-progress'].includes(report.status),
    canStart: canTriage(user) && report.status === 'open' && (!report.assignee || ownsWork),
    canSubmitFix: canTriage(user) && ownsWork && report.status === 'in-progress',
    canVerify: canViewBug(user, report) && report.status === 'ready-to-verify' && report.fixer !== user.id,
  };
}

const summaryColumns = `b.id,b.title,b.severity,b.status,b.created_at,b.updated_at,r.name AS reporter_name,a.name AS assignee_name`;
const reportJoins = `FROM staff_bug_reports b LEFT JOIN app_users r ON r.id=b.reporter LEFT JOIN app_users a ON a.id=b.assignee`;
const reportSelect = `SELECT ${summaryColumns},b.reporter,b.assignee,b.page,b.request_reference,b.steps,b.expected,b.actual,
  b.revision,b.fixer,b.verifier,f.name AS fixer_name,v.name AS verifier_name ${reportJoins}
  LEFT JOIN app_users f ON f.id=b.fixer LEFT JOIN app_users v ON v.id=b.verifier`;

function reportSummary(row) {
  return {
    id: row.id, title: row.title, severity: row.severity, status: row.status,
    reportReference: 'BUG-' + row.id.slice(0, 8).toUpperCase(),
    reporter: row.reporter_name || 'Former staff member', assignee: row.assignee_name || null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

async function getReport(db, user, reportId) {
  const report = identifier.test(reportId) ? await db.get(reportSelect + ' WHERE b.id=?', [reportId]) : null;
  if (!report || !canViewBug(user, report)) fail(404, 'Bug report unavailable.');
  return report;
}

async function bugDetail(db, user, row) {
  const [discussion, screenshot, staff] = await Promise.all([
    db.all(`SELECT d.id,d.kind,d.message,d.created_at,u.name AS author FROM staff_bug_discussion d
      LEFT JOIN app_users u ON u.id=d.actor WHERE d.report_id=? ORDER BY d.created_at,d.id`, [row.id]),
    db.get('SELECT report_id FROM staff_bug_screenshots WHERE report_id=?', [row.id]),
    reportCapabilities(user, row).canAssign ? db.all(`SELECT id,name FROM app_users WHERE realm='staff' AND active=1
      AND verified=1 AND role IN ('admin','support') ORDER BY name,id`) : [],
  ]);
  return {
    ...reportSummary(row), revision: row.revision, steps: row.steps, expected: row.expected, actual: row.actual,
    page: row.page, requestReference: row.request_reference, assigneeId: row.assignee,
    fixer: row.fixer_name || null, verifier: row.verifier_name || null, hasScreenshot: Boolean(screenshot),
    capabilities: reportCapabilities(user, row), assignableStaff: staff,
    discussion: discussion.map(({ id, kind, message, created_at, author }) => ({ id, kind, message, createdAt: created_at, author: author || 'Former staff member' })),
  };
}

async function sanitiseScreenshot(value) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > Math.ceil(screenshotLimit / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    fail(400, 'Select a PNG, JPEG or WebP screenshot up to 3 MB.');
  try {
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length > screenshotLimit) fail(400, 'Screenshot exceeds 3 MB.');
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
    const { format, pages } = await image.metadata();
    if (!['png', 'jpeg', 'webp'].includes(format) || (pages ?? 1) > 1) fail(400, 'Use a single PNG, JPEG or WebP screenshot.');
    return (await image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp().toBuffer()).toString('base64');
  } catch (error) {
    if (error.statusCode) throw error;
    fail(400, 'Could not read the screenshot. Select a PNG, JPEG or WebP image.');
  }
}

async function addBugNotices(tx, { report, actor, eventKey, title, createdAt, audience }) {
  const everyone = audience === 'queue';
  const people = await tx.all(`SELECT u.id FROM app_users u
    LEFT JOIN staff_notification_preferences p ON p.user_id=u.id
    WHERE u.realm='staff' AND u.active=1 AND u.verified=1 AND u.id<>? AND COALESCE(p.bug_reports,1)=1
    AND (${everyone ? "u.role IN ('admin','support') OR " : ''}u.id=? OR u.id=?)`,
    [actor.id, report.reporter, report.assignee || '']);
  for (const person of people) {
    await tx.run(`INSERT INTO staff_notifications(id,recipient,event_key,kind,target,title,created_at)
      VALUES (?,?,?,'bug',?,?,?) ON CONFLICT(recipient,event_key) DO NOTHING`,
    [id(), person.id, eventKey, report.id, title, createdAt]);
  }
}

// Materialise actionable open refund work for currently eligible staff. Unique
// recipient/event keys preserve read state across polling and concurrent requests.
async function projectRefundNotices(db, filter, value) {
  await db.run(`INSERT INTO staff_notifications(id,recipient,event_key,kind,target,title,created_at)
    SELECT 'refund:' || r.id || ':' || u.id,u.id,'refund:' || r.id,'refund',o.id,
      'Pending refund · ' || o.reference,r.created_at
    FROM app_users u CROSS JOIN refund_requests r JOIN orders o ON o.id=r.order_id
    LEFT JOIN staff_notification_preferences p ON p.user_id=u.id
    WHERE ${filter}=? AND u.realm='staff' AND u.active=1 AND u.verified=1 AND u.role IN ('admin','finance')
      AND r.state='pending' AND COALESCE(p.finance,1)=1 AND NOT EXISTS (
        SELECT 1 FROM staff_notifications n WHERE n.recipient=u.id AND n.event_key='refund:' || r.id
      )
    ON CONFLICT(recipient,event_key) DO NOTHING`, [value]);
}

export function recordStaffRefundNotice(db, requestId) {
  return projectRefundNotices(db, 'r.id', requestId);
}

async function syncRefundNotices(db, user) {
  if (financeRoles.includes(user.role)) await projectRefundNotices(db, 'u.id', user.id);
}

async function recordWorkNotice(db, { kind, eventKey, target, title, roles }) {
  await db.run(`INSERT INTO staff_notifications(id,recipient,event_key,kind,target,title,created_at)
    SELECT ? || ':' || u.id,u.id,?,?,?,?,? FROM app_users u
    LEFT JOIN staff_notification_preferences p ON p.user_id=u.id
    WHERE u.realm='staff' AND u.active=1 AND u.verified=1 AND u.role IN (?,?) AND COALESCE(p.work_queues,1)=1
    ON CONFLICT(recipient,event_key) DO NOTHING`, [eventKey, eventKey, kind, target, title, now(), ...roles]);
}

export function recordStaffDispatchNotice(db, { id: orderId, reference: orderReference }) {
  return recordWorkNotice(db, { kind: 'dispatch', eventKey: `dispatch:${orderId}`, target: orderId,
    title: `Order ready to dispatch · ${orderReference}`, roles: dispatchRoles });
}

export function recordStaffProfessionalNotice(db, applicantId) {
  return recordWorkNotice(db, { kind: 'professional', eventKey: `professional:${id()}`, target: applicantId,
    title: 'Professional application ready for review', roles: professionalRoles });
}

function visibleNotices(user) {
  const clauses = [];
  const params = [user.id];
  if (canTriage(user)) clauses.push("n.kind='bug'");
  else {
    clauses.push("(n.kind='bug' AND EXISTS (SELECT 1 FROM staff_bug_reports b WHERE b.id=n.target AND b.reporter=?))");
    params.push(user.id);
  }
  if (financeRoles.includes(user.role)) clauses.push("n.kind='refund'");
  if (dispatchRoles.includes(user.role)) clauses.push("n.kind='dispatch'");
  if (professionalRoles.includes(user.role)) clauses.push("n.kind='professional'");
  return { where: `n.recipient=? AND (${clauses.join(' OR ')})`, params };
}

async function unreadCount(db, user) {
  const { where, params } = visibleNotices(user);
  const count = await db.get(`SELECT COUNT(*) AS total FROM staff_notifications n WHERE ${where} AND n.read_at IS NULL`, params);
  return Number(count.total);
}

async function getPreferences(db, user) {
  const current = await db.get('SELECT bug_reports,finance,work_queues FROM staff_notification_preferences WHERE user_id=?', [user.id]);
  return { bugReports: current?.bug_reports !== 0, finance: current?.finance !== 0, workQueues: current?.work_queues !== 0,
    canReceiveFinance: financeRoles.includes(user.role), canReceiveWork: dispatchRoles.includes(user.role) || professionalRoles.includes(user.role) };
}

function notificationHref({ kind, target, event_key }) {
  const record = encodeURIComponent(target);
  if (kind === 'bug') return '#bug-reports/' + record;
  if (kind === 'refund') return '#finance/refunds/' + record + '?refund=' + encodeURIComponent(event_key.slice('refund:'.length));
  if (kind === 'professional') return '#professionals?' + new URLSearchParams({ status: 'pending', application: target });
  return '#orders/' + record;
}

function registerNotifications(app, guard) {
  const { db } = app;
  app.get('/admin/notifications/summary', guard, async (req) => {
    await syncRefundNotices(db, req.staff);
    return { unread: await unreadCount(db, req.staff) };
  });
  app.get('/admin/notifications', guard, async (req) => {
    const { page, limit, offset } = pageNumbers(req.query, 20);
    if (!['all', 'unread'].includes(req.query.view ?? 'all')) fail(400, 'Select a notification view.');
    await syncRefundNotices(db, req.staff);
    const asOf = now();
    const { where, params } = visibleNotices(req.staff);
    const filter = where + (req.query.view === 'unread' ? ' AND n.read_at IS NULL' : '');
    const rows = await db.all(`SELECT id,kind,target,event_key,title,created_at,read_at FROM staff_notifications n
      WHERE ${filter} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`, [...params, limit + 1, offset]);
    return { page, more: rows.length > limit, asOf, unread: await unreadCount(db, req.staff), items: rows.slice(0, limit).map((row) => ({
      id: row.id, kind: row.kind, title: row.title, createdAt: row.created_at, readAt: row.read_at,
      href: notificationHref(row),
    })) };
  });
  app.patch('/admin/notifications/:id/read', guard, async (req) => {
    const read = req.body?.read;
    if (typeof read !== 'boolean') fail(400, 'Select read or unread.');
    const { where, params } = visibleNotices(req.staff);
    const changed = await db.run(`UPDATE staff_notifications SET read_at=? WHERE id IN (
      SELECT n.id FROM staff_notifications n WHERE ${where} AND n.id=?)`, [read ? now() : null, ...params, req.params.id]);
    if (!changed.changes) fail(404, 'Notification unavailable.');
    return { unread: await unreadCount(db, req.staff) };
  });
  app.post('/admin/notifications/read-all', guard, async (req) => {
    const before = req.body?.before;
    const date = typeof before === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(before) && new Date(before);
    if (!date || Number.isNaN(date.valueOf()) || date > new Date()) fail(400, 'Refresh notifications before marking them as read.');
    const { where, params } = visibleNotices(req.staff);
    await db.run(`UPDATE staff_notifications SET read_at=? WHERE id IN (
      SELECT n.id FROM staff_notifications n WHERE ${where} AND n.read_at IS NULL AND n.created_at<=?)`,
    [now(), ...params, before]);
    return { unread: await unreadCount(db, req.staff) };
  });
  app.get('/admin/notifications/preferences', guard, (req) => getPreferences(db, req.staff));
  app.put('/admin/notifications/preferences', guard, async (req) => {
    const { bugReports, finance, workQueues } = req.body ?? {};
    if (typeof bugReports !== 'boolean' || (finance !== undefined && typeof finance !== 'boolean') || (workQueues !== undefined && typeof workQueues !== 'boolean'))
      fail(400, 'Check your notification preferences.');
    if (finance !== undefined && !financeRoles.includes(req.staff.role)) fail(403, 'Finance access is required.');
    if (workQueues !== undefined && !dispatchRoles.includes(req.staff.role) && !professionalRoles.includes(req.staff.role))
      fail(403, 'Work queue access is required.');
    await db.run(`INSERT INTO staff_notification_preferences(user_id,bug_reports,finance,work_queues) VALUES (?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET bug_reports=excluded.bug_reports,
      finance=COALESCE(?,staff_notification_preferences.finance),work_queues=COALESCE(?,staff_notification_preferences.work_queues)`,
    [req.staff.id, Number(bugReports), Number(finance ?? true), Number(workQueues ?? true),
      finance === undefined ? null : Number(finance), workQueues === undefined ? null : Number(workQueues)]);
    return getPreferences(db, req.staff);
  });
}

function registerBugReports(app, guard) {
  const { db } = app;
  app.get('/admin/bug-reports', guard, async (req) => {
    const { page, limit, offset } = pageNumbers(req.query, 25);
    const filters = [], params = [];
    if (!canTriage(req.staff) || req.query.mine === 'true') { filters.push('b.reporter=?'); params.push(req.staff.id); }
    if (req.query.status) { filters.push('b.status=?'); params.push(selection(req.query.status, states, 'report status')); }
    if (req.query.severity) { filters.push('b.severity=?'); params.push(selection(req.query.severity, severities, 'severity')); }
    if (req.query.q) {
      const query = field(req.query.q, 'search term', 120).toLowerCase().replace(/^bug-/, '').replace(/[!%_]/g, '!$&');
      filters.push("(LOWER(b.title) LIKE ? ESCAPE '!' OR LOWER(b.id) LIKE ? ESCAPE '!' OR LOWER(b.page) LIKE ? ESCAPE '!' OR LOWER(b.request_reference) LIKE ? ESCAPE '!')");
      params.push(...Array(4).fill(`%${query}%`));
    }
    const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
    const [rows, count] = await Promise.all([
      db.all(`SELECT ${summaryColumns} ${reportJoins}${where} ORDER BY b.updated_at DESC,b.id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]),
      db.get(`SELECT COUNT(*) AS total FROM staff_bug_reports b${where}`, params),
    ]);
    return { page, limit, total: Number(count.total), canTriage: canTriage(req.staff), items: rows.map(reportSummary) };
  });

  app.post('/admin/bug-reports', { ...guard, bodyLimit: Math.ceil(screenshotLimit / 3) * 4 + 32768,
    config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = req.body ?? {};
    const reportId = id(), timestamp = now();
    const title = field(body.title, 'report title', 140);
    const severity = selection(body.severity, severities, 'severity');
    const page = reference(body.page, /^#[a-z0-9/_.%~-]+$/i, 'WorkSpace page reference', 240);
    const requestRef = reference(body.requestReference, /^[a-z0-9_.:-]+$/i, 'request reference', 100);
    const steps = field(body.steps, 'reproduction steps', 3000);
    const expected = field(body.expected, 'expected behaviour', 1600);
    const actual = field(body.actual, 'actual behaviour', 1600);
    const screenshot = await sanitiseScreenshot(body.screenshot);
    await db.transaction(async (tx) => {
      await tx.run(`INSERT INTO staff_bug_reports(id,reporter,title,severity,page,request_reference,steps,expected,actual,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,'open',?,?)`, [reportId, req.staff.id, title, severity, page, requestRef, steps, expected, actual, timestamp, timestamp]);
      if (screenshot) await tx.run('INSERT INTO staff_bug_screenshots(report_id,base64) VALUES (?,?)', [reportId, screenshot]);
      await audit(tx, req.staff.id, 'bug_report.created', reportId);
      await addBugNotices(tx, { report: { id: reportId, reporter: req.staff.id }, actor: req.staff,
        eventKey: reportId + ':created', title: 'New bug report · ' + title, createdAt: timestamp, audience: 'queue' });
    });
    return reply.code(201).send({ id: reportId });
  });

  app.get('/admin/bug-reports/:id', guard, async (req) => bugDetail(db, req.staff, await getReport(db, req.staff, req.params.id)));
  app.get('/admin/bug-reports/:id/screenshot', guard, async (req, reply) => {
    const report = await getReport(db, req.staff, req.params.id);
    const screenshot = await db.get('SELECT base64 FROM staff_bug_screenshots WHERE report_id=?', [report.id]);
    if (!screenshot) fail(404, 'Screenshot unavailable.');
    return reply.type('image/webp').header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', 'inline; filename="bug-screenshot.webp"').send(Buffer.from(screenshot.base64, 'base64'));
  });

  app.post('/admin/bug-reports/:id/comments', guard, async (req, reply) => {
    const message = field(req.body?.message, 'comment', 2000);
    const commentId = id(), timestamp = now();
    await db.transaction(async (tx) => {
      const report = await getReport(tx, req.staff, req.params.id);
      await tx.run("INSERT INTO staff_bug_discussion(id,report_id,actor,kind,message,created_at) VALUES (?,?,?,'comment',?,?)",
        [commentId, report.id, req.staff.id, message, timestamp]);
      await tx.run('UPDATE staff_bug_reports SET updated_at=? WHERE id=? AND updated_at<?', [timestamp, report.id, timestamp]);
      await addBugNotices(tx, { report, actor: req.staff, eventKey: commentId, title: 'New bug comment · ' + report.title,
        createdAt: timestamp, audience: report.assignee ? 'participants' : 'queue' });
    });
    return reply.code(201).send({ id: commentId });
  });

  app.patch('/admin/bug-reports/:id', guard, async (req) => {
    const { action, revision } = req.body ?? {};
    if (!Number.isInteger(revision) || revision < 1) fail(400, 'Refresh the report and try again.');
    selection(action, ['assign', 'start', 'fix', 'verify'], 'report action');
    const timestamp = now();
    await db.transaction(async (tx) => {
      const current = await getReport(tx, req.staff, req.params.id);
      if (revision !== current.revision) fail(409, 'The report changed. Refresh it before trying again.');
      const capability = reportCapabilities(req.staff, current);
      if (!capability[{ assign: 'canAssign', start: 'canStart', fix: 'canSubmitFix', verify: 'canVerify' }[action]])
        fail(403, 'You cannot take this action on the current report.');
      let { status, assignee, fixer, verifier } = current;
      let note;
      let notice;
      if (action === 'assign') {
        assignee = field(req.body.assignee, 'report owner', 80);
        const staff = await tx.get(`SELECT name FROM app_users WHERE id=? AND realm='staff' AND active=1
          AND verified=1 AND role IN ('admin','support')`, [assignee]);
        if (!staff) fail(400, 'Select an active report owner.');
        if (assignee === current.assignee) return;
        note = `Assigned to ${staff.name}.`;
        notice = 'Bug report assigned';
      } else if (action === 'start') {
        status = 'in-progress';
        assignee ||= req.staff.id;
        note = 'Work started.';
        notice = 'Bug fix started';
      } else if (action === 'fix') {
        status = 'ready-to-verify';
        fixer = req.staff.id;
        note = field(req.body.note, 'fix note', 2000);
        notice = 'Bug fix ready to verify';
      } else {
        status = 'resolved';
        verifier = req.staff.id;
        note = field(req.body.note, 'verification note', 2000);
        notice = 'Bug report resolved';
      }
      const changed = await tx.run(`UPDATE staff_bug_reports SET status=?,assignee=?,fixer=?,verifier=?,updated_at=?,revision=revision+1
        WHERE id=? AND revision=?`, [status, assignee, fixer, verifier, timestamp, current.id, revision]);
      if (!changed.changes) fail(409, 'The report changed. Refresh it before trying again.');
      const eventId = id();
      await tx.run('INSERT INTO staff_bug_discussion(id,report_id,actor,kind,message,created_at) VALUES (?,?,?,?,?,?)',
        [eventId, current.id, req.staff.id, action, note, timestamp]);
      await audit(tx, req.staff.id, 'bug_report.' + action, current.id);
      await addBugNotices(tx, { report: { ...current, assignee }, actor: req.staff, eventKey: eventId,
        title: notice + ' · ' + current.title, createdAt: timestamp, audience: action === 'fix' ? 'queue' : 'participants' });
    });
    return { ok: true };
  });
}

export default async function staffCollaborationRoutes(app) {
  const guard = { preHandler: app.requireStaff() };
  registerNotifications(app, guard);
  registerBugReports(app, guard);
}
