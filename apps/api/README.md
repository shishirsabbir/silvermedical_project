# Fastify commerce API

Run `npm run dev` at the repository root to start the storefront, staff workspace, Fastify and the local service email worker. For an API-only session run `npm run dev:api`. The standalone default health endpoint is `http://127.0.0.1:4100/api/v1/health`. The [operator guide](../../infra/README.md) covers database and media recovery.

## Configuration

| Setting | Purpose |
|---|---|
| `SILVER_SQLITE_PATH`, `SILVER_SEED` | Local database path and fixture switch. Set `SILVER_SEED=1` to load synthetic SKUs and delivery rates. |
| `ADMIN_SETUP_TOKEN` | Server-side first-run setup secret. Production requires HTTPS and a token of at least 32 characters. |
| `SILVER_AUTO_STAFF` | Set to `1` in development to opt into a generated fixture administrator. |
| `DATABASE_URL` | Select the server-side PostgreSQL adapter. Required in the production profile. |
| `SILVER_ORIGINS` | Comma-separated browser origins allowed to write. The local launcher supplies the ports it selected. |
| `SILVER_TRUST_LOOPBACK_PROXY` | Set to 1 behind the supplied same-host Caddy proxy. Rate limits then use the forwarded client address from a loopback peer. |
| `SILVER_STOREFRONT_ORIGIN` | Shopper origin used in hosted provider return URLs. |
| `SILVER_ORDER_SECRET` | Stable, private key for guest order tokens. Use at least 32 random characters on an operated host. A fresh local SQLite instance generates and persists a development key. |
| `SILVER_LOCAL_PAYMENTS` | Set to 0 to suppress simulated payments in development. The production profile disables them. |
| `SILVER_ENV=staging` | Enables configured sandbox adapters under Node's production profile. Live gateway routing requires a subsequent reviewed integration. |
| `PAYPAL_SANDBOX_CLIENT_ID`, `PAYPAL_SANDBOX_SECRET`, `PAYPAL_SANDBOX_WEBHOOK_ID` | PayPal sandbox credentials and registered webhook. |
| `REVOLUT_SANDBOX_KEY`, `REVOLUT_SANDBOX_WEBHOOK_SECRET` | Revolut sandbox credentials and webhook signing secret. |
| `SM_MEDIA_DRIVER`, `SM_MEDIA_DIR` | The development API defaults to `local`, including when started on its own. The local store uses `.local/media/` unless a directory override is supplied. |
| `SM_R2_BUCKET`, `SM_R2_ENDPOINT`, `SM_R2_ACCESS_KEY_ID`, `SM_R2_SECRET_ACCESS_KEY` | With `SM_MEDIA_DRIVER=r2`, the API stores objects in the configured private R2 bucket. Credentials stay on the server. |

Open **Set up WorkSpace** in the staff app on an empty database. The staff session endpoint reports setup availability. Setup verification and account creation accept the deployment token in the JSON body. Account creation stores the administrator and completion marker together. Existing staff databases continue directly to sign-in. For local fixtures, `npm run staff:setup` can provision a generated administrator.

## Routes under /api/v1

| Surface | Route families and responsibilities |
|---|---|
| Catalogue | `/catalog/products`, `/catalog/products/:key`, `/catalog/feed` and permitted media. Product rules are checked again on quote, payment and dispatch. |
| Customer | `/account` registration, session, verification/resend, password reset, addresses, professional applications and order history. |
| Checkout | `GET /delivery/options?territory=GB`, `GET /checkout/methods`, `POST /checkout/quote` and `POST /orders`. Send the quote token, exact expected total and a unique order key. Quotes last 15 minutes and a created order reserves stock for 20 minutes. |
| Payments | `/orders/:id/payment`, `/orders/:id/payment/confirm` and `/webhooks/:provider`. Hosted payment handoffs retain reservations until the provider outcome can be checked. A remote capture after a stock hold is posted to the ledger with dispatch blocked. |
| After purchase | `/orders/track`, `/orders/:id`, `/orders/:id/return`, `/orders/:id/documents`. Access requires an owner session or a guest order token. |
| Staff and catalogue | `POST /staff/login` uses work email and password. `POST /staff/enrol` activates a staff invitation with its token and the recipient's chosen password. `/admin/staff`, `/admin/professionals`, `/admin/products`, `/admin/imports`, `/admin/media`, `/admin/receipts` and `/admin/stock` use role gates. |
| Fulfilment | `/admin/orders` supports search, status and pagination. Order actions record partial dispatches, serial/lot allocations, quarantined returns and bounded refunds. Use distinct idempotency keys for distinct shipments, receipts and refunds. |
| Finance and operations | `/admin/finance`, `/admin/finance/export`, `/admin/finance/reconcile`, order and refund provider rechecks, `/admin/audit` and `/admin/operations`. A settlement comparison accepts capture/refund references and positive GBP pence amounts. A complete provider/date scope also identifies missing statement entries. Use UTC dates. |

In the seeded development example, standard delivery costs £3.95 below £50 and is free from £50. Express costs £6.95. Staff can set each territory's enabled services, gross charge, free-delivery threshold and delivery VAT in Settings. Unseeded environments require an explicitly configured rate. A change in the quoted totals invalidates the signed quote. The operating seller must review actual tax treatment and courier services.

Provider specifications checked 30 November 2026 for sandbox order creation, GBP captures, refunds and webhook handling. Local contract tests use mocked provider HTTP. Merchant credentials, authorisation for the real assortment and device wallet acceptance are outstanding. [Revolut Merchant API](https://developer.revolut.com/docs/api/merchant) · [PayPal Orders v2](https://developer.paypal.com/api/orders/v2)

Run `npm run test:api` for local regression coverage. See [acceptance status](../../docs/development/IMPLEMENTATION_STATUS.md) for the evidence and outstanding release work.
