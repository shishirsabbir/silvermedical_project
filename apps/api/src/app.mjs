import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import cookies from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { openDatabase } from '../../../packages/database/connection.mjs';
import { configuration } from './config.mjs';
import { initialiseSchema } from './schema.mjs';
import identityRoutes, { installIdentity } from './identity.mjs';
import cataloguePlugin, { initCatalogue } from './catalogue/index.mjs';
import { createMediaStorage } from './catalogue/media.mjs';
import commerce, { expireReservations } from './orders.mjs';
import deliveryRoutes, { initDelivery } from './delivery.mjs';
import deliveryProfileRoutes from './delivery-profiles.mjs';
import { paymentGateway } from './payments.mjs';
import { fail, secret } from './util.mjs';
import staffOperationsRoutes from './staff-operations.mjs';
import workspaceOverviewRoutes from './workspace-overview.mjs';
import staffCollaborationRoutes, { initStaffCollaboration } from './staff-collaboration.mjs';
import countryRoutes, { initCountries } from './countries.mjs';
import marketRoutes, { initMarkets } from './markets.mjs';

export async function buildApp(options = {}) {
  const settings = configuration(options);
  const app = Fastify({
    logger: Boolean(settings.logger),
    bodyLimit: 12 * 1024 * 1024,
    genReqId: () => randomUUID(),
    trustProxy: settings.trustLoopbackProxy ? ['127.0.0.1', '::1'] : false,
  });
  const db = await openDatabase(settings);
  try {
    await initialiseSchema(db);
    await initStaffCollaboration(db);
    await initCatalogue(db, { seed: settings.seed });
    await initDelivery(db, { seed: settings.seed });
    await initCountries(db);
    await initMarkets(db, { seed: settings.seed });
    if (!settings.development && (process.env.SILVER_ORDER_SECRET || '').length < 32)
      throw Error('Set SILVER_ORDER_SECRET to at least 32 random characters before production startup.');
    await db.run('CREATE TABLE IF NOT EXISTS service_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!process.env.SILVER_ORDER_SECRET && !settings.orderSecret) {
      await db.run("INSERT INTO service_keys(name,value) VALUES ('guest',?) ON CONFLICT(name) DO NOTHING", [
        secret(),
      ]);
      settings.orderSecret = (await db.get("SELECT value FROM service_keys WHERE name='guest'")).value;
    } else settings.orderSecret = settings.orderSecret || process.env.SILVER_ORDER_SECRET;
    app.decorate('settings', settings);
    app.decorate('db', db);
    app.decorate('gateway', settings.gateway || paymentGateway(settings));
    await app.register(cookies);
    await app.register(rateLimit, { max: settings.development ? 1000 : 300, timeWindow: '1 minute' });
    app.removeContentTypeParser('application/json');
    const parseJson = app.getDefaultJsonParser('error', 'error');
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
      if (req.url.startsWith('/api/v1/webhooks/')) req.rawBody = body;
      parseJson(req, body, done);
    });
    app.addHook('onRequest', async (req, reply) => {
      reply.header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store').header('X-Request-Id', req.id);
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.url.startsWith('/api/v1/webhooks/')) return;
      if (req.headers.origin && !settings.origins.includes(req.headers.origin))
        fail(403, 'Unrecognised request origin.');
      if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Cross-site request denied.');
      const contentType = req.headers['content-type']?.toLowerCase();
      const imageUpload = req.method === 'POST' && req.url.split('?')[0] === '/api/v1/admin/media' &&
        contentType?.startsWith('multipart/form-data');
      if (contentType && !contentType.startsWith('application/json') && !imageUpload)
        fail(415, 'Use application/json.');
    });
    installIdentity(app);
    app.setErrorHandler((err, req, reply) => {
      const code = Number(err.statusCode);
      if (!Number.isInteger(code) || code >= 500) req.log.error({ error: err.message, requestId: req.id }, 'Request failed');
      if (Number.isInteger(code) && code >= 400 && code < 600)
        return reply.code(code).send({ error: err.message });
      return reply.code(500).send({ error: 'The service could not complete the request.' });
    });
    app.get('/api/v1/health', async () => {
      await db.get('SELECT 1 AS ok');
      return { ok: true, service: 'silver-medical-api' };
    });
    await app.register(identityRoutes, { prefix: '/api/v1' });
    const storage = options.mediaStorage ?? createMediaStorage(process.env, { development: settings.development });
    await app.register(cataloguePlugin, { prefix: '/api/v1', mediaStorage: storage, markets: true });
    await app.register(countryRoutes, { prefix: '/api/v1', storage });
    await app.register(marketRoutes, { prefix: '/api/v1' });
    await app.register(deliveryRoutes, { prefix: '/api/v1', markets: true });
    await app.register(deliveryProfileRoutes, { prefix: '/api/v1' });
    await app.register(staffOperationsRoutes, { prefix: '/api/v1', storage });
    await app.register(workspaceOverviewRoutes, { prefix: '/api/v1' });
    await app.register(staffCollaborationRoutes, { prefix: '/api/v1' });
    await app.register(commerce, { prefix: '/api/v1' });
    await expireReservations(db);
    // Never expire an unresolved external capture. Finance sees it for provider reconciliation.
    let sweeping = false;
    const timer = setInterval(async () => {
      if (sweeping) return;
      sweeping = true;
      try {
        await expireReservations(db);
      } catch (error) {
        app.log.error({ error: error.message }, 'Reservation sweep failed');
      } finally {
        sweeping = false;
      }
    }, 30000);
    timer.unref();
    app.addHook('onClose', async () => {
      clearInterval(timer);
      await db.close();
    });
    await app.ready();
    return app;
  } catch (error) {
    await db.close();
    throw error;
  }
}
