import { getCountry } from './countries.mjs';
import { quoteProduct } from './catalogue/products.mjs';
import { compatibleDeliveryServices } from './delivery-profiles.mjs';
import { audit, fail, field, now } from './util.mjs';

const legacyMarkets = [
  { id: 'uk-gb', territory: 'GB', slug: 'great-britain', name: 'Great Britain' },
  { id: 'uk-ni', territory: 'NI', slug: 'northern-ireland', name: 'Northern Ireland' },
];
const serviceNames = { standard: 'Standard', express: 'Express' };
const marketStates = ['draft', 'open', 'paused'];
const buyerPolicies = ['public', 'professional'];
const providerCodes = ['local', 'paypal', 'revolut'];
const maxAmount = 2_000_000_000;
const maxVersion = 2147483646;
const defaultReturns = { instructions: '', days: null };
const emptyDelivery = Object.entries(serviceNames).map(([service, label]) => ({
  service, label, enabled: false, feePence: null, freeThresholdPence: null, vatBps: null,
}));

export async function initMarkets(db) {
  await db.transaction(async (tx) => {
    await tx.run(`CREATE TABLE IF NOT EXISTS commerce_markets (
      id TEXT PRIMARY KEY, territory TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE,
      country_code TEXT NOT NULL REFERENCES workspace_countries(code),
      name TEXT NOT NULL, currency TEXT NOT NULL, locale TEXT NOT NULL, state TEXT NOT NULL
        CHECK(state IN ('draft','open','paused')),
      managed INTEGER NOT NULL DEFAULT 1 CHECK(managed IN (0,1)),
      pricing_mode TEXT NOT NULL CHECK(pricing_mode IN ('catalogue','price-list')), price_list_name TEXT NOT NULL DEFAULT '',
      tax_bps INTEGER CHECK(tax_bps BETWEEN 0 AND 10000),
      buyer_policy TEXT NOT NULL DEFAULT 'public' CHECK(buyer_policy IN ('public','professional')),
      payment_methods TEXT NOT NULL DEFAULT '[]', delivery TEXT NOT NULL, returns_policy TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL
    )`);
    await tx.run(`CREATE UNIQUE INDEX IF NOT EXISTS commerce_market_country
      ON commerce_markets(country_code) WHERE country_code<>'GB'`);
    await tx.run(`CREATE TABLE IF NOT EXISTS commerce_market_revisions (
      market_id TEXT NOT NULL REFERENCES commerce_markets(id), version INTEGER NOT NULL,
      actor TEXT NOT NULL, reason TEXT NOT NULL, previous_state TEXT NOT NULL, current_state TEXT NOT NULL,
      created_at TEXT NOT NULL, PRIMARY KEY(market_id,version)
    )`);
    await tx.run(`CREATE TABLE IF NOT EXISTS commerce_market_prices (
      market_id TEXT NOT NULL REFERENCES commerce_markets(id), sku TEXT NOT NULL REFERENCES catalog_products(sku),
      currency TEXT NOT NULL, price_minor INTEGER CHECK(price_minor BETWEEN 0 AND 2000000000),
      version INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(market_id,sku)
    )`);
    await tx.run('CREATE INDEX IF NOT EXISTS commerce_market_prices_sku ON commerce_market_prices(sku,market_id)');
    await tx.run(`CREATE TABLE IF NOT EXISTS commerce_market_price_revisions (
      market_id TEXT NOT NULL REFERENCES commerce_markets(id), sku TEXT NOT NULL REFERENCES catalog_products(sku),
      version INTEGER NOT NULL, currency TEXT NOT NULL, previous_minor INTEGER, price_minor INTEGER,
      actor TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(market_id,sku,version)
    )`);
    for (const market of legacyMarkets) {
      await tx.run(`INSERT INTO commerce_markets(id,territory,slug,country_code,name,currency,locale,state,managed,
        pricing_mode,price_list_name,delivery,returns_policy,updated_at)
        VALUES (?,?,?,'GB',?,'GBP','en-GB','open',0,'catalogue','Catalogue prices',?,?,?)
        ON CONFLICT(id) DO NOTHING`, [
        market.id, market.territory, market.slug, market.name,
        JSON.stringify(emptyDelivery), JSON.stringify(defaultReturns), now(),
      ]);
    }
  });
}

