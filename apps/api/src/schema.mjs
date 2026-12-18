// Version 1 baseline. Fresh and existing databases take the same numbered migrations below.
const schema = [
  `CREATE TABLE IF NOT EXISTS app_users (
    id TEXT PRIMARY KEY, realm TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL,
    role TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, mfa_secret TEXT,
    last_otp BIGINT NOT NULL DEFAULT -1, professional_status TEXT NOT NULL DEFAULT 'none',
    organisation TEXT NOT NULL DEFAULT '', registration TEXT NOT NULL DEFAULT '', addresses TEXT NOT NULL DEFAULT '[]', entitlements TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL, UNIQUE(realm,email))`,
  'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES app_users(id), expires_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS identity_tokens (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES app_users(id), purpose TEXT NOT NULL, expires_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS audit_events_recent ON audit_events(created_at,id)',
  `CREATE TABLE IF NOT EXISTS workspace_audit_reasons (
    event_id TEXT PRIMARY KEY REFERENCES audit_events(id) ON DELETE CASCADE, reason TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS workspace_service_status (
    service TEXT PRIMARY KEY, mode TEXT NOT NULL, seen_at TEXT NOT NULL,
    last_sent_at TEXT NOT NULL DEFAULT '', last_failed_at TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS service_messages (id TEXT PRIMARY KEY, email TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL, state TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, reference TEXT UNIQUE NOT NULL, owner_id TEXT REFERENCES app_users(id),
    guest_hash TEXT NOT NULL, request_key TEXT UNIQUE NOT NULL, request_hash TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL,
    address TEXT NOT NULL, postcode TEXT NOT NULL, territory TEXT NOT NULL, delivery TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL,
    subtotal INTEGER NOT NULL, shipping INTEGER NOT NULL, tax INTEGER NOT NULL, total INTEGER NOT NULL,
    refunded INTEGER NOT NULL DEFAULT 0, lines TEXT NOT NULL, carrier TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT '',
    return_reason TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS orders_status_expiry ON orders(status,expires_at)',
  'CREATE INDEX IF NOT EXISTS orders_customer ON orders(owner_id,created_at)',
  'CREATE TABLE IF NOT EXISTS return_receipts (id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),sku TEXT NOT NULL,quantity INTEGER NOT NULL,created_at TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS refund_requests (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL, reason TEXT NOT NULL, external_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'pending', actor TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS shipments (id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),lines TEXT NOT NULL,carrier TEXT NOT NULL,tracking TEXT NOT NULL,created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS payment_ledger (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
    kind TEXT NOT NULL, amount INTEGER NOT NULL, provider TEXT NOT NULL, external_ref TEXT UNIQUE NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS provider_orders (order_id TEXT PRIMARY KEY REFERENCES orders(id), external_id TEXT UNIQUE NOT NULL,
    approval_url TEXT NOT NULL, capture_id TEXT NOT NULL DEFAULT '')`,
  'CREATE TABLE IF NOT EXISTS schema_versions (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS staff_setup (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), user_id TEXT, completed_at TEXT NOT NULL)`,
];

export async function initialiseSchema(db) {
  await db.transaction(async (tx) => {
    for (const sql of schema) await tx.run(sql);
    await tx.run(
      'INSERT INTO schema_versions (version,applied_at) VALUES (?,?) ON CONFLICT(version) DO NOTHING',
      [1, new Date().toISOString()],
    );
    if (!(await tx.get('SELECT version FROM schema_versions WHERE version=2'))) {
      await tx.run("ALTER TABLE return_receipts ADD COLUMN lot_id TEXT NOT NULL DEFAULT ''");
      await tx.run('INSERT INTO schema_versions (version,applied_at) VALUES (?,?)', [
        2,
        new Date().toISOString(),
      ]);
    }
    if (!(await tx.get('SELECT version FROM schema_versions WHERE version=3'))) {
      await tx.run("ALTER TABLE shipments ADD COLUMN lots TEXT NOT NULL DEFAULT '[]'");
      await tx.run('INSERT INTO schema_versions (version,applied_at) VALUES (?,?)', [
        3,
        new Date().toISOString(),
      ]);
    }
    if (!(await tx.get('SELECT version FROM schema_versions WHERE version=4'))) {
      await tx.run('ALTER TABLE app_users DROP COLUMN mfa_secret');
      await tx.run('ALTER TABLE app_users DROP COLUMN last_otp');
      await tx.run('INSERT INTO schema_versions (version,applied_at) VALUES (?,?)', [
        4,
        new Date().toISOString(),
      ]);
    }
    if (!(await tx.get('SELECT version FROM schema_versions WHERE version=5'))) {
      await tx.run(`INSERT INTO staff_setup(singleton,completed_at)
        SELECT 1,? WHERE EXISTS (SELECT 1 FROM app_users WHERE realm='staff')
        ON CONFLICT(singleton) DO NOTHING`, [new Date().toISOString()]);
      await tx.run('INSERT INTO schema_versions (version,applied_at) VALUES (?,?)', [5, new Date().toISOString()]);
    }
    if (!(await tx.get('SELECT version FROM schema_versions WHERE version=6'))) {
      await tx.run("ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'GBP'");
      await tx.run("ALTER TABLE orders ADD COLUMN returns_policy TEXT");
      await tx.run('INSERT INTO schema_versions (version,applied_at) VALUES (?,?)', [6, new Date().toISOString()]);
    }
  });
}
