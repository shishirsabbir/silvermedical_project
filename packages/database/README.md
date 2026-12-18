# Database

The server-only adapter in [connection.mjs](connection.mjs) exposes parameterised reads, mutations and transactions to the API and worker. Development uses Node 24's SQLite driver with foreign keys, WAL and a writer queue. Set `SILVER_SQLITE_PATH` to select a local file. The default is `.local/commerce/store.sqlite`.

PostgreSQL uses `DATABASE_URL` with a pg pool, serializable transactions and bounded retries for serialization conflicts and deadlocks. The startup migrations reside in the [API schema](../../apps/api/src/schema.mjs) and [catalogue schema](../../apps/api/src/catalogue/schema.mjs). They run before traffic is accepted. Monetary amounts use integer GBP pence. Identifiers, request keys, timestamps and audit events persist across restarts.

Run `npm run test:api` against SQLite. For a disposable PostgreSQL cluster, set `SILVER_TEST_DATABASE_URL` to a database whose role can create schemas for commerce tests. Set `SILVER_TEST_POSTGRES_ADMIN_URL` to the isolated cluster's administrative database to exercise the catalogue tests there too. The test harness creates and removes randomly named test schemas or databases. The [recovery guide](../../infra/README.md) covers a fresh database and stored files.
