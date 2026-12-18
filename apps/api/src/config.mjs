import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
export function configuration(overrides = {}) {
  const development = overrides.development ?? process.env.NODE_ENV !== 'production';
  const config = {
    development,
    seed: development && process.env.SILVER_SEED === '1',
    sqlitePath: process.env.SILVER_SQLITE_PATH || resolve(rootDir, '.local/commerce/store.sqlite'),
    databaseUrl: process.env.DATABASE_URL || '',
    origins: (
      process.env.SILVER_ORIGINS ||
      (development
        ? 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173'
        : '')
    )
      .split(',')
      .filter(Boolean),
    staffFile: process.env.SILVER_STAFF_FILE || resolve(rootDir, '.local/commerce/staff.json'),
    adminSetupToken: process.env.ADMIN_SETUP_TOKEN || '',
    port: Number(process.env.PORT || 4100),
    host: process.env.HOST || '127.0.0.1',
    trustLoopbackProxy: process.env.SILVER_TRUST_LOOPBACK_PROXY === '1',
    enableLocalPayment: development && process.env.SILVER_LOCAL_PAYMENTS !== '0',
    sandboxPayments: development || process.env.SILVER_ENV === 'staging',
    storefrontOrigin: process.env.SILVER_STOREFRONT_ORIGIN || 'http://localhost:3000',
    ...overrides,
  };
  if (
    !config.development &&
    (!config.databaseUrl || !config.origins.length || config.enableLocalPayment || config.seed)
  ) {
    throw Error(
      'Production requires DATABASE_URL and SILVER_ORIGINS and disables fixtures and local payments.',
    );
  }
  return config;
}