function legacyDeliveryProjection(row) {
  return {
    service: row.service, label: serviceNames[row.service], enabled: Boolean(row.enabled),
    feePence: row.fee_pence, freeThresholdPence: row.free_threshold_pence, vatBps: row.vat_bps,
  };
}

function marketProjection(row, legacyDelivery) {
  const legacy = legacyMarkets.some((market) => market.id === row.id);
  return {
    id: row.id, territory: row.territory, slug: row.slug, countryCode: row.country_code,
    name: row.name, currency: row.currency, locale: row.locale,
    currencyDigits: new Intl.NumberFormat(row.locale, { style: 'currency', currency: row.currency })
      .resolvedOptions().maximumFractionDigits,
    state: row.state, managed: Boolean(row.managed), legacy,
    pricingMode: row.pricing_mode, priceListName: row.price_list_name, taxBps: row.tax_bps,
    buyerPolicy: row.buyer_policy, paymentMethods: JSON.parse(row.payment_methods),
    delivery: legacy ? legacyDelivery : JSON.parse(row.delivery), returns: JSON.parse(row.returns_policy),
    version: row.version, updatedAt: row.updated_at,
  };
}

async function projectMarket(db, row) {
  if (!row) return null;
  if (!legacyMarkets.some((market) => market.id === row.id)) return marketProjection(row);
  const rates = await db.all('SELECT * FROM delivery_rates WHERE territory=? ORDER BY service DESC', [row.territory]);
  return marketProjection(row, rates.map(legacyDeliveryProjection));
}

export async function marketForTerritory(db, territory = 'GB') {
  if (typeof territory !== 'string' || territory.length > 64 ||
      (!['GB', 'NI'].includes(territory) && !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(territory))) return null;
  return projectMarket(db, await db.get('SELECT * FROM commerce_markets WHERE territory=?', [territory]));
}

export function marketPaymentMethods(market, gatewayMethods = []) {
  const methods = market.legacy && !market.managed ? gatewayMethods : market.paymentMethods;
  return methods.filter((method) => gatewayMethods.includes(method) && (market.currency === 'GBP' || method === 'local'));
}

export function marketBuyerAllowed(market, professional = false) {
  return market.buyerPolicy === 'public' || Boolean(professional);
}

export async function marketPrices(db, market, skus) {
  if (Array.isArray(skus) && skus.length === 0) return new Map();
  const filter = skus ? ' AND sku IN (' + skus.map(() => '?').join(',') + ')' : '';
  const rows = await db.all(`SELECT sku,price_minor FROM commerce_market_prices
    WHERE market_id=? AND currency=? AND price_minor IS NOT NULL${filter}`, [
    market.id, market.currency, ...(skus ?? []),
  ]);
  return new Map(rows.map((row) => [row.sku, row.price_minor]));
}

export async function marketDeliveryOptions(_db, market) {
  return market.delivery.filter((rate) => rate.enabled && rate.feePence !== null && rate.vatBps !== null);
}

export async function marketDeliveryCharge(db, market, service, subtotalPence, deliveryProfiles) {
  if (!Number.isSafeInteger(subtotalPence) || subtotalPence < 0) fail(422, 'Invalid goods subtotal.');
  const rate = (await marketDeliveryOptions(db, market)).find((option) => option.service === service);
  if (!rate) fail(422, 'This delivery service is unavailable for the destination.');
  if (deliveryProfiles && !(await compatibleDeliveryServices(db,deliveryProfiles)).includes(service))
    fail(422, 'This delivery service is unavailable for one or more products in the basket.');
  const shippingPence = rate.freeThresholdPence !== null && subtotalPence >= rate.freeThresholdPence ? 0 : rate.feePence;
  return {
    shippingPence,
    shippingTaxPence: Math.round(shippingPence * rate.vatBps / (10000 + rate.vatBps)),
  };
}

