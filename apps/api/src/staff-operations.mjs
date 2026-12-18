import { readFile } from 'node:fs/promises';
import { audit, csv, fail, field } from './util.mjs';
import { mediaObjectKey } from './catalogue/media.mjs';

const feed = `WITH feed AS (
  SELECT a.id,a.actor,a.action,a.target,a.created_at,
    CASE WHEN a.action LIKE 'staff.%' THEN 'staff'
      WHEN a.action LIKE 'professional.%' THEN 'professional'
      WHEN a.action LIKE 'order.%' OR a.action LIKE 'payment.%'
        OR a.action LIKE 'refund.%' OR a.action LIKE 'return.%' THEN 'orders'
      WHEN a.action LIKE 'bug.%' OR a.action LIKE 'bug_report.%' THEN 'bugs'
      WHEN a.action LIKE 'country.%' THEN 'countries'
      WHEN a.action LIKE 'market.%' THEN 'markets'
      WHEN a.action LIKE 'delivery.profile_%' THEN 'delivery'
      WHEN a.action LIKE 'settings.%' THEN 'settings' ELSE 'system' END AS area,
    '' AS subtarget,COALESCE(d.reason,'') AS reason,'' AS before_value,'' AS after_value
  FROM audit_events a LEFT JOIN workspace_audit_reasons d ON d.event_id=a.id
  WHERE a.action<>'delivery.policy_reviewed'
  UNION ALL
  SELECT r.id,r.actor,'catalogue.'||r.status,r.sku,r.created_at,'catalogue','',''||r.reason,'',''
  FROM catalog_reviews r
  UNION ALL
  SELECT m.id,m.actor,'stock.'||m.type,m.sku,m.created_at,'stock',m.lot_id,
    m.reason,'',''
  FROM catalog_movements m
  UNION ALL
  SELECT 'delivery-'||d.territory||'-'||d.service||'-'||CAST(d.version AS TEXT),d.actor,
    'delivery.policy_reviewed',d.territory||' / '||d.service,d.created_at,'delivery','',
    d.reason,d.previous_rate,d.new_rate
  FROM delivery_rate_revisions d
), readable AS (
  SELECT f.*,COALESCE(u.name,CASE f.actor WHEN 'payments' THEN 'Payment service' WHEN 'customer' THEN 'Customer'
    WHEN 'system' THEN 'System' WHEN 'seed' THEN 'Development fixture'
    WHEN '' THEN 'Unknown' ELSE 'Recorded actor' END) AS actor_name,
    COALESCE(p.name,o.reference,u2.name,b.title,c.name,m.name,dp.name,f.target) AS record_name
  FROM feed f
  LEFT JOIN app_users u ON u.id=f.actor AND u.realm='staff'
  LEFT JOIN catalog_products p ON p.sku=f.target AND f.area IN ('catalogue','stock')
  LEFT JOIN orders o ON o.id=f.target AND f.area='orders'
  LEFT JOIN app_users u2 ON u2.id=f.target AND u2.realm='staff' AND f.area='staff'
  LEFT JOIN staff_bug_reports b ON b.id=f.target AND f.area='bugs'
  LEFT JOIN workspace_countries c ON c.code=f.target AND f.area='countries'
  LEFT JOIN commerce_markets m ON m.id=f.target AND f.area='markets'
  LEFT JOIN delivery_profiles dp ON dp.id=f.target AND f.area='delivery'
)`;
const areas = ['catalogue','stock','orders','delivery','countries','markets','professional','staff','bugs','settings','system'];
const day = /^\d{4}-\d{2}-\d{2}$/;
const match = value => '%' + value.toLowerCase().replace(/[!%_]/g, '!$&') + '%';

function activityQuery(query, role = 'admin') {
  const params = [];
  const tests = [];
  const access = {
    catalogue: "area IN ('catalogue','stock','countries','professional')",
    warehouse: "(area='stock' OR area='orders' AND action IN ('order.dispatch','order.return_requested','return.quarantine'))",
    finance: "area='orders'",
    support: "(area IN ('professional','bugs') OR area='orders' AND action NOT LIKE 'refund.%' AND action<>'order.refund')",
  };
  if (role !== 'admin') tests.push(access[role] ?? '1=0');
  for (const name of ['actor','action']) {
    if (!query[name]) continue;
    tests.push('LOWER(' + (name === 'actor' ? 'actor_name' : 'action') + ") LIKE ? ESCAPE '!'");
    params.push(match(field(query[name], name, 100)));
  }
  if (query.area) {
    if (!areas.includes(query.area)) fail(400, 'Choose a valid activity area.');
    tests.push('area=?'); params.push(query.area);
  }
  if (query.q) {
    const search = match(field(query.q, 'search term', 160));
    tests.push("(LOWER(record_name) LIKE ? ESCAPE '!' OR LOWER(target) LIKE ? ESCAPE '!' OR LOWER(reason) LIKE ? ESCAPE '!')");
    params.push(search, search, search);
  }
  for (const [key, comparison, suffix] of [['from','>=','T00:00:00.000Z'], ['to','<=','T23:59:59.999Z']]) {
    if (!query[key]) continue;
    if (typeof query[key] !== 'string' || !day.test(query[key])) fail(400, 'Use a valid date.');
    tests.push('created_at' + comparison + '?'); params.push(query[key] + suffix);
  }
  return { where: tests.length ? ' WHERE ' + tests.join(' AND ') : '', params };
}

