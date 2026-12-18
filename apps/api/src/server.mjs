import { buildApp } from './app.mjs';
import { setupLocalStaff } from './bootstrap.mjs';

const app = await buildApp({ logger: process.env.SILVER_API_LOG === '1' });
if (app.settings.development && process.env.SILVER_AUTO_STAFF === '1') {
  await setupLocalStaff(app.db, app.settings);
  console.log('Development staff details: ' + app.settings.staffFile);
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await app.close();
  });
console.log('Silver Medical API ' + (await app.listen({ port: app.settings.port, host: app.settings.host })));
