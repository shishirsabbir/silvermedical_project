import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.mjs';
import { bootstrapStaff } from '../src/identity.mjs';
import { mediaObjectKey } from '../src/catalogue/media.mjs';
import { marketForTerritory, marketPaymentMethods, marketPrices } from '../src/markets.mjs';

const sku = 'SM-DG-101';
const password = 'example-market-password';

async function fixture(t) {
  const mediaStorage = { driver: 'local', key: mediaObjectKey };
  const app = await buildApp({ development: true, sqlitePath: ':memory:', databaseUrl: '',
    seed: true, enableLocalPayment: true, mediaStorage });
  t.after(() => app.close());
  async function call(method, path, payload, cookie, expected = 200) {
    const response = await app.inject({
      method, url: '/api/v1' + path, payload, headers: cookie ? { cookie } : {},
    });
    assert.equal(response.statusCode, expected, method + ' ' + path + ' ' + response.payload);
    const headers = response.cookies.map(({ name, value }) => name + '=' + value).join('; ');
    return { ...response.json(), cookie: headers };
  }
  const email = 'market-admin@example.test';
  await bootstrapStaff(app.db, { name: 'Market administrator', email, password }, true);
  const { cookie: admin } = await call('POST', '/staff/login', { email, password });
  return { app, call, admin };
}

test('country-linked markets and per-SKU prices respect launch readiness, scope and permissions', async (t) => {
  const { app, call, admin } = await fixture(t);
  const gb = await marketForTerritory(app.db, 'GB');
  const ni = await marketForTerritory(app.db, 'NI');
  assert.deepEqual([gb.id, ni.id, gb.countryCode, ni.countryCode], ['uk-gb', 'uk-ni', 'GB', 'GB']);
  assert.equal(await marketForTerritory(app.db, '../GB'), null);
  assert.equal(await marketForTerritory(app.db, 42), null);
  const nicaragua = (await call('POST', '/admin/markets', {
    countryCode: 'NI', slug: 'nicaragua', currency: 'NIO',
  }, admin, 201)).market;
  assert.equal(nicaragua.id, 'country-ni');
  assert.equal(nicaragua.territory, 'nicaragua');
  assert.equal((await marketForTerritory(app.db, 'NI')).countryCode, 'GB');

  const { devToken } = await call('POST', '/admin/staff/invite',
    { name: 'Catalogue staff', email: 'catalogue@example.test', role: 'catalogue' }, admin);
  const { cookie: catalogue } = await call('POST', '/staff/enrol', { token: devToken, password });
  await call('GET', '/admin/markets', undefined, catalogue, 403);
  await call('GET', '/admin/markets/options', undefined, '', 401);
  const draft = await call('POST', '/admin/markets', { countryCode: 'IE', currency: 'EUR' }, admin, 201);
  const { market } = draft;
  assert.equal(market.territory, 'ireland');
  assert.equal(market.state, 'draft');
  assert.equal(draft.readiness.ready, false);
  const path = '/admin/markets/' + market.id;
  const pricesPath = '/admin/products/' + sku + '/market-prices';
  await call('POST', path + '/status', { version: market.version, state: 'open', reason: 'Attempted preview' }, admin, 422);
  assert.equal((await call('GET', '/markets')).items.some((item) => item.territory === 'ireland'), false);
  assert.equal((await call('GET', '/admin/markets/options', undefined, catalogue)).markets.find(
    (option) => option.id === market.id).state, 'draft');

  const policy = {
    ...market, taxBps: 2300, paymentMethods: ['local', 'paypal'],
    delivery: [{ service: 'standard', enabled: true, feePence: 399, freeThresholdPence: 1000, vatBps: 2300 }],
    returns: { instructions: 'Contact customer support before returning the package.', days: 30 },
    reason: 'Configure market policies for test',
  };
  await call('PUT', path, policy, catalogue, 403);
  const configured = await call('PUT', path, policy, admin);
  assert.deepEqual(marketPaymentMethods(configured.market, ['local', 'paypal']), ['local']);
  assert.equal(configured.readiness.ready, false);
  await call('PUT', path, policy, admin, 409);
  const change = { version: 0, pricePence: 890, reason: 'Set test EUR price' };
  await call('PUT', pricesPath + '/' + market.id, change, '', 401);
  const saved = (await call('PUT', pricesPath + '/' + market.id, change, catalogue)).price;
  assert.equal(saved.version, 1);
  assert.equal(saved.pricePence, 890);
  assert.equal((await marketPrices(app.db, configured.market, [sku])).get(sku), 890);
  await call('PUT', pricesPath + '/' + market.id, change, catalogue, 409);
  assert.equal((await call('GET', path + '/prices?q=' + sku, undefined, admin)).items[0].pricePence, 890);

  const previewPath = path + '/preview?sku=' + sku + '&quantity=2&provider=local';
  assert.equal((await call('GET', previewPath, undefined, admin)).preview.canCheckout, false);
  const checkout = { territory: 'ireland', postcode: 'D02 X285', delivery: 'standard', provider: 'local',
    lines: [{ sku, quantity: 2 }] };
  await call('POST', '/checkout/quote', checkout, '', 422);
  await call('POST', '/admin/products/' + sku + '/review', {
    status: 'approved', territories: ['GB', 'ireland'], providers: ['local'],
    evidenceRef: 'fixture-market-review', reason: 'Approve seeded sample for market test',
  }, catalogue);
  const { preview, readiness } = await call('GET', previewPath, undefined, admin);
  assert.equal(readiness.ready, true);
  assert.equal(preview.canCheckout, true);
  assert.equal(preview.totalPence, 1780);
  assert.equal(preview.shippingPence, 0);
  const opened = await call('POST', path + '/status',
    { version: configured.market.version, state: 'open', reason: 'Reviewed test market for opening' }, admin);
  const quote = (await call('POST', '/checkout/quote', checkout)).quote;
  assert.equal(quote.currency, 'EUR');
  assert.equal(quote.totalPence, preview.totalPence);
  assert.equal(quote.returnsPolicy.days, 30);
  const { order, accessToken } = await call('POST', '/orders', {
    ...checkout, name: 'Market Customer', email: 'market-customer@example.test', address: '1 Market Street, Dublin',
    quoteToken: quote.token, expectedTotalPence: quote.totalPence, idempotencyKey: 'ireland-test-order-0001',
  });
  assert.equal(order.currency, 'EUR');
  assert.deepEqual(order.returnsPolicy, quote.returnsPolicy);
  const payment = await app.inject({
    method: 'POST', url: '/api/v1/orders/' + order.id + '/payment',
    headers: { 'x-order-token': accessToken }, payload: { outcome: 'approved' },
  });
  assert.equal(payment.statusCode, 200, payment.body);
  assert.equal(payment.json().order.status, 'paid');
  const finance = await call('GET', '/admin/finance', undefined, admin);
  assert.equal(finance.entries.find(entry=>entry.order_id===order.id).currency, 'EUR');
  assert.deepEqual((await call('GET', '/markets')).items.find((item) => item.territory === 'ireland'), {
    territory: 'ireland', name: 'Ireland', currency: 'EUR',
  });
  await call('POST', path + '/status', { version: opened.market.version, state: 'paused', reason: 'Pause market test' }, admin);
  await call('POST', '/checkout/quote', checkout, '', 422);
  assert.equal((await call('GET', '/markets')).items.some((item) => item.territory === 'ireland'), false);
  assert.equal((await call('GET', '/catalog/products?territory=ireland')).total, 0);
  assert.ok(await app.db.get(`SELECT 1 AS found FROM audit_events a JOIN workspace_audit_reasons r
    ON r.event_id=a.id WHERE a.action='market.price_changed' AND r.reason=?`, [change.reason]));
});