function checkInteger(value, maximum, label, nullable = false) {
  if (nullable && value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(400, 'Enter a valid ' + label + '.');
  return value;
}

function optionalText(value, label, maximum) {
  if (value === undefined || value === null || value === '') return '';
  return field(value, label, maximum);
}

function validCurrency(value, country) {
  const currency = field(value, 'currency code', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency) || !country?.currencies.some((item) => item.code === currency))
    fail(400, 'Choose a currency from the selected country record.');
  return currency;
}

function validLocale(value) {
  try {
    return Intl.getCanonicalLocales(field(value, 'market locale', 40))[0];
  } catch {
    fail(400, 'Enter a valid market locale, such as en-GB.');
  }
}

function validDelivery(rates) {
  if (!Array.isArray(rates) || rates.length > 2) fail(400, 'Enter valid delivery services.');
  const byService = new Map();
  for (const rate of rates) {
    if (!rate || !Object.hasOwn(serviceNames, rate.service) || byService.has(rate.service) || typeof rate.enabled !== 'boolean')
      fail(400, 'Choose each supported delivery service once.');
    const feePence = checkInteger(rate.feePence ?? null, maxAmount, 'delivery fee', true);
    const vatBps = checkInteger(rate.vatBps ?? null, 10000, 'delivery VAT rate', true);
    const freeThresholdPence = checkInteger(rate.freeThresholdPence ?? null, maxAmount, 'free delivery threshold', true);
    if (rate.enabled && (feePence === null || vatBps === null)) fail(400, 'Enabled services need a delivery fee and VAT rate.');
    byService.set(rate.service, {
      service: rate.service, label: serviceNames[rate.service], enabled: rate.enabled, feePence, freeThresholdPence, vatBps,
    });
  }
  return emptyDelivery.map((rate) => byService.get(rate.service) ?? rate);
}

function validateMarket(body, current, country) {
  const name = field(body.name, 'market name', 120);
  const currency = current.legacy ? 'GBP' : validCurrency(body.currency, country);
  if (current.legacy && body.currency !== 'GBP') fail(400, 'Great Britain and Northern Ireland use GBP.');
  const locale = validLocale(body.locale);
  if (!['catalogue', 'price-list'].includes(body.pricingMode) || (!current.legacy && body.pricingMode !== 'price-list'))
    fail(400, 'This market needs an explicit price list.');
  if (!buyerPolicies.includes(body.buyerPolicy)) fail(400, 'Choose a buyer policy.');
  if (!Array.isArray(body.paymentMethods) || body.paymentMethods.some((method) => !providerCodes.includes(method)))
    fail(400, 'Choose valid payment methods.');
  const returns = body.returns ?? {};
  return {
    name, currency, locale, pricingMode: body.pricingMode,
    priceListName: optionalText(body.priceListName, 'price list name', 120),
    taxBps: checkInteger(body.taxBps ?? null, 10000, 'default VAT rate', true), buyerPolicy: body.buyerPolicy,
    paymentMethods: [...new Set(body.paymentMethods)],
    delivery: current.legacy ? current.delivery : validDelivery(body.delivery ?? []),
    returns: {
      instructions: optionalText(returns.instructions, 'returns instructions', 3000),
      days: checkInteger(returns.days ?? null, 730, 'return window', true),
    },
  };
}

async function marketById(db, id, required = true) {
  const market = await projectMarket(db, await db.get('SELECT * FROM commerce_markets WHERE id=?', [id]));
  if (!market && required) fail(404, 'Market unavailable.');
  return market;
}

async function projectMarkets(db, includeDelivery = true) {
  const [records, rates] = await Promise.all([
    db.all(`SELECT * FROM commerce_markets
      ORDER BY CASE id WHEN 'uk-gb' THEN 0 WHEN 'uk-ni' THEN 1 ELSE 2 END,LOWER(name),id`),
    includeDelivery ? db.all('SELECT * FROM delivery_rates ORDER BY service DESC') : [],
  ]);
  return records.map((row) =>
    marketProjection(row, rates.filter((rate) => rate.territory === row.territory).map(legacyDeliveryProjection)));
}

function check(key, label, ready, update) {
  return { key, label, ready, message: ready ? 'Configured' : update };
}

