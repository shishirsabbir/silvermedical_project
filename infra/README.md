# Hosting, backup and recovery

Development runs on SQLite. The production-shaped reference below uses a Linux VPS, PostgreSQL, Fastify, a Node storefront, a static staff application, an email worker and private object storage. The examples fit a Hostinger VPS with administrator access. Domains, server size, routing, backup retention and incident coverage require the operator's decisions. This repository includes local drills and deployment templates. Hosting, SMTP, DNS and R2 accounts still require commissioning.

## Prepare a release

1. Build a versioned release from a reviewed commit. Install the locked packages with `npm ci`, then run `npm run test:api`, `npm run test:worker`, `npm run typecheck`, `npm run build:admin` and `npm run build`. Set `SILVER_COMMERCE_API_URL` for the storefront build and running server. Preserve a copy of the current release and the digest of both artifacts. The local drill used Node 24.21 and PostgreSQL 18.7.
2. Place the release under `/srv/silvermedical/releases/<release>`. Point `/srv/silvermedical/current` to that release. Keep credentials, database volumes and media outside the release tree. Give only the service account and backup operator the access their duties require.
3. Split [the environment example](production.env.example) into protected files under `/etc/silvermedical`. The API uses database, R2, origin and order-secret settings. The worker needs the database and SMTP settings. The storefront needs `NODE_ENV` and the API origin. Use an encrypted secret store for the stable `SILVER_ORDER_SECRET` and database/SMTP/R2 credentials. Losing this order secret prevents the API from regenerating guest access tokens on checkout retries. Keep encrypted, access-controlled backups of staff identity records, password hashes and sessions.
4. Install the [systemd template](silvermedical@.service.example) as `silvermedical@.service` after confirming the ordinary service user, release path and Node binary. Set the per-instance `SERVICE_ARGS` values below. Build on a compatible OS and architecture for native Node modules. Start the API before the worker. For a new database, inject a random `ADMIN_SETUP_TOKEN` of at least 32 characters into the API's protected environment. After configuring HTTPS, open the staff domain, enter the token in **Set up WorkSpace** and create the Super Admin. Database completion locks setup across restarts and token rotation. After setup, remove the token from the API environment and invite colleagues through WorkSpace. Use an approved SMTP relay or a dedicated staging mailbox.

| Instance | SERVICE_ARGS |
| --- | --- |
| api | `apps/api/src/server.mjs` |
| worker | `apps/worker/src/worker.mjs` |
| storefront | `node_modules/next/dist/bin/next start apps/storefront --hostname 127.0.0.1 --port 3000` |

