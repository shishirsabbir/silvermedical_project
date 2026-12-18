import { createHmac, timingSafeEqual } from 'node:crypto';
import { fail } from './util.mjs';

async function jsonRequest(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
  if (!response.ok)
    fail(
      502,
      'The payment provider could not complete the request. Check the provider record before retrying.',
    );
  return response.json();
}

// Sandbox hosts are fixed. Merchant credentials and verified provider responses stay on the server.
export function paymentGateway(config) {
  const paypalHost = 'https://api-m.sandbox.paypal.com';
  const revolutHost = 'https://sandbox-merchant.revolut.com/api';
  const paypalId = process.env.PAYPAL_SANDBOX_CLIENT_ID;
  const paypalKey = process.env.PAYPAL_SANDBOX_SECRET;
  const revolutKey = process.env.REVOLUT_SANDBOX_KEY;
  const methods = [
    ...(config.enableLocalPayment ? ['local'] : []),
    ...(config.sandboxPayments && paypalId && paypalKey ? ['paypal'] : []),
    ...(config.sandboxPayments && revolutKey ? ['revolut'] : []),
  ];
  let token,
    expires = 0;
  async function paypal(path, body, key) {
    if (!token || Date.now() >= expires) {
      const auth = await jsonRequest(paypalHost + '/v1/oauth2/token', {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(paypalId + ':' + paypalKey).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      token = auth.access_token;
      expires = Date.now() + (auth.expires_in - 60) * 1000;
    }
    return jsonRequest(paypalHost + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(key ? { 'PayPal-Request-Id': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function revolut(path, body, key) {
    return jsonRequest(revolutHost + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + revolutKey,
        'Content-Type': 'application/json',
        'Revolut-Api-Version': '2026-08-17',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  function amount(pence) {
    return { currency_code: 'GBP', value: (pence / 100).toFixed(2) };
  }
  function ensureAmount(value, pence) {
    if (value?.currency_code !== 'GBP' || value?.value !== amount(pence).value)
      fail(409, 'Provider amount differs from the order.');
  }
  return {
    methods,
    async create(order) {
      const back = new URL('/orders/' + order.id, config.storefrontOrigin);
      back.searchParams.set('payment', 'return');
      if (order.provider === 'paypal') {
        const data = await paypal(
          '/v2/checkout/orders',
          {
            intent: 'CAPTURE',
            purchase_units: [{ custom_id: order.id, amount: amount(order.total) }],
            payment_source: {
              paypal: {
                experience_context: {
                  shipping_preference: 'NO_SHIPPING',
                  user_action: 'PAY_NOW',
                  return_url: back.href,
                  cancel_url: back.href,
                },
              },
            },
          },
          order.id,
        );
        return {
          externalId: data.id,
          url: data.links.find((link) => ['payer-action', 'approve'].includes(link.rel))?.href,
        };
      }
      const data = await revolut(
        '/orders',
        {
          amount: order.total,
          currency: 'GBP',
          redirect_url: back.href,
          merchant_order_data: { reference: order.id },
        },
        order.id,
      );
      return { externalId: data.id, url: data.checkout_url };
    },
    async verify(order, external, allowCapture) {
      if (order.provider === 'paypal') {
        const url = '/v2/checkout/orders/' + encodeURIComponent(external.external_id);
        let remote = await paypal(url);
        if (
          remote.id !== external.external_id ||
          remote.purchase_units?.length !== 1 ||
          remote.purchase_units[0].custom_id !== order.id
        )
          fail(409, 'Provider reference mismatch.');
        ensureAmount(remote.purchase_units[0].amount, order.total);
        if (remote.status === 'VOIDED') return { cancelled: true };
        if (remote.status === 'APPROVED' && allowCapture)
          remote = await paypal(url + '/capture', {}, order.id + '-c');
        const capture = remote.purchase_units?.[0]?.payments?.captures?.[0];
        if (remote.status !== 'COMPLETED' || capture?.status !== 'COMPLETED') return null;
        ensureAmount(capture.amount, order.total);
        return capture.id;
      }
      const remote = await revolut('/orders/' + encodeURIComponent(external.external_id));
      if (
        remote.id !== external.external_id ||
        remote.merchant_order_data?.reference !== order.id ||
        remote.currency !== 'GBP' ||
        remote.amount !== order.total
      )
        fail(409, 'Provider amount or reference mismatch.');
      if (['cancelled', 'failed'].includes(remote.state)) return { cancelled: true };
      return remote.state === 'completed' ? remote.id : null;
    },
    async refund(order, external, request) {
      if (order.provider === 'paypal') {
        const data = request.external_id
          ? await paypal('/v2/payments/refunds/' + encodeURIComponent(request.external_id))
          : await paypal(
              '/v2/payments/captures/' + encodeURIComponent(external.capture_id) + '/refund',
              { amount: amount(request.amount), invoice_id: request.id },
              request.id,
            );
        ensureAmount(data.amount, request.amount);
        if (
          request.external_id &&
          (data.id !== request.external_id || (request.recoverReference && data.invoice_id !== request.id))
        )
          fail(409, 'Provider refund reference mismatch.');
        if (['CANCELLED', 'FAILED'].includes(data.status)) return { id: data.id, failed: true };
        return { id: data.id, done: data.status === 'COMPLETED' };
      }
      const data = request.external_id
        ? await revolut('/orders/' + encodeURIComponent(request.external_id))
        : await revolut(
            '/orders/' + encodeURIComponent(external.external_id) + '/refund',
            { amount: request.amount, currency: 'GBP', merchant_order_data: { reference: request.id } },
            request.id,
          );
      if (
        data.currency !== 'GBP' ||
        data.amount !== request.amount ||
        data.type !== 'refund' ||
        data.related_order_id !== external.external_id
      )
        fail(409, 'Refund scope mismatch.');
      if (
        request.external_id &&
        (data.id !== request.external_id ||
          (request.recoverReference && data.merchant_order_data?.reference !== request.id))
      )
        fail(409, 'Provider refund reference mismatch.');
      if (['cancelled', 'failed'].includes(data.state)) return { id: data.id, failed: true };
      return { id: data.id, done: data.state === 'completed' };
    },
    async webhook(provider, req) {
      if (!methods.includes(provider) || !['revolut', 'paypal'].includes(provider))
        fail(404, 'Unknown provider.');
      if (provider === 'revolut') {
        const key = process.env.REVOLUT_SANDBOX_WEBHOOK_SECRET;
        const stamp = req.headers['revolut-request-timestamp'];
        if (
          !key ||
          !stamp ||
          !Number.isFinite(Number(stamp)) ||
          Math.abs(Date.now() - Number(stamp)) > 300000
        )
          fail(401, 'Invalid webhook.');
        const expected = Buffer.from(
          'v1=' +
            createHmac('sha256', key)
              .update('v1.' + stamp + '.' + req.rawBody)
              .digest('hex'),
        );
        const signatures = String(req.headers['revolut-signature'] || '')
          .split(',')
          .map((s) => Buffer.from(s.trim()));
        if (!signatures.some((s) => s.length === expected.length && timingSafeEqual(s, expected)))
          fail(401, 'Invalid webhook.');
        return req.body?.order_id;
      }
      const webhookId = process.env.PAYPAL_SANDBOX_WEBHOOK_ID;
      if (!webhookId) fail(503, 'Webhook receiver is not configured.');
      const h = req.headers;
      const verified = await paypal('/v1/notifications/verify-webhook-signature', {
        webhook_id: webhookId,
        webhook_event: req.body,
        transmission_id: h['paypal-transmission-id'],
        transmission_time: h['paypal-transmission-time'],
        transmission_sig: h['paypal-transmission-sig'],
        cert_url: h['paypal-cert-url'],
        auth_algo: h['paypal-auth-algo'],
      });
      if (verified.verification_status !== 'SUCCESS') fail(401, 'Invalid webhook.');
      return req.body?.resource?.supplementary_data?.related_ids?.order_id || req.body?.resource?.id;
    },
  };
}