async function openingReadiness(db, market, availableMethods) {
  const needsPriceList = market.pricingMode === 'price-list';
  const priceExists = needsPriceList && await db.get(`SELECT 1 AS ready FROM commerce_market_prices
    WHERE market_id=? AND currency=? AND price_minor IS NOT NULL LIMIT 1`, [market.id, market.currency]);
  const checks = [
    check('pricing', 'Pricing', !needsPriceList || Boolean(market.priceListName && priceExists),
      'Name the price list and add at least one product price.'),
    check('tax', 'Product VAT', market.legacy || market.taxBps !== null, 'Set the default product VAT rate.'),
    check('delivery', 'Delivery', (await marketDeliveryOptions(db, market)).length > 0, 'Enable a priced delivery service.'),
    check('returns', 'Returns', market.legacy || Boolean(market.returns.instructions && market.returns.days !== null),
      'Add returns instructions and a returns window.'),
    check('payment', 'Payments', marketPaymentMethods(market, availableMethods).length > 0,
      'Choose a payment method configured for this currency.'),
  ];
  return { ready: checks.every((item) => item.ready), checks };
}

async function saveMarketRevision(tx, actor, action, reason, previous, market) {
  await tx.run(`INSERT INTO commerce_market_revisions(market_id,version,actor,reason,previous_state,current_state,created_at)
    VALUES (?,?,?,?,?,?,?)`, [
    market.id, market.version, actor, reason, JSON.stringify(previous), JSON.stringify(market), now(),
  ]);
  await audit(tx, actor, action, market.id, reason);
}

function marketOption(market) {
  const { id, territory, slug, countryCode, name, currency, currencyDigits, locale, state, pricingMode, legacy } = market;
  return { id, territory, slug, countryCode, name, currency, currencyDigits, locale, state, pricingMode, legacy };
}

function compareVersion(actual, submitted, label) {
  if (actual !== submitted) fail(409, label + ' changed. Reload before saving again.');
}

async function productBySku(db, value) {
  const sku = field(value, 'SKU', 80);
  const product = await db.get('SELECT * FROM catalog_products WHERE sku=?', [sku]);
  if (!product) fail(404, 'Product unavailable.');
  return product;
}

function productMarketPrice(market, row) {
  return {
    marketId: market.id, marketName: market.name, territory: market.territory,
    currency: market.currency, currencyDigits: market.currencyDigits, state: market.state,
    pricePence: row?.currency === market.currency ? row.price_minor : null, version: row?.version ?? 0,
  };
}

async function createMarket(db, body, actor, availableMethods) {
  const code = field(body.countryCode, 'country code', 2).toUpperCase();
  if (code === 'GB') fail(409, 'Use the existing Great Britain or Northern Ireland market.');
  const country = await getCountry(db, code);
  if (!country) fail(400, 'Select a country from Country Data.');
  const name = field(body.name || country.name, 'market name', 120);
  const slug = field(body.slug || country.slug, 'market slug', 64).toLowerCase();
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug) || ['gb', 'ni'].includes(slug)) {
    fail(400, 'Use letters, digits, and hyphens for the market slug.');
  }
  const currency = validCurrency(body.currency || country.currencies[0]?.code, country);
  const marketId = 'country-' + code.toLowerCase();
  const locale = validLocale(body.locale || 'en-' + code);
  const reason = optionalText(body.reason, 'creation reason', 500) || 'Created draft market for ' + country.name;
  return db.transaction(async (tx) => {
    const created = await tx.run(`INSERT INTO commerce_markets(id,territory,slug,country_code,name,currency,
      locale,state,pricing_mode,price_list_name,delivery,returns_policy,updated_at)
      VALUES (?,?,?,?,?,?,?,'draft','price-list',?,?,?,?) ON CONFLICT DO NOTHING`, [
      marketId, slug, slug, code, name, currency, locale, name + ' price list',
      JSON.stringify(emptyDelivery), JSON.stringify(defaultReturns), now(),
    ]);
    if (!created.changes) fail(409, 'A market already uses this country or slug.');
    const market = await marketById(tx, marketId);
    await saveMarketRevision(tx, actor, 'market.created', reason, null, market);
    return { market, readiness: await openingReadiness(tx, market, availableMethods), availablePaymentMethods: availableMethods };
  });
}

