import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { orderBody, quoteBody } from '@silver-medical/contracts/checkout';
import { formatMoney } from '@silver-medical/contracts/money';
import { marketBuyerAllowed, marketDeliveryCharge, marketForTerritory, marketPaymentMethods, marketPrices } from './markets.mjs';
import {
  quoteProduct,
  reserveStock,
  releaseStock,
  validateReservation,
  dispatchStock,
  quarantineReturn,
} from './catalogue/index.mjs';
import { audit, csv, digest, emailOf, fail, field, id, now, notify } from './util.mjs';
import { recordStaffDispatchNotice, recordStaffRefundNotice } from './staff-collaboration.mjs';

const maxQuantity = 999;
function normalPostcode(value, territory) {
  if (!['GB','NI'].includes(territory)) return field(value, 'postal code', 24).toUpperCase().replace(/\s+/g, ' ');
  const compact = field(value, 'UK postcode', 12).toUpperCase().replace(/\s/g, '');
  if (!/^(GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(compact)) fail(400, 'Enter a UK delivery postcode.');
  if (/^(GY|JE|IM)/.test(compact)) fail(422, 'This postcode is outside the supported delivery area.');
  return compact.slice(0, -3) + ' ' + compact.slice(-3);
}
async function checkoutMarket(db, territory, provider, gateway) {
  const market = await marketForTerritory(db, territory);
  if (market?.state !== 'open') fail(422, 'This market is unavailable for new orders.');
  if (!marketPaymentMethods(market, gateway.methods).includes(provider)) fail(422, 'Payment method unavailable.');
  return market;
}
function orderInfo(row) {
  return {
    id: row.id,
    reference: row.reference,
    name: row.name,
    email: row.email,
    address: row.address,
    postcode: row.postcode,
    territory: row.territory,
    currency: row.currency,
    returnsPolicy: row.returns_policy ? JSON.parse(row.returns_policy) : undefined,
    delivery: row.delivery,
    provider: row.provider,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    subtotalPence: row.subtotal,
    shippingPence: row.shipping,
    totalPence: row.total,
    taxPence: row.tax,
    refundedPence: row.refunded,
    carrier: row.carrier,
    tracking: row.tracking,
    returnReason: row.return_reason,
    lines: JSON.parse(row.lines),
  };
}
async function rowById(db, key) {
  const row = await db.get('SELECT * FROM orders WHERE id=?', [key]);
  if (!row) fail(404, 'Order unavailable.');
  return row;
}
async function view(db, row, staff = false) {
  const projection = staff
    ? 'id,lines,carrier,tracking,created_at,lots'
    : 'id,lines,carrier,tracking,created_at';
  const shipments = await db.all(
    'SELECT ' + projection + ' FROM shipments WHERE order_id=? ORDER BY created_at',
    [row.id],
  );
  return {
    ...orderInfo(row),
    shipments: shipments.map((s) => ({
      ...s,
      lines: JSON.parse(s.lines),
      ...(staff ? { lots: JSON.parse(s.lots) } : {}),
    })),
  };
}
async function customerContext(db, row) {
  const user =
    row.owner_id &&
    (await db.get('SELECT verified,active,professional_status,entitlements FROM app_users WHERE id=?', [
      row.owner_id,
    ]));
  return {
    territory: row.territory,
    provider: row.provider,
    professional: Boolean(user?.verified && user.active && user.professional_status === 'approved'),
    entitlements: user ? JSON.parse(user.entitlements) : [],
  };
}
async function staffView(db, row) {
  const allocations = await db.all(
    'SELECT l.*,s.serial,a.shipped,a.returned,a.quantity AS allocated FROM catalog_allocations a JOIN catalog_lots l ON l.id=a.lot_id LEFT JOIN catalog_lot_serials s ON s.lot_id=l.id WHERE a.order_id=? ORDER BY l.sku,l.id',
    [row.id],
  );
  return {
    ...(await view(db, row, true)),
    allocations: allocations.map((a) => ({
      sku: a.sku,
      lotId: a.id,
      lot: a.lot,
      serial: a.serial || '',
      location: a.location,
      allocated: a.allocated,
      shipped: a.shipped,
      returned: a.returned,
    })),
  };
}

async function quote(db, b, user, gateway) {
  const market = await checkoutMarket(db, b.territory, b.provider, gateway);
  const postcode = normalPostcode(b.postcode,b.territory);
  if (!['standard', 'express'].includes(b.delivery)) fail(400, 'Choose a delivery service.');
  if (['GB','NI'].includes(b.territory) && postcode.startsWith('BT') !== (b.territory === 'NI'))
    fail(422, 'Territory and postcode must match.');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 100)
    fail(400, 'Provide 1–100 basket lines.');
  const context = {
    territory: b.territory,
    provider: b.provider,
    professional: Boolean(user?.verified && user.professionalStatus === 'approved'),
    entitlements: user?.entitlements || [],
  };
  if (!marketBuyerAllowed(market,context.professional))
    fail(403, 'Verified professional access is required in this market.');
  const prices = await marketPrices(db,market,b.lines.map(line=>line.sku));
  Object.assign(context, { market, prices });
  const lines = [],
    seen = new Set(),
    deliveryProfiles = new Set();
  for (const input of b.lines) {
    const sku = field(input?.sku, 'SKU', 80),
      quantity = input.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > maxQuantity || seen.has(sku))
      fail(400, 'Provide unique SKUs and valid quantities.');
    seen.add(sku);
    const product = await quoteProduct(db, sku, { ...context, quantity });
    if (product.stock < quantity) fail(409, 'Insufficient available stock for ' + sku + '.');
    deliveryProfiles.add(product.deliveryProfileId);
    const linePence = product.pricePence * quantity;
    lines.push({
      sku,
      quantity,
      name: product.name,
      pack: product.pack,
      ...(product.catalogue ? { productRevision: product.catalogue.skus[0].revision } : {}),
      unitPence: product.pricePence,
      taxBps: product.taxBps,
      linePence,
      taxPence: Math.round((linePence * product.taxBps) / (10000 + product.taxBps)),
    });
  }
  const subtotalPence = lines.reduce((n, line) => n + line.linePence, 0);
  const { shippingPence, shippingTaxPence } = await marketDeliveryCharge(
    db,
    market,
    b.delivery,
    subtotalPence,
    [...deliveryProfiles],
  );
  const totalPence = subtotalPence + shippingPence;
  if (totalPence > 2_000_000_000 || totalPence <= 0) fail(422, 'Order value outside supported range.');
  return {
    lines,
    context,
    currency: market.currency,
    returnsPolicy: market.returns.instructions ? market.returns : undefined,
    marketVersion: market.version,
    postcode,
    subtotalPence,
    shippingPence,
    totalPence,
    taxPence: lines.reduce((n, line) => n + line.taxPence, 0) + shippingTaxPence,
  };
}
export async function expireReservations(db) {
  const candidates = await db.all(
    "SELECT id FROM orders WHERE status='pending' AND expires_at<=? AND NOT EXISTS (SELECT 1 FROM provider_orders p WHERE p.order_id=orders.id) LIMIT 100",
    [now()],
  );
  for (const item of candidates)
    await db.transaction(async (tx) => {
      const changed = await tx.run(
        "UPDATE orders SET status='expired' WHERE id=? AND status='pending' AND expires_at<=? AND NOT EXISTS (SELECT 1 FROM provider_orders p WHERE p.order_id=orders.id)",
        [item.id, now()],
      );
      if (changed.changes) await releaseStock(tx, item.id);
    });
}
async function settle(db, orderId, captureRef, gateway) {
  return db.transaction(async (tx) => {
    const row = await rowById(tx, orderId);
    if (row.status !== 'pending') {
      const done = await tx.get("SELECT id FROM payment_ledger WHERE order_id=? AND kind='capture'", [
        row.id,
      ]);
      if (done) return view(tx, row);
      fail(409, 'Order can no longer accept payment.');
    }
    if (row.provider === 'local' && row.expires_at <= now()) fail(409, 'Reservation expired.');
    let state = 'paid';
    try {
      const context = await customerContext(tx,row);
      if (row.provider === 'local') {
        const market = await checkoutMarket(tx,row.territory,row.provider,gateway);
        if (!marketBuyerAllowed(market,context.professional)) fail(403,'Verified professional access is required in this market.');
      }
      await validateReservation(tx,row.id,context);
    } catch (error) {
      if (row.provider === 'local' || ![400, 403, 404, 409, 422].includes(error.statusCode)) throw error;
      // The provider already collected the money. Record it and stop dispatch until reviewed.
      state = 'paid_hold';
    }
    await tx.run(
      "INSERT INTO payment_ledger(id,order_id,kind,amount,provider,external_ref,reason,created_at) VALUES (?,?,'capture',?,?,?,'',?)",
      [id(), row.id, row.total, row.provider, row.provider + ':' + captureRef, now()],
    );
    await tx.run('UPDATE orders SET status=? WHERE id=?', [state, row.id]);
    await tx.run('UPDATE provider_orders SET capture_id=? WHERE order_id=?', [captureRef, row.id]);
    await notify(
      tx,
      row.email,
      'Order confirmed ' + row.reference,
      'We recorded payment of ' + formatMoney(row.total,row.currency) + ' for ' + row.reference + '.',
    );
    await audit(tx, 'payments', 'order.' + state, row.id);
    if (state === 'paid') await recordStaffDispatchNotice(tx, row);
    return view(tx, await rowById(tx, row.id));
  });
}