test('delivery profiles constrain checkout across the whole basket and use the market rates', async (t) => {
  const { call, admin } = await fixture(t);
  const endpoint = '/admin/delivery-profiles';
  const standard = (await call('GET',endpoint,undefined,admin)).items[0];
  assert.equal(standard.name,'Standard parcel');
  const { profile: limited } = await call('POST',endpoint,{
    name:'Oversized parcel',description:'Standard service only.',services:['standard'],
  },admin,201);
  const { profile: timed } = await call('POST',endpoint,{
    name:'Timed dispatch',description:'Express service only.',services:['express'],
  },admin,201);
  const draft = { sku:'PROFILE-ASSIGNMENT',name:'Example fixture',department:'human',pack:'Box',pricePence:100 };
  await call('POST','/admin/products',{...draft,deliveryProfileId:'missing-profile'},admin,400);
  assert.equal((await call('POST','/admin/products',draft,admin,201)).deliveryProfileId,'standard');
  const mixedSku = 'SM-CS-201-M';
  const basket = {
    territory:'GB',postcode:'SW1A 1AA',delivery:'express',provider:'local',
    lines:[{sku,quantity:1},{sku:mixedSku,quantity:1}],
  };
  async function assign(productSku,profileId) {
    const path = '/admin/products/' + productSku;
    const changed = await call('PATCH',path,{ deliveryProfileId:profileId },admin);
    assert.equal(changed.deliveryProfileId,profileId);
    await call('POST',path+'/review',{
      status:'approved',territories:['GB'],providers:['local'],evidenceRef:'fixture-reference',reason:'Review the selected delivery profile',
    },admin);
  }
  assert.equal((await call('POST','/checkout/quote',basket)).quote.shippingPence,695);
  await assign(sku,limited.id);
  assert.deepEqual((await call('GET','/catalog/products/'+sku)).deliveryServices,['standard']);
  await call('POST','/checkout/quote',basket,undefined,422);
  const standardBasket = {...basket,delivery:'standard'};
  assert.equal((await call('POST','/checkout/quote',standardBasket)).quote.shippingPence,395);
  const { preview } = await call('GET','/admin/markets/uk-gb/preview?sku='+sku+'&service=express',undefined,admin);
  assert.deepEqual(preview.eligibleServices,['standard']);
  assert.equal(preview.canCheckout,false);
  await assign(mixedSku,timed.id);
  await call('POST','/checkout/quote',basket,undefined,422);
  await call('POST','/checkout/quote',standardBasket,undefined,422);
});