5. Validate the [Caddy example](Caddyfile.example) with `caddy validate --config <path> --adapter caddyfile`. Substitute the approved public and staff hostnames, issue valid TLS certificates and restrict public inbound traffic to the reverse proxy. Expose SSH only through the operator's chosen management route. Bind application servers to loopback. Restrict PostgreSQL to its private network with authenticated, verified TLS where appropriate. The proxy preserves the API path and uses separate host-only staff and customer cookies. [Caddy request handlers](https://caddyserver.com/docs/caddyfile/directives/handle) and [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
6. Keep the R2 bucket private, including its development URL and custom-domain settings. Serve images and customer leaflets through the approval-checked API. Supplier evidence uses a protected staff route. In staging upload, hold, replace, withdraw and retrieve sample objects through the actual R2 adapter. Confirm issuer, access rules and restore copies before approving a production media dependency. [Cloudflare R2 public access controls](https://developers.cloudflare.com/r2/buckets/public-buckets/).
7. Validate TLS, the two application shells, `GET /api/v1/health`, staff email and password sign-in, role-based access, denial of unauthenticated requests, real SMTP delivery to the test mailbox, private media denial and the complete authorised payment/refund flow in staging. Route alerts to the named operator for health failures, elevated API 5xx, repeatedly failed outbox rows, orders awaiting payment reconciliation, backup age, failed restore drills and low disk space. Keep headers, reset codes, email bodies, customer addresses and provider payloads out of logs. The production profile suppresses development fixtures, local payments and provider sandbox methods.

## Load country reference assets on the VPS

Country records load on API startup. To install the full set of 249 bundled country flag images during deployment, run this command from the release root with the API's database environment loaded.

```sh
node apps/api/src/load-country-reference.mjs
```

The command verifies the asset digests, prepares WebP flags locally and saves them in the configured database. Rerunning it preserves edited country records and flag overrides. Database backups include these records and images. The [bundled snapshot](../apps/api/assets/countries/README.md) records the source and licence. Brand assets included in the release are served from the built app.

For an existing catalogue, restore its paired database snapshot and Media Library archive before making the new environment available. With `SM_MEDIA_DRIVER` and the target private storage settings exported, load the archived product originals, previews, documents and evidence under their existing keys.

```sh
node scripts/ops/media-recovery.mjs restore-to-storage /secure/backups/day01-media
```

The command verifies all checksums before transferring missing objects. It accepts matching objects already in the target and refuses archive corruption and conflicting destination content. Keep the target private and verify staff and storefront access using the restored database before cutover.

## Backup and restore

Run from the repository root with the locked dependencies installed. Choose a new path for every backup or restore. Store the archive and its SHA-256 summary manifest together in a restricted, encrypted location, then replicate both off-host. A SHA-256 comparison detects corruption, and a separately controlled backup store protects the expected digest. Database copies contain personal data and authentication records.

```sh
node scripts/ops/recovery.mjs sqlite-backup .local/commerce/store.sqlite .local/backups/day01.sqlite
node scripts/ops/recovery.mjs sqlite-restore .local/backups/day01.sqlite .local/restores/day01.sqlite
```

The SQLite command takes an online snapshot through Node's SQLite backup API, including committed WAL data. It checks database integrity, foreign keys and lot reservation balances. Restore creates a fresh database file and compares order, payment, product, media and stock counts and monetary totals with the manifest. [Node SQLite backup API](https://nodejs.org/api/sqlite.html#sqlitebackupsource-db-destination-options).

To show recovery verification in **WorkSpace → System status**, set `SILVER_BACKUP_STATUS_FILE` for the recovery command and the API to a dedicated JSON file in a directory the operator can write and the API can read. A restore attempt records its result, timestamp and most recent successful database verification there.

```sh
# Set DATABASE_URL through the backup runner's secret store.
node scripts/ops/recovery.mjs pg-backup /secure/backups/day01.pgcustom
# Set SILVER_RESTORE_ADMIN_URL for a recovery cluster with CREATE DATABASE permission.
node scripts/ops/recovery.mjs pg-restore /secure/backups/day01.pgcustom
```

Use matching-major `pg_dump` and `pg_restore` tools on PATH or set `SILVER_PG_BIN` to their directory. PostgreSQL backup exports a transaction snapshot shared by the custom dump and its reconciliation summary. Restore generates a fresh database name, restores in one transaction, verifies the aggregate ledger and prints the name for inspection. Scope the admin connection to the recovery cluster. Roles, database settings, tablespace setup and owner/ACL grants must be provisioned separately on the target. For production, combine logical dumps with a tested provider/base-backup and WAL archive policy matching the agreed recovery point. [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html) and [continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html).

Back up the objects alongside the database. Set `DATABASE_URL` or `SILVER_SQLITE_PATH` to a restored copy of the database snapshot. Keep `SM_MEDIA_DIR` or the read-only R2 settings pointed at the source object store. The media backup reads each immutable key referenced by that snapshot, including responsive WebP sizes and private editor sources, and records a checksum per object. Only a finished archive has a manifest. Restore verifies all checksums in a fresh private directory. Set `SM_MEDIA_DRIVER=local` and point `SM_MEDIA_DIR` at this directory on the isolated validation server. For a recovery R2 bucket, use a private empty bucket and your authorised object-store transfer process to write the verified `images/`, `image-sources/`, `documents/` and `evidence/` trees under their original keys. Re-read with recovery credentials and compare the per-object checksums before cutover. Preserve the archive and manifest off-host. Record release, migration version, database snapshot, secret versions and timestamps together.

```sh
node scripts/ops/media-recovery.mjs backup /secure/backups/day01-media
node scripts/ops/media-recovery.mjs restore /secure/backups/day01-media /secure/restores/day01-media
```

### Moving local product images to R2

Use `SM_MEDIA_DRIVER=local` for local development. Before moving an existing catalogue, take a consistent database and media backup. Restore the media archive to a private directory and copy its object trees to the target private bucket, keeping the object keys exactly as recorded. Verify the copied objects against the archive manifest and test a draft thumbnail with a staff session and an approved image through the storefront. Then switch the target API to `SM_MEDIA_DRIVER=r2` with its bucket, endpoint and credentials. Switching the driver selects the destination for reads and writes. The copy step transfers the existing photos. Coordinate the switch with staff so uploads made after the snapshot are also included.

## Rehearse and roll back

```sh
node scripts/ops/rehearse.mjs sqlite
# Supply SILVER_RESTORE_ADMIN_URL for an isolated loopback PostgreSQL and its matching client tools.
node scripts/ops/rehearse.mjs postgres
```

The drill creates fresh synthetic sources, private local object directories and fresh restore targets under `.local/recovery` or the supplied local PostgreSQL instance. It exercises receipt through partial refund, then opens the recovered database in a second Fastify instance and reads the order, receipt, credit note, quarantined serial and protected attachment. It preserves the disposable databases for inspection. Use the printed database names to identify the isolated targets before removing them in the rehearsal environment. For cross-database automated tests, `SILVER_TEST_DATABASE_URL` controls isolated commerce test schemas and `SILVER_TEST_POSTGRES_ADMIN_URL` controls disposable catalogue test databases. Run `npm run test:api` with both set for PostgreSQL.

On a failed release, stop new checkouts and worker delivery on the affected environment. Record the last accepted order, capture, refund and stock movement and preserve current data and provider evidence. Restore the database and objects into an isolated target, set the corresponding order secret and run an application and reconciliation smoke test. Compare captures, refunds and pending orders with provider records and compare stock with dispatch/receipt records for the entire recovery gap. Reconcile any committed post-snapshot activity before cutover. Check whether the previous artifact can read the current schema. If compatible, reinstate the previous artifact against the reconciled data. Otherwise prepare a compatible application/schema pair on the isolated target, validate it and obtain the incident owner's cutover approval. Keep the old environment isolated until finance and warehouse sign off. Resume worker delivery after reviewing pending messages for duplicates.

### Local evidence from 30 November 2026

| Exercise | Verification |
| --- | --- |
| SQLite online backup and restore | At capture the synthetic order contained a £13.95 capture and £2.50 partial refund. The restored API returned both documents and one quarantined serialized unit. The backup took 30 ms and the restore took 14 ms in the recorded local run. |
| PostgreSQL 18.7 logical backup and restore | The same workflow passed with matching totals and original shipment/return trace. The custom dump took 373 ms and restore took 441 ms. The restored private attachment matched byte for byte and its public URL returned 404. |
| SQLite and PostgreSQL API tests | Sixteen tests passed in the integrated suite, with catalogue and commerce fixtures also exercised against PostgreSQL 18.7. Coverage includes identity, media approval, professional controls, concurrent reservations, serialized stock, versioned delivery, checkout and financial operations. The R2 adapter exercised signed S3 requests against a loopback service. Payment adapter tests used mocked provider responses. |
| Reverse proxy | Caddy 2.11.9 validated the supplied Caddyfile locally. The Hostinger service and public certificates still require deployment verification. |

These timings describe a small synthetic dataset on one workstation. The owner must measure end-to-end recovery, including off-host retrieval and reconciliation, at expected production volume and agree RPO, RTO, drill frequency, key custody and incident ownership. The external documentation above was checked on 30 November 2026 for the referenced software and hosting pattern across deployment regions.