export default async function commerce(app) {
  const { db, gateway, settings } = app;
  const staff = (...roles) => ({ preHandler: app.requireStaff(...roles) });
  const orderToken = (oid) =>
    createHmac('sha256', settings.orderSecret)
      .update('guest-order:' + oid)
      .digest('base64url');
  async function access(req) {
    const row = await rowById(db, req.params.id);
    const bearer = String(req.headers['x-order-token'] || '');
    if (
      !(row.owner_id && row.owner_id === req.customer?.id) &&
      !(bearer && digest(bearer) === row.guest_hash)
    )
      fail(404, 'Order unavailable.');
    return row;
  }
  app.get('/checkout/methods', async req => {
    if (!req.query.territory) return { methods: gateway.methods };
    const market = await marketForTerritory(db,req.query.territory);
    return { methods: market?.state === 'open' ? marketPaymentMethods(market,gateway.methods) : [] };
  });
  function quoteSignature(q, uid, delivery, expiry) {
    const content = JSON.stringify([
      'checkout-v2',
      uid,
      delivery,
      q.context.territory,
      q.context.provider,
      q.currency,
      q.marketVersion,
      q.postcode,
      q.lines,
      q.shippingPence,
      q.taxPence,
      q.totalPence,
      expiry,
    ]);
    return createHmac('sha256', settings.orderSecret).update(content).digest('hex');
  }
  app.post('/checkout/quote', { schema: { body: quoteBody } }, async (req) => {
    const q = await quote(db, req.body ?? {}, req.customer, gateway);
    const { context, marketVersion, ...visible } = q;
    const expiry = Date.now() + 15 * 60_000;
    const signature = quoteSignature(q, req.customer?.id ?? null, req.body.delivery, expiry);
    return {
      quote: { ...visible, token: expiry + '.' + signature, expiresAt: new Date(expiry).toISOString() },
    };
  });
  app.post('/orders', { schema: { body: orderBody } }, async (req) => {
    const b = req.body ?? {},
      uid = req.customer?.id ?? null;
    const contact = {
      email: emailOf(b.email),
      name: field(b.name, 'name'),
      address: field(b.address, 'address', 350),
    };
    const key = field(b.idempotencyKey, 'checkout request key', 120);
    if (key.length < 16) fail(400, 'Use a unique checkout request key.');
    const requestKey = digest((uid || 'guest') + ':' + key);
    if (!Array.isArray(b.lines)) fail(400, 'Provide basket lines.');
    const fingerprint = digest(
      JSON.stringify([
        contact,
        uid,
        b.territory,
        b.postcode,
        b.delivery,
        b.provider,
        b.expectedTotalPence,
        b.lines.map((l) => [l?.sku, l?.quantity]),
      ]),
    );
    return db.transaction(async (tx) => {
      const previous = await tx.get('SELECT * FROM orders WHERE request_key=?', [requestKey]);
      if (previous) {
        if (previous.request_hash !== fingerprint) fail(409, 'Checkout request key was already used.');
        return { order: await view(tx, previous), accessToken: orderToken(previous.id) };
      }
      const q = await quote(tx, b, req.customer, gateway);
      if (q.totalPence !== b.expectedTotalPence) fail(409, 'The price changed. Review a fresh quote.');
      const parts = /^(\d{13})\.([a-f0-9]{64})$/.exec(b.quoteToken);
      if (
        !parts ||
        Number(parts[1]) <= Date.now() ||
        !timingSafeEqual(
          Buffer.from(parts[2]),
          Buffer.from(quoteSignature(q, uid, b.delivery, Number(parts[1]))),
        )
      ) {
        fail(409, 'The quote expired or its terms changed. Review a fresh quote.');
      }
      const oid = id(),
        ref = 'SM-' + randomBytes(7).toString('hex').toUpperCase();
      await tx.run(
        `INSERT INTO orders(id,reference,owner_id,guest_hash,request_key,request_hash,email,name,address,postcode,territory,delivery,provider,status,
        subtotal,shipping,tax,total,lines,expires_at,created_at,currency,returns_policy) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?,?,?,?,?,?)`,
        [
          oid,
          ref,
          uid,
          digest(orderToken(oid)),
          requestKey,
          fingerprint,
          contact.email,
          contact.name,
          contact.address,
          q.postcode,
          b.territory,
          b.delivery,
          b.provider,
          q.subtotalPence,
          q.shippingPence,
          q.taxPence,
          q.totalPence,
          JSON.stringify(q.lines),
          new Date(Date.now() + 20 * 60000).toISOString(),
          now(),
          q.currency,
          q.returnsPolicy ? JSON.stringify(q.returnsPolicy) : null,
        ],
      );
      for (const line of q.lines) await reserveStock(tx, oid, line.sku, line.quantity, q.context);
      return { order: await view(tx, await rowById(tx, oid)), accessToken: orderToken(oid) };
    });
  });
  app.get('/orders/:id', async (req) => ({ order: await view(db, await access(req)) }));
  app.get('/account/orders', async (req) => {
    if (!req.customer) fail(401, 'Sign in to see your orders.');
    return {
      orders: (
        await db.all('SELECT * FROM orders WHERE owner_id=? ORDER BY created_at DESC', [req.customer.id])
      ).map(orderInfo),
    };
  });
  app.post('/orders/track', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const b = req.body ?? {};
    const row = await db.get('SELECT * FROM orders WHERE reference=? AND email=?', [
      field(b.reference, 'order reference', 70).toUpperCase(),
      emailOf(b.email),
    ]);
    if (!row || row.postcode !== normalPostcode(b.postcode,row.territory)) fail(404, 'Order unavailable.');
    return { order: await view(db, row), accessToken: orderToken(row.id) };
  });
  app.post('/orders/:id/payment', async (req) => {
    const row = await access(req);
    if (row.status === 'paid') return { order: await view(db, row) };
    if (row.status !== 'pending' || row.expires_at <= now())
      fail(409, 'This order cannot accept a new payment.');
    if (row.provider === 'local') {
      const outcome = req.body?.outcome;
      if (outcome === 'declined') fail(402, 'Development payment declined. Retry with approval or cancel.');
      if (outcome === 'cancelled') {
        await db.transaction(async (tx) => {
          const changed = await tx.run(
            "UPDATE orders SET status='cancelled' WHERE id=? AND status='pending'",
            [row.id],
          );
          if (!changed.changes) fail(409, 'Order state changed.');
          await releaseStock(tx, row.id);
        });
        return { order: await view(db, await rowById(db, row.id)) };
      }
      if (outcome !== 'approved') fail(400, 'Choose a development payment outcome.');
      return { order: await settle(db, row.id, 'local-' + row.id, gateway) };
    }
    // A single caller opens the hosted checkout. Finance can recover a lost response.
    const linked = await db.transaction(async (tx) => {
      const fresh = await rowById(tx, row.id);
      if (fresh.status !== 'pending' || fresh.expires_at <= now()) fail(409, 'Reservation expired.');
      const market = await checkoutMarket(tx,fresh.territory,fresh.provider,gateway);
      const context = await customerContext(tx,fresh);
      if (!marketBuyerAllowed(market,context.professional)) fail(403,'Verified professional access is required in this market.');
      await validateReservation(tx,row.id,context);
      const inserted = await tx.run(
        "INSERT INTO provider_orders(order_id,external_id,approval_url) VALUES (?,?,'') ON CONFLICT(order_id) DO NOTHING",
        [row.id, 'setup-' + row.id],
      );
      return {
        ...(await tx.get('SELECT * FROM provider_orders WHERE order_id=?', [row.id])),
        created: Boolean(inserted.changes),
      };
    });
    if (linked.approval_url) return { order: orderInfo(row), approvalUrl: linked.approval_url };
    if (!linked.created)
      fail(
        409,
        'Payment setup is awaiting provider confirmation. Refresh the order or contact support with the order reference.',
      );
    const external = await gateway.create(row);
    if (!external.url || !external.externalId) fail(502, 'The provider did not supply a checkout link.');
    await db.run('UPDATE provider_orders SET external_id=?,approval_url=? WHERE order_id=?', [
      external.externalId,
      external.url,
      row.id,
    ]);
    return { order: orderInfo(row), approvalUrl: external.url };
  });
  async function confirm(row, allowCapture) {
    if (row.status !== 'pending') return view(db, row);
    const external = await db.get('SELECT * FROM provider_orders WHERE order_id=?', [row.id]);
    if (!external || external.external_id === 'setup-' + row.id)
      fail(409, 'Provider checkout is incomplete.');
    if (allowCapture)
      await db.transaction(async (tx) => validateReservation(tx, row.id, await customerContext(tx, row)));
    const outcome = await gateway.verify(row, external, allowCapture);
    if (!outcome) fail(409, 'Provider payment has not completed.');
    return recordOutcome(row, outcome);
  }
  async function recordOutcome(row, outcome) {
    if (!outcome.cancelled) return settle(db, row.id, outcome);
    return db.transaction(async (tx) => {
      const change = await tx.run("UPDATE orders SET status='cancelled' WHERE id=? AND status='pending'", [
        row.id,
      ]);
      if (change.changes) {
        await releaseStock(tx, row.id);
        await audit(tx, 'payments', 'payment.cancelled', row.id);
      }
      return view(tx, await rowById(tx, row.id));
    });
  }
  app.post('/orders/:id/payment/confirm', async (req) => ({ order: await confirm(await access(req), true) }));
  app.post('/admin/orders/:id/reconcile', staff('finance'), async (req) => {
    const row = await rowById(db, req.params.id);
    if (row.provider === 'local') fail(400, 'This order uses the local payment simulator.');
    if (req.body?.externalId) {
      const externalId = field(req.body.externalId, 'provider order reference', 160);
      const placeholder = 'setup-' + row.id;
      const link = await db.get('SELECT external_id FROM provider_orders WHERE order_id=?', [row.id]);
      if (!link || link.external_id !== placeholder || row.status !== 'pending')
        fail(409, 'This order already has a provider reference or has no open handoff.');
      // Read and validate the remote merchant order reference and amount before binding it.
      const result = await gateway.verify(row, { external_id: externalId }, false);
      const bound = await db.run(
        'UPDATE provider_orders SET external_id=? WHERE order_id=? AND external_id=?',
        [externalId, row.id, placeholder],
      );
      if (!bound.changes) fail(409, 'The handoff changed during review.');
      await audit(db, req.staff.id, 'payment.reference_recovered', row.id);
      return { order: result ? await recordOutcome(row, result) : await view(db, row) };
    }
    const order = await confirm(row, false);
    await audit(db, req.staff.id, 'payment.reconcile', row.id);
    return { order };
  });
  app.post('/webhooks/:provider', async (req) => {
    const external = await gateway.webhook(req.params.provider, req);
    const row =
      external &&
      (await db.get(
        'SELECT o.* FROM orders o JOIN provider_orders p ON o.id=p.order_id WHERE p.external_id=? AND o.provider=?',
        [external, req.params.provider],
      ));
    if (row && row.status === 'pending') {
      const link = await db.get('SELECT * FROM provider_orders WHERE order_id=?', [row.id]);
      const capture = await gateway.verify(row, link, false);
      if (capture) await recordOutcome(row, capture);
    }
    return { ok: true };
  });
  app.post('/orders/:id/return', async (req) => {
    const row = await access(req),
      reason = field(req.body?.reason, 'return reason', 500);
    await db.transaction(async (tx) => {
      const changed = await tx.run(
        "UPDATE orders SET status='return_requested',return_reason=? WHERE id=? AND tracking<>'' AND status IN ('dispatched','partially_refunded')",
        [reason, row.id],
      );
      if (!changed.changes) fail(409, 'This order is not available for return.');
      await audit(tx, req.customer?.id || 'customer', 'order.return_requested', row.id);
    });
    return { order: await view(db, await rowById(db, row.id)) };
  });
  app.get('/admin/orders', staff('warehouse', 'finance', 'support'), async (req) => {
    const { q, status } = req.query,
      limit = Number(req.query.limit ?? 100),
      offset = Number(req.query.offset ?? 0);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      fail(400, 'Invalid order page.');
    const filters = [],
      params = [];
    if (q) {
      const term = '%' + field(q, 'search term', 200).toLowerCase().replace(/[!%_]/g, '!$&') + '%';
      filters.push(
        "(LOWER(reference) LIKE ? ESCAPE '!' OR LOWER(email) LIKE ? ESCAPE '!' OR LOWER(name) LIKE ? ESCAPE '!')",
      );
      params.push(term, term, term);
    }
    if (status) {
      filters.push('status=?');
      params.push(field(status, 'order state', 60));
    }
    const source = ' FROM orders' + (filters.length ? ' WHERE ' + filters.join(' AND ') : '');
    const count = await db.get('SELECT COUNT(*) AS total' + source, params);
    const orders = await db.all('SELECT *' + source + ' ORDER BY created_at DESC,id LIMIT ? OFFSET ?', [
      ...params,
      limit,
      offset,
    ]);
    return { orders: orders.map(orderInfo), total: Number(count.total) };
  });
  app.get('/admin/orders/:id', staff('warehouse', 'finance', 'support'), async (req) => ({
    order: await staffView(db, await rowById(db, req.params.id)),
    ...(['admin','finance'].includes(req.staff.role) && {
      pendingRefunds: await db.all("SELECT id,amount,reason,external_id FROM refund_requests WHERE order_id=? AND state='pending' ORDER BY created_at,id", [req.params.id]),
    }),
  }));
  app.post('/admin/orders/:id/dispatch', staff('warehouse'), async (req) => {
    const b = req.body ?? {},
      carrier = field(b.carrier, 'carrier'),
      tracking = field(b.tracking, 'tracking reference');
    return db.transaction(async (tx) => {
      const row = await rowById(tx, req.params.id);
      const previous = await tx.all('SELECT * FROM shipments WHERE order_id=?', [row.id]);
      const suppliedKey = req.headers['idempotency-key'] || b.idempotencyKey || carrier + ':' + tracking;
      const shipmentId = digest(row.id + ':' + suppliedKey);
      const already = previous.find((s) => s.id === shipmentId);
      if (already) {
        if (
          already.carrier !== carrier ||
          already.tracking !== tracking ||
          (b.lines && JSON.stringify(b.lines) !== already.lines)
        )
          fail(409, 'Shipment key already used.');
        return { order: await view(tx, row) };
      }
      if (!['paid', 'partially_refunded'].includes(row.status))
        fail(409, 'Dispatch requires captured payment.');
      const remaining = new Map(JSON.parse(row.lines).map((line) => [line.sku, line.quantity]));
      for (const sent of previous.flatMap((s) => JSON.parse(s.lines)))
        remaining.set(sent.sku, remaining.get(sent.sku) - sent.quantity);
      const lines =
        b.lines ?? [...remaining].filter(([, qty]) => qty > 0).map(([sku, quantity]) => ({ sku, quantity }));
      if (!Array.isArray(lines) || !lines.length) fail(409, 'There are no lines to dispatch.');
      for (const line of lines) {
        if (
          !Number.isInteger(line.quantity) ||
          line.quantity <= 0 ||
          (remaining.get(line.sku) || 0) < line.quantity
        )
          fail(409, 'Invalid shipment quantity.');
        remaining.set(line.sku, remaining.get(line.sku) - line.quantity);
      }
      const context = await customerContext(tx, row);
      for (const line of lines) await quoteProduct(tx, line.sku, context);
      const lots = await dispatchStock(tx, row.id, lines, context);
      await tx.run(
        'INSERT INTO shipments(id,order_id,lines,carrier,tracking,created_at,lots) VALUES (?,?,?,?,?,?,?)',
        [shipmentId, row.id, JSON.stringify(lines), carrier, tracking, now(), JSON.stringify(lots)],
      );
      const state = [...remaining.values()].every((q) => q === 0) ? 'dispatched' : row.status;
      await tx.run('UPDATE orders SET status=?,carrier=?,tracking=? WHERE id=?', [
        state,
        carrier,
        tracking,
        row.id,
      ]);
      await notify(tx, row.email, 'Shipment for ' + row.reference, carrier + ' tracking: ' + tracking);
      await audit(tx, req.staff.id, 'order.dispatch', row.id);
      return { order: await view(tx, await rowById(tx, row.id)) };
    });
  });
  app.post('/admin/orders/:id/receive-return', staff('warehouse'), async (req) =>
    db.transaction(async (tx) => {
      const row = await rowById(tx, req.params.id);
      if (!row.return_reason) fail(409, 'A return request is required.');
      const b = req.body ?? {};
      const lotId = b.lotId ? field(b.lotId, 'lot identifier', 100) : '';
      const sku = field(b.sku, 'SKU', 80),
        key = digest(
          row.id +
            ':' +
            (req.headers['idempotency-key'] || b.idempotencyKey || JSON.stringify([sku, b.quantity, lotId])),
        );
      const receipt = await tx.get('SELECT * FROM return_receipts WHERE id=?', [key]);
      if (receipt) {
        if (receipt.sku !== sku || receipt.quantity !== b.quantity || receipt.lot_id !== lotId)
          fail(409, 'Return receipt key already used.');
        return { order: await view(tx, row) };
      }
      await quarantineReturn(tx, row.id, sku, b.quantity, req.staff.id, lotId || undefined);
      await tx.run(
        'INSERT INTO return_receipts(id,order_id,sku,quantity,lot_id,created_at) VALUES (?,?,?,?,?,?)',
        [key, row.id, sku, b.quantity, lotId, now()],
      );
      await audit(tx, req.staff.id, 'return.quarantine', row.id);
      return { order: await view(tx, row) };
    }),
  );
  app.post('/admin/orders/:id/refund', staff('finance'), async (req) => {
    const b = req.body ?? {},
      amount = b.amountPence,
      reason = field(b.reason, 'refund reason', 500);
    if (!Number.isInteger(amount) || amount <= 0) fail(400, 'Enter a positive refund amount in pence.');
    const row = await rowById(db, req.params.id);
    const key = digest(
      row.id + ':' + (req.headers['idempotency-key'] || b.idempotencyKey || JSON.stringify([amount, reason])),
    ).slice(0, 32);
    const request = await db.transaction(async (tx) => {
      const old = await tx.get('SELECT * FROM refund_requests WHERE id=?', [key]);
      if (old) {
        if (old.amount !== amount || old.reason !== reason) fail(409, 'Refund request key already used.');
        return old;
      }
      const fresh = await rowById(tx, row.id);
      if (
        !['paid', 'paid_hold', 'dispatched', 'partially_refunded', 'return_requested'].includes(fresh.status)
      )
        fail(409, 'Refund requires captured funds.');
      const other = await tx.get(
        "SELECT COALESCE(SUM(amount),0) AS total FROM refund_requests WHERE order_id=? AND state='pending'",
        [row.id],
      );
      if (amount + fresh.refunded + Number(other.total) > fresh.total)
        fail(409, 'Refund exceeds remaining captured funds.');
      await tx.run(
        'INSERT INTO refund_requests(id,order_id,amount,reason,actor,created_at) VALUES (?,?,?,?,?,?)',
        [key, row.id, amount, reason, req.staff.id, now()],
      );
      await audit(tx, req.staff.id, 'refund.requested', row.id, reason);
      return { ...(await tx.get('SELECT * FROM refund_requests WHERE id=?', [key])), newlyCreated: true };
    });
    return processRefund(row, request, req.staff.id);
  });
  app.post('/admin/finance/refunds/:id/reconcile', staff('finance'), async (req) => {
    const request = await db.get('SELECT * FROM refund_requests WHERE id=?', [req.params.id]);
    if (!request) fail(404, 'Refund request unavailable.');
    if (!request.external_id && req.body?.externalId) {
      request.external_id = field(req.body.externalId, 'provider refund reference', 160);
      request.recoverReference = true;
    }
    return processRefund(await rowById(db, request.order_id), request, req.staff.id);
  });
  async function processRefund(row, request, actor) {
    const { id: key, amount, reason } = request;
    if (request.state === 'complete') return { order: await view(db, await rowById(db, row.id)) };
    if (request.state === 'failed') fail(409, 'The provider declined this refund.');
    let reference = 'local-refund-' + key;
    if (row.provider !== 'local') {
      if (!request.newlyCreated && !request.external_id)
        fail(409, 'Supply the provider refund reference to check an interrupted submission.');
      const provider = await db.get('SELECT * FROM provider_orders WHERE order_id=?', [row.id]);
      const result = await gateway.refund(row, provider, request);
      if (result.failed) {
        await db.transaction(async (tx) => {
          const changed = await tx.run(
            "UPDATE refund_requests SET state='failed',external_id=? WHERE id=? AND state='pending'",
            [result.id, key],
          );
          if (changed.changes) await audit(tx, actor, 'refund.failed', row.id, reason);
        });
        fail(409, 'The provider declined this refund.');
      }
      await db.run('UPDATE refund_requests SET external_id=? WHERE id=?', [result.id, key]);
      if (!result.done) {
        await recordStaffRefundNotice(db, key);
        return { pending: true, order: await view(db, row) };
      }
      reference = result.id;
    }
    return db.transaction(async (tx) => {
      const changed = await tx.run(
        "UPDATE refund_requests SET state='complete',external_id=? WHERE id=? AND state='pending'",
        [reference, key],
      );
      if (changed.changes) {
        const fresh = await rowById(tx, row.id),
          sum = fresh.refunded + amount;
        if (sum > fresh.total) fail(409, 'Refund exceeds capture.');
        const state =
          sum === fresh.total
            ? 'refunded'
            : fresh.status === 'paid_hold'
              ? 'paid_hold'
              : 'partially_refunded';
        await tx.run('UPDATE orders SET refunded=?,status=? WHERE id=?', [sum, state, row.id]);
        if (sum === fresh.total) await releaseStock(tx, row.id);
        await tx.run(
          "INSERT INTO payment_ledger (id,order_id,kind,amount,provider,external_ref,reason,created_at) VALUES (?,?,'refund',?,?,?,?,?)",
          [id(), row.id, amount, row.provider, row.provider + ':' + reference, reason, now()],
        );
        await notify(
          tx,
          row.email,
          'Refund recorded ' + row.reference,
          'Credit of ' + formatMoney(amount,row.currency) + '. Reason: ' + reason,
        );
        await audit(tx, actor, 'order.refund', row.id, reason);
      }
      return { order: await view(tx, await rowById(tx, row.id)) };
    });
  }
  async function ledger() {
    return db.all(
      'SELECT l.*,o.reference,o.currency FROM payment_ledger l JOIN orders o ON o.id=l.order_id ORDER BY l.created_at DESC',
    );
  }
  app.get('/admin/finance', staff('finance'), async () => ({
    entries: await ledger(),
    exceptions: await db.all(
      "SELECT p.order_id,p.external_id,o.reference,o.expires_at FROM provider_orders p JOIN orders o ON o.id=p.order_id WHERE o.status='pending' AND o.expires_at<?",
      [now()],
    ),
    pendingRefunds: await db.all(`SELECT r.id,r.order_id,r.amount,r.reason,r.external_id,o.reference,o.currency
      FROM refund_requests r JOIN orders o ON o.id=r.order_id WHERE r.state='pending' ORDER BY r.created_at,r.id`),
  }));
  app.get('/admin/finance/export', staff('finance'), async (req, reply) => {
    const keys = ['reference', 'kind', 'amount', 'provider', 'external_ref', 'created_at', 'currency'];
    return reply
      .header('Content-Disposition', 'attachment; filename="silver-medical-payments.csv"')
      .type('text/csv; charset=utf-8')
      .send(csv([keys, ...(await ledger()).map((e) => keys.map((k) => e[k]))]));
  });
  app.post('/admin/finance/reconcile', staff('finance'), async (req) => {
    const rows = req.body?.rows;
    const scope = req.body?.scope;
    if (!Array.isArray(rows) || (!scope && !rows.length) || rows.length > 5000)
      fail(400, 'Supply up to 5000 statement rows.');
    let start, end;
    if (scope) {
      const dates = [scope.from, scope.to].map((day) => {
        if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) fail(400, 'Use UTC dates YYYY-MM-DD.');
        const date = new Date(day + 'T00:00:00.000Z');
        if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day)
          fail(400, 'Invalid statement date.');
        return date;
      });
      if (!['local', 'revolut', 'paypal'].includes(scope.provider) || dates[1] < dates[0])
        fail(400, 'Check the statement scope.');
      start = dates[0].toISOString();
      end = new Date(dates[1].getTime() + 86400000).toISOString();
    }
    const statements = rows.map((row) => {
      let externalRef = field(row?.externalRef, 'provider reference', 220);
      if (scope && !externalRef.startsWith(scope.provider + ':'))
        externalRef = scope.provider + ':' + externalRef;
      if (
        !['capture', 'refund'].includes(row.kind) ||
        !Number.isSafeInteger(row.amountPence) ||
        row.amountPence <= 0
      )
        fail(400, 'Check statement type and positive amount in minor units.');
      const currency = row.currency ?? 'GBP';
      if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) fail(400, 'Check the statement currency code.');
      return { externalRef, kind: row.kind, amountPence: row.amountPence, currency };
    });
    return db.transaction(async (tx) => {
      let entries = [];
      if (scope) {
        entries = await tx.all(
          'SELECT l.external_ref,l.kind,l.amount,o.currency FROM payment_ledger l JOIN orders o ON o.id=l.order_id WHERE l.provider=? AND l.created_at>=? AND l.created_at<?',
          [scope.provider, start, end],
        );
      } else {
        const refs = [...new Set(statements.map((s) => s.externalRef))];
        for (let i = 0; i < refs.length; i += 400) {
          const batch = refs.slice(i, i + 400);
          entries.push(
            ...(await tx.all(
              'SELECT l.external_ref,l.kind,l.amount,o.currency FROM payment_ledger l JOIN orders o ON o.id=l.order_id WHERE l.external_ref IN (' +
                batch.map(() => '?').join(',') +
                ')',
              batch,
            )),
          );
        }
      }
      const records = new Map(entries.map((entry) => [entry.external_ref, entry]));
      const frequencies = new Map();
      for (const { externalRef } of statements)
        frequencies.set(externalRef, 1 + (frequencies.get(externalRef) || 0));
      let matched = 0;
      const exceptions = [];
      for (const row of statements) {
        const entry = records.get(row.externalRef);
        let detail;
        if (frequencies.get(row.externalRef) > 1) detail = 'Duplicate statement reference';
        else if (!entry) detail = 'No matching ledger entry';
        else if (entry.kind !== row.kind || entry.amount !== row.amountPence)
          detail = 'Type or amount differs from the ledger';
        else if (entry.currency !== row.currency) detail = 'Currency differs from the ledger';
        if (detail) exceptions.push({ externalRef: row.externalRef, detail });
        else matched++;
      }
      if (scope)
        for (const entry of entries) {
          if (!frequencies.has(entry.external_ref))
            exceptions.push({
              externalRef: entry.external_ref,
              detail: 'Ledger entry missing from the complete statement',
            });
        }
      await audit(
        tx,
        req.staff.id,
        'finance.statement_compared',
        matched + ' matched, ' + exceptions.length + ' exceptions',
      );
      return { matched, exceptions };
    });
  });
  app.get('/orders/:id/documents', async (req) => {
    const row = await access(req);
    const entries = await db.all(
      'SELECT id,kind,amount,external_ref,created_at FROM payment_ledger WHERE order_id=? ORDER BY created_at',
      [row.id],
    );
    return {
      order: orderInfo(row),
      documents: entries.map((e) => ({
        ...e,
        type: e.kind === 'capture' ? 'receipt' : 'credit-note',
        number: (e.kind === 'capture' ? 'INV-' : 'CN-') + e.id,
      })),
    };
  });
}