async function checkProductApproval(db, product, market) {
  if (product.status !== 'approved' || !JSON.parse(product.territories).includes(market.territory)) return false;
  const data = await db.get('SELECT sku FROM catalog_product_data WHERE sku=?', [product.sku]);
  if (!data) return true;
  const today = now().slice(0, 10);
  return Boolean(await db.get(`SELECT 1 AS ready FROM catalog_public_scopes
    WHERE sku=? AND territory=? AND valid_through>=? LIMIT 1`, [product.sku, market.territory, today]));
}

async function previewMarket(db, market, query, availableMethods) {
  const quantity = checkInteger(Number(query.quantity ?? 1), 999, 'quantity');
  if (quantity < 1) fail(400, 'Enter a quantity from 1 to 999.');
  const buyer = query.buyer ?? 'public';
  if (!buyerPolicies.includes(buyer)) fail(400, 'Choose a buyer type.');
  const marketRates = await marketDeliveryOptions(db,market);
  const provider = query.provider || marketPaymentMethods(market, availableMethods)[0] || '';
  const issues = [];
  if (!marketBuyerAllowed(market, buyer === 'professional')) issues.push('This market requires a verified professional buyer.');
  if (!marketPaymentMethods(market, availableMethods).includes(provider)) {
    issues.push('The selected payment method is unavailable for this market.');
  }
  let product = null;
  let subtotalPence = null;
  let goodsTax = null;
  let services = marketRates;
  if (query.sku) {
    const row = await productBySku(db, query.sku);
    const allowed = await compatibleDeliveryServices(db,[row.delivery_profile_id]);
    services = marketRates.filter(rate=>allowed.includes(rate.service));
    const overrides = await marketPrices(db, market, [row.sku]);
    let pricePence = overrides.get(row.sku) ?? (market.legacy && market.pricingMode === 'catalogue' ? row.price_pence : null);
    const approvedForMarket = await checkProductApproval(db, row, market);
    if (!approvedForMarket) issues.push('This product has no current listing approval for the selected market.');
    if (row.professional && buyer !== 'professional') issues.push('This product is restricted to eligible professional buyers.');
    if (row.required_entitlement && buyer === 'professional') issues.push('The buyer must also hold entitlement ' + row.required_entitlement + '.');
    if (provider && !JSON.parse(row.providers).includes(provider)) issues.push('The product is unavailable for the selected payment method.');
    if (pricePence === null) issues.push('This SKU needs a price in the market currency.');
    if (!issues.length) {
      try {
        const quote = await quoteProduct(db, row.sku, {
          territory: market.territory, professional: buyer === 'professional', provider, quantity, market, prices: overrides,
        });
        pricePence = quote.pricePence;
        if (quote.stock < quantity) issues.push('Insufficient stock for this quantity.');
      } catch (error) {
        if (!Number.isInteger(error.statusCode) || error.statusCode >= 500) throw error;
        issues.push(error.message);
      }
    }
    product = { sku: row.sku, name: row.name, status: row.status, approvedForMarket, pricePence };
    if (pricePence !== null) {
      const vat = market.taxBps ?? row.tax_bps;
      subtotalPence = pricePence * quantity;
      goodsTax = Math.round(subtotalPence * vat / (10000 + vat));
    }
  } else {
    issues.push('Choose a product to preview pricing and eligibility.');
  }
  const service = query.service || services[0]?.service || 'standard';
  let delivery = null;
  if (!services.some((rate) => rate.service === service)) issues.push('The selected delivery service is unavailable for this product and market.');
  else if (subtotalPence !== null) delivery = await marketDeliveryCharge(db, market, service, subtotalPence);
  const totalPence = delivery && subtotalPence + delivery.shippingPence;
  if (totalPence !== null && (totalPence > maxAmount || totalPence <= 0)) issues.push('Order value is outside the supported range.');
  return {
    product, quantity, buyer, provider, service, eligibleServices: services.map(rate=>rate.service),
    issues, canCheckout: !issues.length, subtotalPence,
    shippingPence: delivery?.shippingPence ?? null,
    taxPence: delivery ? goodsTax + delivery.shippingTaxPence : null,
    totalPence,
  };
}