function activityRecord(row) {
  const target = encodeURIComponent(row.target);
  const links = {
    catalogue: '#catalogue/edit/' + target,
    stock: '#stock?sku=' + target + '&lot=' + encodeURIComponent(row.subtarget),
    orders: '#orders/' + target,
    delivery: '#settings/delivery',
    countries: '#countries/' + target,
    markets: '#settings/markets/' + encodeURIComponent(row.target.split('/')[0]) + (row.action==='market.price_changed' ? '/prices' : ''),
    professional: '#professionals?application=' + target,
    staff: '#team',
    bugs: '#bug-reports/' + target,
    settings: '#settings',
    system: '#system',
  };
  return {
    id: row.id, actor: row.actor_name, action: row.action, area: row.area, target: row.target, record: row.record_name,
    href: links[row.area], reason: row.reason, createdAt: row.created_at,
    previous: row.before_value ? JSON.parse(row.before_value) : null,
    current: row.after_value ? JSON.parse(row.after_value) : null,
  };
}

async function backupStatus(filename) {
  if (!filename) return null;
  try {
    const record = JSON.parse(await readFile(filename, 'utf8'));
    if (['verified','failed'].includes(record.status) && Number.isFinite(Date.parse(record.checkedAt)) &&
        ['sqlite','postgres'].includes(record.engine)) return { status: record.status, checkedAt: record.checkedAt, engine: record.engine,
      lastVerifiedAt: Number.isFinite(Date.parse(record.lastVerifiedAt)) ? record.lastVerifiedAt : null };
  } catch { /* The operator has yet to verify a backup and publish its status. */ }
  return null;
}

async function storageStatus(db, storage) {
  const sample = await db.get(`SELECT m.id FROM catalog_media m JOIN catalog_gallery_images g ON g.media_id=m.id
    JOIN catalog_image_assets a ON a.media_id=m.id WHERE g.active=1 ORDER BY m.created_at DESC,m.id DESC LIMIT 1`);
  if (!sample || !storage?.check) return 'unverified';
  try { await storage.check(mediaObjectKey(sample.id, 'image')); return 'readable'; }
  catch { return 'failed'; }
}

export default async function staffOperationsRoutes(app, { storage } = {}) {
  const admin = { preHandler: app.requireStaff('admin') };
  const db = app.db;
  app.get('/admin/audit', { preHandler: app.requireStaff() }, async ({ query, staff }) => {
    const { where, params } = activityQuery(query, staff.role);
    const requested = Number(query.page ?? 1);
    const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(100000, requested)) : 1;
    const size = 25;
    const records = await db.all(feed + ' SELECT * FROM readable' + where +
      ' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?', [...params, size + 1, (page - 1) * size]);
    return { events: records.slice(0, size).map(activityRecord), page, hasNext: records.length > size };
  });
  app.get('/admin/audit/export', admin, async ({ query, staff }, reply) => {
    const { where, params } = activityQuery(query);
    const records = await db.all(feed + ' SELECT * FROM readable' + where + ' ORDER BY created_at DESC,id DESC LIMIT 10001', params);
    if (records.length > 10000) fail(422, 'Choose a shorter date range to export up to 10,000 activity records.');
    await audit(db, staff.id, 'system.activity_exported', String(records.length) + ' events');
    reply.header('Content-Disposition', 'attachment; filename="workspace-activity.csv"').type('text/csv; charset=utf-8');
    return csv([['Time (UTC)','Actor','Area','Action','Record','Record ID','Reason'],
      ...records.map(row => [row.created_at,row.actor_name,row.area,row.action,row.record_name,row.target,row.reason])]);
  });
  app.get('/admin/operations', admin, async () => {
    const [groups, version, open, failedMail, worker, storageState, backup, latestPayment, latestPaymentException] = await Promise.all([
      db.all('SELECT state,COUNT(*) AS count FROM service_messages GROUP BY state ORDER BY state'),
      db.get('SELECT MAX(version) AS version FROM schema_versions'),
      db.get("SELECT COUNT(*) AS count FROM provider_orders p JOIN orders o ON o.id=p.order_id WHERE o.status='pending'"),
      db.all("SELECT id,subject,created_at FROM service_messages WHERE state='failed' ORDER BY created_at LIMIT 100"),
      db.get("SELECT mode,seen_at,last_sent_at,last_failed_at FROM workspace_service_status WHERE service='mail-worker'"),
      storageStatus(db, storage),
      backupStatus(process.env.SILVER_BACKUP_STATUS_FILE),
      db.get("SELECT provider,kind,created_at FROM payment_ledger WHERE kind IN ('capture','refund') ORDER BY created_at DESC,id DESC LIMIT 1"),
      db.get("SELECT action,created_at FROM audit_events WHERE action IN ('order.paid_hold','refund.failed') ORDER BY created_at DESC,id DESC LIMIT 1"),
    ]);
    return {
      database: db.dialect, schemaVersion: Number(version.version),
      mail: groups.map(g => ({ ...g, count: Number(g.count) })), failedMail,
      openProviderOrders: Number(open.count),
      paymentMethods: app.gateway.methods ?? [], sandboxPayments: Boolean(app.settings.sandboxPayments),
      latestPayment: latestPayment ?? null, latestPaymentException: latestPaymentException ?? null,
      worker: worker ? { mode: worker.mode, seenAt: worker.seen_at, lastSentAt: worker.last_sent_at,
        lastFailedAt: worker.last_failed_at, active: Date.now() - Date.parse(worker.seen_at) < 120000 } : null,
      storage: storageState, backup,
    };
  });
  app.post('/admin/operations/retry-mail', admin, async req => db.transaction(async tx => {
    const key = field(req.body?.id, 'message ID');
    const updated = await tx.run("UPDATE service_messages SET state='queued',attempts=0,next_attempt='' WHERE id=? AND state='failed'", [key]);
    if (!updated.changes) fail(409, 'Only a failed message can be retried.');
    await audit(tx, req.staff.id, 'mail.retry', key);
    return { ok: true };
  }));
}
