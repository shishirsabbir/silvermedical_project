import { audit, fail, field, now } from './util.mjs';
import { marketDeliveryOptions, marketForTerritory } from './markets.mjs';

const territories = ['GB', 'NI'];
const services = ['standard', 'express'];
const keyWhere = ' WHERE territory=? AND service=?';

export async function initDelivery(db, { seed = false } = {}) {
  await db.transaction(async (tx) => {
    await tx.run(`CREATE TABLE IF NOT EXISTS delivery_rates (
      territory TEXT NOT NULL, service TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
      fee_pence INTEGER, free_threshold_pence INTEGER, vat_bps INTEGER,
      source TEXT NOT NULL DEFAULT 'unset', version INTEGER NOT NULL DEFAULT 0, updated_at TEXT,
      PRIMARY KEY (territory,service))`);
    await tx.run(`CREATE TABLE IF NOT EXISTS delivery_rate_revisions (
      territory TEXT NOT NULL, service TEXT NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL,
      reason TEXT NOT NULL, previous_rate TEXT NOT NULL, new_rate TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (territory,service,version))`);
    for (const territory of territories) {
      for (const service of services) {
        await tx.run('INSERT INTO delivery_rates (territory,service) VALUES (?,?) ON CONFLICT DO NOTHING', [
          territory,
          service,
        ]);
        if (seed) {
          const standard = service === 'standard';
          await tx.run(
            `UPDATE delivery_rates SET enabled=1,fee_pence=?,free_threshold_pence=?,vat_bps=2000,
            source='illustrative',version=version+1,updated_at=? WHERE territory=? AND service=? AND source='unset'`,
            [standard ? 395 : 695, standard ? 5000 : null, now(), territory, service],
          );
        }
      }
    }
    // A restored development database must receive explicit terms before unseeded checkout.
    if (!seed)
      await tx.run(
        `UPDATE delivery_rates SET enabled=0,fee_pence=NULL,free_threshold_pence=NULL,vat_bps=NULL,
      source='unset',version=version+1,updated_at=? WHERE source='illustrative'`,
        [now()],
      );
  });
}

function project(row) {
  return {
    territory: row.territory,
    service: row.service,
    enabled: Boolean(row.enabled),
    feePence: row.fee_pence,
    freeThresholdPence: row.free_threshold_pence,
    vatBps: row.vat_bps,
    source: row.source,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export async function deliveryCharge(db, territory, service, subtotalPence) {
  if (!territories.includes(territory) || !services.includes(service))
    fail(422, 'Unsupported delivery service or destination.');
  if (!Number.isSafeInteger(subtotalPence) || subtotalPence < 0) fail(422, 'Invalid goods subtotal.');
  const row = await db.get('SELECT * FROM delivery_rates' + keyWhere, [territory, service]);
  if (!row?.enabled || row.fee_pence === null || row.vat_bps === null)
    fail(422, 'This delivery service is unavailable for the destination.');
  const free = row.free_threshold_pence !== null && subtotalPence >= row.free_threshold_pence;
  const shippingPence = free ? 0 : row.fee_pence;
  return {
    shippingPence,
    shippingTaxPence: Math.round((shippingPence * row.vat_bps) / (10000 + row.vat_bps)),
  };
}

function validInteger(value, maximum, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(400, 'Invalid ' + label + '.');
}

export default async function deliveryRoutes(app, { markets = false } = {}) {
  const admin = { preHandler: app.requireStaff('admin') };

  app.get('/delivery/options', async (req) => {
    const territory = req.query.territory;
    if (!markets) {
      if (!territories.includes(territory)) fail(422, 'Unsupported delivery destination.');
      const rows = await app.db.all('SELECT * FROM delivery_rates WHERE territory=? AND enabled=1 ORDER BY service DESC',[territory]);
      return { territory, options: rows.map(row=>({ service:row.service, feePence:row.fee_pence, freeThresholdPence:row.free_threshold_pence, vatBps:row.vat_bps })) };
    }
    const market = await marketForTerritory(app.db,territory);
    if (!market) fail(422, 'Unsupported delivery destination.');
    return {
      territory,
      currency: market.currency,
      options: market.state === 'open' ? (await marketDeliveryOptions(app.db,market)).map(({service,feePence,freeThresholdPence,vatBps})=>({
        service,feePence,freeThresholdPence,vatBps,
      })) : [],
    };
  });
  app.get('/admin/settings/delivery', admin, async () => {
    return app.db.transaction(async (tx) => {
      const rates = await tx.all('SELECT * FROM delivery_rates ORDER BY territory,service DESC');
      const history = await tx.all(
        `SELECT r.*,u.name AS actor_name FROM delivery_rate_revisions r
          LEFT JOIN app_users u ON u.id=r.actor AND u.realm='staff'
          ORDER BY r.created_at DESC,r.version DESC LIMIT 100`,
      );
      return {
        rates: rates.map(project),
        history: history.map((r) => ({
          territory: r.territory,
          service: r.service,
          version: r.version,
          actor: r.actor,
          actorName: r.actor_name || r.actor,
          reason: r.reason,
          previous: JSON.parse(r.previous_rate),
          current: JSON.parse(r.new_rate),
          createdAt: r.created_at,
        })),
      };
    });
  });
  app.put('/admin/settings/delivery/:territory/:service', admin, async (req) => {
    const { territory, service } = req.params;
    if (!territories.includes(territory) || !services.includes(service))
      fail(404, 'Delivery policy unavailable.');
    const b = req.body || {};
    validInteger(b.version, 2147483646, 'policy version');
    if (typeof b.enabled !== 'boolean') fail(400, 'Choose whether this delivery service is enabled.');
    validInteger(b.feePence, 2_000_000_000, 'gross delivery fee');
    if (b.freeThresholdPence !== null)
      validInteger(b.freeThresholdPence, 2_000_000_000, 'free delivery threshold');
    validInteger(b.vatBps, 10000, 'delivery VAT rate');
    const reason = field(b.reason, 'review reason', 500);
    return app.db.transaction(async (tx) => {
      const keys = [territory, service];
      const previous = await tx.get('SELECT * FROM delivery_rates' + keyWhere, keys);
      if (!previous) fail(404, 'Delivery policy unavailable.');
      if (previous.version !== b.version) fail(409, 'Delivery policy changed. Refresh before reviewing.');
      const timestamp = now();
      const changed = await tx.run(
        `UPDATE delivery_rates SET enabled=?,fee_pence=?,free_threshold_pence=?,vat_bps=?,
        source='reviewed',version=version+1,updated_at=? WHERE territory=? AND service=? AND version=?`,
        [Number(b.enabled), b.feePence, b.freeThresholdPence, b.vatBps, timestamp, ...keys, b.version],
      );
      if (!changed.changes) fail(409, 'Delivery policy changed. Refresh before reviewing.');
      const current = project(await tx.get('SELECT * FROM delivery_rates' + keyWhere, keys));
      const actor = req.staff.id;
      await tx.run(
        `INSERT INTO delivery_rate_revisions
        (territory,service,version,actor,reason,previous_rate,new_rate,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        [
          ...keys,
          current.version,
          actor,
          reason,
          JSON.stringify(project(previous)),
          JSON.stringify(current),
          timestamp,
        ],
      );
      await audit(tx, actor, 'delivery.policy_reviewed', territory + '/' + service + ' v' + current.version);
      return { rate: current };
    });
  });
}