export default async function marketRoutes(app) {
  const db = app.db;
  const availablePaymentMethods = app.gateway.methods;
  const admin = { preHandler: app.requireStaff('admin') };
  const catalogue = { preHandler: app.requireStaff('catalogue') };
  app.get('/markets', async () => ({
    items: await db.all("SELECT territory,name,currency FROM commerce_markets WHERE state='open' ORDER BY LOWER(name),id"),
  }));
  app.get('/admin/markets', admin, async () => ({
    markets: await projectMarkets(db), availablePaymentMethods,
  }));
  app.get('/admin/markets/options', catalogue, async () => ({
    markets: (await projectMarkets(db, false)).map(marketOption),
  }));
  app.post('/admin/markets', admin, async (req, reply) =>
    reply.code(201).send(await createMarket(db, req.body ?? {}, req.staff.id, availablePaymentMethods)));
  app.get('/admin/markets/:id', admin, async (req) => db.transaction(async (tx) => {
    const market = await marketById(tx, req.params.id);
    return { market, readiness: await openingReadiness(tx, market, availablePaymentMethods), availablePaymentMethods };
  }));
  app.put('/admin/markets/:id', admin, async (req) => {
    const body = req.body ?? {};
    const version = checkInteger(body.version, maxVersion, 'market version');
    const reason = field(body.reason, 'change reason', 500);
    return db.transaction(async (tx) => {
      const current = await marketById(tx, req.params.id);
      compareVersion(current.version, version, 'This market');
      const country = current.legacy ? null : await getCountry(tx, current.countryCode);
      const input = validateMarket(body, current, country);
      if (input.currency !== current.currency) {
        if (current.state === 'open') fail(409, 'Pause this market before changing its currency.');
        const prices = await tx.get('SELECT 1 AS found FROM commerce_market_prices WHERE market_id=? AND price_minor IS NOT NULL LIMIT 1', [current.id]);
        if (prices) fail(409, 'Clear the existing product prices before changing currency.');
      }
      const managed = current.managed || input.paymentMethods.length > 0;
      const changed = await tx.run(`UPDATE commerce_markets SET name=?,currency=?,locale=?,pricing_mode=?,price_list_name=?,
        tax_bps=?,buyer_policy=?,payment_methods=?,delivery=?,returns_policy=?,managed=?,version=version+1,updated_at=?
        WHERE id=? AND version=?`, [
        input.name, input.currency, input.locale, input.pricingMode, input.priceListName, input.taxBps, input.buyerPolicy,
        JSON.stringify(input.paymentMethods), JSON.stringify(input.delivery), JSON.stringify(input.returns), Number(managed),
        now(), current.id, version,
      ]);
      if (!changed.changes) fail(409, 'This market changed. Reload before saving again.');
      const market = await marketById(tx, current.id);
      const readiness = await openingReadiness(tx, market, availablePaymentMethods);
      if (market.state === 'open' && market.managed && !readiness.ready)
        fail(409, 'Pause this market before saving a policy that is unready: ' + readiness.checks.filter((item) => !item.ready).map((item) => item.message).join(' '));
      await saveMarketRevision(tx, req.staff.id, 'market.updated', reason, current, market);
      return { market, readiness, availablePaymentMethods };
    });
  });
  app.post('/admin/markets/:id/status', admin, async (req) => {
    const body = req.body ?? {};
    const version = checkInteger(body.version, maxVersion, 'market version');
    if (!marketStates.includes(body.state)) fail(400, 'Choose a market status.');
    const reason = field(body.reason, 'status change reason', 500);
    return db.transaction(async (tx) => {
      const current = await marketById(tx, req.params.id);
      compareVersion(current.version, version, 'This market');
      const readiness = await openingReadiness(tx, current, availablePaymentMethods);
      if (current.state === body.state) return { market: current, readiness, availablePaymentMethods };
      if (body.state === 'open' && !readiness.ready)
        fail(422, 'Complete the opening checklist: ' + readiness.checks.filter((item) => !item.ready).map((item) => item.message).join(' '));
      const changed = await tx.run('UPDATE commerce_markets SET state=?,version=version+1,updated_at=? WHERE id=? AND version=?',
        [body.state, now(), current.id, version]);
      if (!changed.changes) fail(409, 'This market changed. Reload before saving again.');
      const market = await marketById(tx, current.id);
      await saveMarketRevision(tx, req.staff.id, 'market.status_changed', reason, current, market);
      return { market, readiness, availablePaymentMethods };
    });
  });
  app.get('/admin/markets/:id/preview', admin, async (req) => db.transaction(async (tx) => {
    const market = await marketById(tx, req.params.id);
    const readiness = await openingReadiness(tx, market, availablePaymentMethods);
    return { market, readiness, preview: await previewMarket(tx, market, req.query, availablePaymentMethods) };
  }));
  app.get('/admin/markets/:id/prices', admin, async (req) => db.transaction(async (tx) => {
    const market = await marketById(tx, req.params.id);
    const limit = Math.max(1, checkInteger(Number(req.query.limit ?? 24), 100, 'page size'));
    const offset = checkInteger(Number(req.query.offset ?? 0), maxAmount, 'page offset');
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 120) : '';
    const params = [market.id, market.currency, '%' + q + '%', '%' + q + '%'];
    const conditions = ` FROM commerce_market_prices mp JOIN catalog_products p ON p.sku=mp.sku
      WHERE mp.market_id=? AND mp.currency=? AND mp.price_minor IS NOT NULL AND
      (LOWER(p.sku) LIKE ? OR LOWER(p.name) LIKE ?)`;
    const total = await tx.get('SELECT COUNT(*) AS total' + conditions, params);
    const records = await tx.all('SELECT p.sku,p.name,mp.price_minor,mp.version' + conditions + ' ORDER BY LOWER(p.name),p.sku LIMIT ? OFFSET ?',
      [...params, limit, offset]);
    return {
      items: records.map((row) => ({ sku: row.sku, name: row.name, pricePence: row.price_minor, version: row.version })),
      total: Number(total.total), limit, offset,
    };
  }));
  app.get('/admin/products/:sku/market-prices', catalogue, async (req) => db.transaction(async (tx) => {
    const product = await productBySku(tx, req.params.sku);
    const markets = await projectMarkets(tx, false);
    const rows = await tx.all('SELECT * FROM commerce_market_prices WHERE sku=?', [product.sku]);
    const prices = new Map(rows.map((row) => [row.market_id, row]));
    return { prices: markets.map((market) => productMarketPrice(market, prices.get(market.id))) };
  }));
  app.put('/admin/products/:sku/market-prices/:marketId', catalogue, async (req) => {
    const body = req.body ?? {};
    const version = checkInteger(body.version, maxVersion, 'price version');
    const amount = checkInteger(body.pricePence, maxAmount, 'product price', true);
    const reason = field(body.reason, 'price change reason', 500);
    return db.transaction(async (tx) => {
      const product = await productBySku(tx, req.params.sku);
      const market = await marketById(tx, req.params.marketId);
      const previous = await tx.get('SELECT * FROM commerce_market_prices WHERE market_id=? AND sku=?', [market.id, product.sku]);
      compareVersion(previous?.version ?? 0, version, 'This product price');
      if ((previous?.price_minor ?? null) === amount && (!previous || previous.currency === market.currency)) {
        return { price: productMarketPrice(market, previous) };
      }
      const changed = await tx.run(`INSERT INTO commerce_market_prices(market_id,sku,currency,price_minor,version,updated_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT(market_id,sku) DO UPDATE
        SET currency=excluded.currency,price_minor=excluded.price_minor,version=excluded.version,updated_at=excluded.updated_at
        WHERE commerce_market_prices.version=?`, [
        market.id, product.sku, market.currency, amount, version + 1, now(), version,
      ]);
      if (!changed.changes) fail(409, 'This product price changed. Reload before saving again.');
      await tx.run(`INSERT INTO commerce_market_price_revisions(market_id,sku,version,currency,previous_minor,price_minor,actor,reason,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`, [
        market.id, product.sku, version + 1, market.currency, previous?.price_minor ?? null, amount, req.staff.id, reason, now(),
      ]);
      await audit(tx, req.staff.id, 'market.price_changed', market.id + '/' + product.sku, reason);
      return { price: productMarketPrice(market, { currency: market.currency, price_minor: amount, version: version + 1 }) };
    });
  });
}
