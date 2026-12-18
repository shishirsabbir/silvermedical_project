import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { paymentGateway } from '../src/payments.mjs';

const config = {
  storefrontOrigin: 'http://127.0.0.1:3001',
  enableLocalPayment: false,
  sandboxPayments: true,
};
function fixtureEnv(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

test('PayPal sandbox adapter verifies reference, amount, capture, refund and webhook using mocked HTTP', async (t) => {
  fixtureEnv(t, {
    PAYPAL_SANDBOX_CLIENT_ID: 'fixture',
    PAYPAL_SANDBOX_SECRET: 'fixture',
    PAYPAL_SANDBOX_WEBHOOK_ID: 'fixture',
  });
  const order = { id: 'fixture-order', provider: 'paypal', total: 1395 };
  const linked = { external_id: 'PP-ORDER', capture_id: 'PP-CAPTURE' };
  const amount = { currency_code: 'GBP', value: '13.95' };
  let wrongAmount = false,
    signatureValid = true;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname,
      body = options.body?.startsWith('{') ? JSON.parse(options.body) : null;
    assert.equal(new URL(url).host, 'api-m.sandbox.paypal.com');
    calls.push([path, options.method]);
    if (path.endsWith('/token')) return Response.json({ access_token: 'mock', expires_in: 3600 });
    if (path.endsWith('/orders')) {
      assert.equal(body.purchase_units[0].custom_id, order.id);
      assert.equal(options.headers['PayPal-Request-Id'], order.id);
      return Response.json({
        id: linked.external_id,
        links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/approve' }],
      });
    }
    if (path.endsWith('/PP-ORDER'))
      return Response.json({
        id: linked.external_id,
        status: 'APPROVED',
        purchase_units: [
          { custom_id: order.id, amount: wrongAmount ? { ...amount, value: '8.00' } : amount },
        ],
      });
    if (path.endsWith('/capture'))
      return Response.json({
        id: linked.external_id,
        status: 'COMPLETED',
        purchase_units: [
          { payments: { captures: [{ id: linked.capture_id, status: 'COMPLETED', amount }] } },
        ],
      });
    if (path.endsWith('/refund'))
      return Response.json({ id: 'PP-REFUND', status: 'COMPLETED', amount: body.amount });
    if (path.endsWith('/verify-webhook-signature'))
      return Response.json({ verification_status: signatureValid ? 'SUCCESS' : 'FAILURE' });
    assert.fail('Unexpected provider operation ' + path);
  });
  const gateway = paymentGateway(config);
  assert.equal((await gateway.create(order)).externalId, linked.external_id);
  assert.equal(await gateway.verify(order, linked, false), null);
  assert.equal(await gateway.verify(order, linked, true), linked.capture_id);
  wrongAmount = true;
  await assert.rejects(gateway.verify(order, linked, true), { statusCode: 409 });
  assert.equal(calls.filter(([path]) => path.endsWith('/capture')).length, 1);
  assert.deepEqual(await gateway.refund(order, linked, { id: 'refund-key', amount: 200 }), {
    id: 'PP-REFUND',
    done: true,
  });
  const event = {
    headers: {},
    body: { resource: { supplementary_data: { related_ids: { order_id: linked.external_id } } } },
  };
  assert.equal(await gateway.webhook('paypal', event), linked.external_id);
  signatureValid = false;
  await assert.rejects(gateway.webhook('paypal', event), { statusCode: 401 });
  assert.deepEqual(paymentGateway({ ...config, sandboxPayments: false }).methods, []);
});

test('Revolut sandbox adapter checks order and refund scope, raw signature and timestamp using mocked HTTP', async (t) => {
  fixtureEnv(t, { REVOLUT_SANDBOX_KEY: 'fixture', REVOLUT_SANDBOX_WEBHOOK_SECRET: 'test-signing-key' });
  const order = { id: 'fixture-order', provider: 'revolut', total: 2400 };
  const linked = { external_id: 'R-ORDER' };
  let merchantId = order.id;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).host, 'sandbox-merchant.revolut.com');
    const path = new URL(url).pathname;
    if (path.endsWith('/refund'))
      return Response.json({
        id: 'R-REFUND',
        related_order_id: 'R-ORDER',
        currency: 'GBP',
        amount: 300,
        state: 'completed',
        type: 'refund',
      });
    if (path.endsWith('/orders')) {
      assert.equal(JSON.parse(options.body).merchant_order_data.reference, order.id);
      return Response.json({ id: linked.external_id, checkout_url: 'https://checkout.revolut.com/example' });
    }
    return Response.json({
      id: linked.external_id,
      state: 'completed',
      currency: 'GBP',
      amount: 2400,
      merchant_order_data: { reference: merchantId },
    });
  });
  const gateway = paymentGateway(config);
  assert.equal((await gateway.create(order)).externalId, 'R-ORDER');
  assert.equal(await gateway.verify(order, linked, false), 'R-ORDER');
  merchantId = 'other-order';
  await assert.rejects(gateway.verify(order, linked, false), { statusCode: 409 });
  assert.deepEqual(await gateway.refund(order, linked, { id: 'refund-key', amount: 300 }), {
    id: 'R-REFUND',
    done: true,
  });
  const body = { event: 'ORDER_COMPLETED', order_id: 'R-ORDER' },
    rawBody = JSON.stringify(body),
    stamp = String(Date.now());
  const signature = createHmac('sha256', 'test-signing-key')
    .update('v1.' + stamp + '.' + rawBody)
    .digest('hex');
  const event = {
    body,
    rawBody,
    headers: { 'revolut-request-timestamp': stamp, 'revolut-signature': 'v1=' + signature },
  };
  assert.equal(await gateway.webhook('revolut', event), 'R-ORDER');
  await assert.rejects(gateway.webhook('revolut', { ...event, rawBody: rawBody + ' ' }), { statusCode: 401 });
  event.headers['revolut-request-timestamp'] = '1000';
  await assert.rejects(gateway.webhook('revolut', event), { statusCode: 401 });
});
