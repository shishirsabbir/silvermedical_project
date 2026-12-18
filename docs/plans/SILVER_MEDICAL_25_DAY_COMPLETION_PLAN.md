# Silver Medical 25-day completion plan

Prepared 30 November 2026. This proposed execution plan starts from the current repository and covers all 20 feature groups in the original release. Use Day 0 for agreed preparation and Day 1–25 as relative calendar days once kickoff and staffing are confirmed. The earlier 10 December 2026 target was illustrative. Credit completed work against the evidence below before assigning an actual project day. [Original 25-day plan](UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md) · [Repository status review](../analysis/27_PROJECT_STATUS_2026-11-30.md)

## Release outcome

An eligible consumer or verified professional/business buyer can find an approved, in-stock product, confirm the pack, total and delivery terms, pay through an approved method and receive confirmation. Staff can receive and approve products, pick and dispatch orders, trace stock, process returns and refunds, reconcile transactions and publish another eligible SKU through the admin. Account for every warehouse source record and publish the eligible assortment the owners sign off. Track holds to their next review so later product activation remains possible.

The Silver Edit and the selected logo provide the storefront design baseline. At planning handoff, F01–F10 had demo coverage with ten sample SKUs, browser-local accounts and simulated payments. The admin theme preview establishes the visual direction for F11–F20. The following workstreams describe the baseline at kickoff. See the current acceptance record for subsequent implementation. Preserve the local logo revision. Complete the remaining asset rights and editable export work, outer box, insert and label-area review with the owners. Use accurate, authorised product imagery. [Storefront handoff](../../apps/storefront/README.md) · [Admin theme preview](../../apps/admin/README.md) · [Original asset checklist](UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md#the-launch-branding-and-asset-pack)

## Component-first implementation

The owner subsequently instructed the full local platform build. The dated [implementation and acceptance record](../development/IMPLEMENTATION_STATUS.md) tracks completed work against these planned outcomes. Both frontends follow the same sequence. Inventory existing components, define a component's inputs and states, implement and review it with fixtures, then assemble screens and wire them to a typed Fastify contract. Apply this sequence first to the common kit and then to each feature. It lets the team test one complete transaction on Day 5 and reuse the same components for later workflows.

### Theme and component boundaries

The storefront uses its existing `@silver-medical/ui` tokens, product components and `/design-system` gallery. The React admin takes its dark pine navigation rail, mint selection, pearl surfaces, search-led workspace, accent icons and contextual finder from the supplied Pine & Pearl reference. Use Silver Medical branding and retail operations throughout. Keep the admin palette scoped to the admin app. The design reference was inspected on 30 November 2026 in `D:/Code/projects/mobiorbit_project/application/admin/src/`, particularly `styles/forest-shell.css`, `styles/forest-controls.css`, `components/layout/SidebarNav.tsx` and `pages/data-center/DataCenterPage.tsx`. [Storefront component inventory](../../packages/ui/README.md) · [Admin preview and handoff](../../apps/admin/README.md)

| Layer | Implement or reuse first | Assemble and verify |
|---|---|---|
| Shared primitives | Reuse labels and fields, buttons, search, select, quantity, pagination, dialog, drawer, status and empty states where their props and markup suit both apps. Keep shared behaviour in `packages/ui`. Scope each app's surface colours, type and spacing. | Check keyboard focus, labels, disabled, loading and validation states in isolation. Make confirmed actions, destructive actions and recovery messages distinguishable. |
| Customer patterns | Reuse `ProductCard`, `ProductListItem`, `CatalogueControls`, `PackInfo`, `Price`, `BasketRow` and the existing account/order components. Extend their inputs to handle approved records and server outcomes. | Compose discovery → product → quote → checkout and account → tracking → return. The route handles data and passes values, actions and pending/error states into the components. |
| Admin foundations | Reuse the theme preview's shell, navigation, panels, search and row patterns. Add staff-only filter toolbar, paginated table, status cell, detail panel, editor, evidence attachment control, confirmation and audit history as their features are built. | Assemble one staff layout used by catalogue, stock, orders and finance. Review wide and narrow layouts, long identifiers, keyboard operation, empty and failed queries, zero results and permission-denied views. |
| Domain workflows | Implement SKU/pack editor, evidence review, stock receipt and lot forms, order line and shipment views, refund form, batch import summary and settlement discrepancy row against example contracts. | On an accepted mutation, display the server result and refresh affected records. Preserve form inputs on correctable errors. Show a reload/review path on stale edits. |

For each feature, review a fixture-driven component including its failure states, exercise the assembled route and verify the application's normal API path. Keep visual selections and unsubmitted form input in React. Put access decisions, inventory, payable totals and order transitions in the API. Keep demo accounts, sample payments and preview permissions isolated from release configuration.

### Screen composition and API work

These route families are proposed contracts under `/api/v1` unless indicated. Finalise request, response, access and error schemas in `packages/contracts` alongside the first consuming components. Use separate public, customer and staff response shapes so private evidence and supplier costs remain staff-only. [Technical interface baseline](UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md#api-conventions-and-endpoints)

| Feature groups | Screens composed from reviewed components | Fastify modules and acceptance example |
|---|---|---|
| F01–F03, F10 | Storefront department, search, list, detail and pack selection. Staff catalogue search and product preview. | Catalogue and publication routes such as `GET /catalog/products` return the approved projection, filters, eligibility and pagination. Holding a SKU removes purchase availability from a previous product URL and the eligible feed. |
| F04, F05, F11 | Customer sign-in, account and professional application. Separate staff invitation and password sign-in, application review and audit timeline. | Identity, staff and entitlement routes verify session, ownership and role. An applicant stays pending until a permitted reviewer grants the applicable entitlement. Revocation takes effect on the next protected operation. |
| F12–F14, F18 | Staff import preview, variant editor, evidence review, receipt and lot/expiry history. | `/admin/products`, `/admin/imports`, `/admin/reviews` and `/admin/receipts` validate draft edits, deduplicate repeated imports, protect private files and record stock movements. An approved new SKU appears on the storefront after receipt. |
| F06–F08 | Existing cart, delivery selector, payment handoff and result views. Staff order/payment attempt detail. | Basket, quotes, orders and payment plugins persist reservation and quote expiry, enforce eligibility for all lines, and verify provider events. Two buyers contending for the final unit produce at most one sale. |
| F09, F15, F16 | Customer tracking, returns and service messages. Staff pick/pack, partial shipment, quarantine, refund and recall views. | Fulfilment, returns and notification routes link lines, lots, deliveries and authorisations. An authorised partial refund triggers one credit note and service message. A customer can view only their order. |
| F17, F19, F20 | Finance settlement exceptions and exports, staff audit trail and operational health view for authorised staff. | Finance and operations modules reconcile capture/refund/credit totals, expose safe job and health status and supply recovery evidence. Staff must reproduce Day 21 acceptance without developer intervention. |

### Runtime and integration design

- Run the Next.js storefront and the React/Vite staff app as separate clients of **Fastify directly**. Keep same-origin browser API routing per client, scope staff/customer sessions separately and enforce permissions at each protected operation. Define encapsulated route plugins for identity, catalogue, approvals, stock, basket/checkout, payments, fulfilment, finance and reporting. Share published request/response schemas and TypeScript types with the two clients. Keep SQL, secrets and provider SDKs server-side.
- Start with `packages/database` owning schema versions, migrations, transactions and synthetic seeds. Use SQLite under `.local/` locally and PostgreSQL in staging and production. Run the same domain scenarios against both engines. Exercise database-specific concurrency, transaction retries and recovery with PostgreSQL. Cross-reference the SKU, variant, movement, reservation, order line, payment attempt, shipment line, refund and audit record by stable IDs. Store money as integer minor units with currency and retain checkout tax/price snapshots.
- Give each mutation a documented actor, accepted inputs, response, possible validation/conflict errors and retry behaviour. Use idempotency keys for order creation, capture and refund requests. An example checkout quote returns a currency, server-calculated totals, eligible methods, quote ID and expiry. Errors return a stable code, safe display message, optional field errors and a request ID that support staff can trace.
- Commit orders, stock transitions and queued side effects consistently. Deduplicate verified payment callbacks by provider event ID, track retries and reconcile the provider state before dispatch. Run import processing, image preparation, service mail, feed generation and reconciliation through a worker with durable job status. Use separate access rules for published media and private review evidence in R2. Queue, authentication and database libraries stay open pending the Days 2–3 compatibility check.
- Test the versioned contracts at the Fastify boundary, including field validation, removal of private response fields, denied access, stale writes, partial failures and repeated commands. Use browser checks for customer and staff journeys and provider sandboxes for payment contracts. Pin the Fastify version at kickoff. Framework references checked 30 November 2026 for route composition, schema handling and request-level testing. [Fastify plugins](https://fastify.dev/docs/latest/Reference/Plugins/) · [Validation and serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) · [Testing](https://fastify.dev/docs/latest/Guides/Testing/)

## Who owns the work

| Role | Kickoff commitment and evidence |
|---|---|
| Shishir, technical lead | Review the working tree and assign engineering work. Own stack selection, integration, test evidence, deployment rehearsal and the technical release recommendation. |
| Client decision-maker, to be named | Confirm the kickoff, staffed calendar and decision turnaround. Identify the legal seller, domain control, sellers' policies and initial delivery territories. Own scope and go/no-go. |
| Catalogue and compliance reviewer, to be named | Supply the source export and ten representative dossiers. Verify product routes, supplier and content rights, buyer/market eligibility, publication and holds. Bring in specialist review where needed. |
| Warehouse and support leads, to be named | Verify physical stock, carrier coverage and constraints, lot/serial/expiry where relevant, dispatch, returns, complaints and recalls. Own staffing and release rehearsal. |
| Finance and payments lead, to be named | Review tax and totals, confirm merchant acceptance for the actual legal seller and assortment, arrange secure sandbox access, and sign settlement, invoice and refund procedures. |
| Hosting, privacy and channel owners, to be named | Confirm owner-controlled domain, Hostinger, R2, mail, backups and monitoring access. Review privacy, consent, service messages and separate channel eligibility. |

One person may cover several roles if their capacity and authority are clear. Run a daily blocker check and short build review. Use one shared board with feature ID, status, owner, due day, dependency and evidence link. Use open, in progress, blocked, in review and accepted. Keep supplier terms, restricted evidence, credentials and personal data in controlled systems. For each blocked item record the affected scope, accountable owner and next decision date.

## First technical decisions

- Use SQLite for local development and routine local tests. Keep the local database under the ignored `.local/` directory and seed it from synthetic fixtures. Use PostgreSQL for staging, production and release checks that depend on PostgreSQL behaviour. Keep the confirmed Next.js, React admin, Hostinger and R2 direction. The existing Workers setup packages the client preview. [Development handoff](../development/README.md)
- Timebox the library spike to Days 2–3. Integrate the chosen Fastify API with candidate data-access, authentication and job libraries. Validate clean migrations, staff/customer session separation, staff email and password sign-in, a repeatable build and a working job on SQLite and PostgreSQL. Record the selected libraries, versions and evidence. [Technical specification](UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md#recommended-first-implementation-slice)
- Build one complete Day 5 transaction before widening the system. Receive and approve one SKU on staging PostgreSQL, publish it, quote and reserve stock, verify provider sandbox capture, dispatch, refund and restore the records in a clean environment. A clearly labelled synthetic item can keep engineering moving. A local payment stub supports development while the provider sandbox gate remains open.
- Start provider review at kickoff. Revolut UK lists medical devices among its prohibited Merchant industries, and PayPal UK requires prior approval for medical devices and prescription items. Confirm the actual seller, catalogue, territory and mixed-basket eligibility before enabling each method. Record a supported alternate method mix only if owners approve it. Keep any unmet F07 or F08 scope visible. [Payment checks and sources](../analysis/27_PROJECT_STATUS_2026-11-30.md#payment-and-market-checks)

## Daily schedule

### Days 1–5 · Baseline and prove the first transaction

| Day | Work and business input | Exit evidence |
|---|---|---|
| 1 | Walk through The Silver Edit and the admin preview. Inventory ready components and gaps, sketch the first staff-to-storefront journey and agree its fixture data and API shapes. Confirm scope, seller, responsibilities and staffing. Request the warehouse export and start merchant review. | Component and route inventory, owner decisions, versioned design baseline and dependency list. |
| 2 | Review the missing shared controls and first staff patterns in isolation. Establish Fastify plugins, shared schemas, local SQLite, staging PostgreSQL, CI and example configuration. Obtain seller/domain, shipping, tax and secure sandbox inputs. | Both theme kits demonstrate the states needed for the first slice. A Fastify contract test and clean migrations with synthetic seed pass. |
| 3 | Assemble guest/customer entry and staff sign-in/review screens from the kits. Connect customer verification and password reset, staff invitations and password sign-in. Review remaining brand files and ten pilot dossiers with the owners. | Separate staff/customer access checks, approved or outstanding brand files and ten source-linked dossiers. |
| 4 | Compose the draft import, SKU review, media and stock receipt screens. Connect their Fastify commands to the pilot records. Warehouse checks packs, counts, locations and applicable lot/expiry. | A reviewed and received pilot SKU appears on the staging storefront. Incomplete records stay held. |
| 5 | Run the local sample purchase on SQLite and verify the full sandbox purchase, dispatch, refund and restore on staging PostgreSQL. Measure pilot review/build time and re-estimate. | Order and provider references, stock movements, restore result, capacity forecast and blockers. |

### Days 6–10 · Connect the shopping journey

| Day | Work and business input | Exit evidence |
|---|---|---|
| 6 | Connect homepage, navigation and listing cards to approved staging listings. Confirm category wording, support contacts and service claims. | Mobile and desktop storefront use approved data with loading, empty and error states. |
| 7 | Finish name/SKU search, filters, pagination, availability and responsive media. Process batch 1 including the pilots. | Known items are findable and 50 source records are accounted for in intake. |
| 8 | Complete packs, variants and approved public documents. Add human professional review, entitlement and server enforcement. | An eligible buyer can proceed. Pending, revoked and wrong-territory cases are blocked. |
| 9 | Wire guest and account checkout, server quotes, tax, delivery, stock reservation and expiry. Process batch 2. | Quotes match reviewed examples, client price changes and stale stock are rejected, and 100 records are accounted for. |
| 10 | Complete supported Revolut and wallet work. Check device/browser support and success, decline, cancellation and retry. Review merchant route. | Verified provider outcomes for the tested scope and a written decision or blocker for live methods. |

### Days 11–15 · Complete staff, fulfilment and finance workflows

| Day | Work and business input | Exit evidence |
|---|---|---|
| 11 | Complete PayPal capture/refund, verified events and reconciliation. Exercise duplicate and late events. Process batch 3. | One outcome per payment, no duplicate fulfilment or refund, and 150 records accounted for. |
| 12 | Build order queues, holds, allocation, pick/pack and manual carrier booking with tracking entry. Verify carrier and returns procedures. | Staff can dispatch a paid test order and link shipped lines to stock. |
| 13 | Deliver service email, retry, invoices and credit notes. Review seller copy, reviewed tax and refund totals. Process batch 4. | Email and documents match the transaction. 200 records accounted for. |
| 14 | Finish partial shipments/refunds, return quarantine, holds and recall tracing. Rehearse normal and exception orders with staff. | Stock history balances, refunds stay within captured funds and an affected lot can be traced. |
| 15 | Process batch 5, finish stock/sales exports and settlement exceptions, and review delivery capacity and provider decisions. | 250 planned records accounted for or the verified total documented. Remaining effort and scope decisions are recorded. |

### Days 16–20 · Audit catalogue and quality

| Day | Work and business input | Exit evidence |
|---|---|---|
| 16 | Finish approved seller, delivery, returns, privacy and other policy pages. Apply canonical URLs, metadata, structured data, sitemap and environment-specific indexing. Finish finance/support exports. | Accurate content reviewed by owner. Staging stays out of indexing. |
| 17 | Wire consent and agreed basic measurement. Separate service messages from marketing. Validate the eligible feed and record Merchant Center review status. | Consent network tests pass and sample, held and channel-ineligible records stay out of the feed. |
| 18 | Audit all source records, verify sellable counts and exercise an additional staging SKU from draft to published through staff tools. | Source total equals approved plus held plus excluded/duplicate. A new SKU needs no code deploy. Test data stays out of production. |
| 19 | Run consumer, professional and staff browser/integration tests. Verify concurrent last-unit reservations, duplicate provider events and bounded refunds against PostgreSQL alongside the local SQLite checks. | Critical paths have results linked to feature IDs. Defects ranked and owned. |
| 20 | Audit accessibility, search, performance, representative load, security, privacy and recovery. Confirm incident contacts and targets. | Reproducible reports, measured restore results and remaining blockers. |

### Days 21–25 · Accept and release

| Day | Work and business input | Exit evidence |
|---|---|---|
| 21 | Run business acceptance and train catalogue, warehouse, support and finance staff. Each role performs its tasks using staging. | Signed staff walkthrough results and standard operating procedures. |
| 22 | Protect correction time for release blockers. Retest fixed branches and the purchase-to-refund journey. | Launch blockers closed with evidence or raised for the go/no-go decision. |
| 23 | Rehearse Hostinger deployment, migrations, TLS, routes, secrets, mail, rollback and restoration. Exercise authorised live payment/refund smoke tests when the merchant and scope are approved. | Release rehearsal record, restore and rollback proof, and live smoke results or outstanding gate. |
| 24 | Freeze unrelated changes. Reconcile opening stock, approved listings, territories, payment and feed scope. Owner and technical lead decide go, eligible subset or hold. | Signed decision with build reference, SKU count, allowed methods and destinations, and named responders. |
| 25 | After go approval, open checkout, watch first payments/orders/stock and supervise dispatch, messages and support. Reconcile at day end. If held, keep staging ready and schedule the next gate review. | First-order release record or dated hold record, and named coverage windows for the first 72 hours. |

## Acceptance for all 20 features

Record a build reference and test result for technical acceptance. Record the separate owner, product or provider decision where activation requires it.

| Feature | Evidence that closes it |
|---|---|
| F01 Responsive store | Owners approve the integrated desktop and phone journey, asset usage and mobile error/loading states. Editable brand handover is complete. |
| F02 Discovery | Name/SKU search, essential filters, pagination and available/out-of-stock states work with approved data. |
| F03 Product pages | Approved listing matches the actual item, pack and variant, price/tax, required documents and delivery terms. |
| F04 Customer identity | Guest purchase, email verification/reset and saved addresses work. Customers only access their own account and orders. |
| F05 Professional purchasing | Human review and entitlement changes are auditable. Ineligible purchasers fail server checks. |
| F06 Basket and checkout | Authoritative quotes reject changed prices, unavailable quantities and invalid destinations. Last-unit race and reservation expiry preserve stock. |
| F07 Revolut and wallets | Provider eligibility, supported devices, verified success/fail/retry and approved live smoke are recorded for the supported scope. |
| F08 PayPal | Verified capture and refunds reconcile. Duplicate, late and failed events leave consistent orders. Required live approval is recorded. |
| F09 Information and email | Reviewed seller/policies and transaction terms are visible. Confirmation, dispatch and refund email match the order and retry safely. |
| F10 Search, accessibility and consent | Audits, indexing and structured data pass. Consent network tests pass and ineligible items stay out of the feed. |
| F11 Staff workspace | Staff invitations, password sign-in, role and direct API access checks, deactivation and audit history pass. |
| F12 Products and imports | Create/edit/archive, draft preview, duplicate detection and repeat import work. Staff can add a new product independently. |
| F13 Images and documents | Approved responsive variants reach R2. Validation and access tests show private evidence stays protected. |
| F14 Stock and traceability | Receipt, adjustments, reservations, lot/serial/expiry and quarantine are traceable. Held and expired stock remain unavailable and concurrent orders cannot oversell. |
| F15 Orders and dispatch | Paid, held and failed queues, allocated stock, pick/pack, tracking and relevant partial shipments are traceable. |
| F16 Returns and refunds | Authorised full/partial refunds stay within captured balances. Quarantine, holds and recalls preserve stock and order history. |
| F17 Finance | Immutable order/tax records, invoices, credit notes, exports and settlement exceptions are traceable to payment and refund references. |
| F18 Approval controls | Draft, approved and held states separate territory, buyer, payment and feed eligibility. Old baskets or URLs cannot buy a suspended item. |
| F19 Hosting and recovery | TLS, private database, backups, secret custody, logs and alerts are configured. Clean restore and rollback prove order and stock recovery. |
| F20 Staff handover and release | Staff perform receipt through refund and reconciliation. Owner signs acceptance, release decision and coverage. Operating and recovery guides are handed over. |

## Inventory, go/no-go and capacity

**Reconcile the actual warehouse list.** Confirm whether the reported 250 means products, SKU records or units. Map each source row to its SKU/variant and count physical units separately. Preserve the intake targets of 50, 100, 150, 200 and 250 on Days 7, 9, 11, 13 and 15, with the ten pilot records inside the first batch. If the verified source total differs, document the variance and agree the adjusted target. Track commercial and compliance review, hold reason, reviewer and next action. Review quantity, ownership, pack, manufacturer reference, labels and evidence, supplier and image rights, pricing/tax, locations and relevant lots/expiry, and destination/buyer/payment/feed eligibility. [Original catalogue workstream](UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md#the-250-product-warehouse-workstream) · [SKU approval form](../templates/SKU_APPROVAL.md) · [Supplier qualification form](../templates/SUPPLIER_QUALIFICATION.md)

Distinguish medical devices, IVDs, PPE, biocides, medicines and ordinary goods. Approve GB, NI and later European destinations separately. Keep prescription-only medicine activation pending its separate business and specialist decision. [Category gates](../analysis/05_CATALOGUE_AND_CATEGORY_GATES.md) · [MHRA medical-device guidance](https://www.gov.uk/guidance/regulating-medical-devices-in-the-uk)

| Day 24 gate | Minimum evidence |
|---|---|
| Seller and buyer terms | Legal seller, approved sales territories and reviewed price, delivery, seller, terms and confirmation. [GOV.UK online selling](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) |
| Products and operations | Opening stock reconciled, every live SKU approved, held items blocked, and trained staff demonstrate delivery, returns and applicable recall handling. |
| Payment and finance | Approved merchant and catalogue scope. Verified capture, failure, refund and reconciliation. Provider-controlled payment entry keeps card details out of store data and logs. Checkout blocks baskets with no supported method. [Revolut UK Merchant policy](https://help.revolut.com/business/help/merchant-accounts/setting-up-a-merchant-account/prohibited-and-restricted-industries-business-models-for-a-merchant-account/) · [PayPal UK Acceptable Use Policy](https://www.paypal.com/uk/legalhub/paypal/acceptableuse-full) |
| Quality and recovery | Critical workflows, staff sign-in, security, stock and payment tests pass. Monitoring, backup restore, rollback and named incident coverage are ready. Close launch-blocking defects. |
| Search and channel | Agreed accessibility, SEO and performance evidence is recorded. The internal feed excludes ineligible products. Merchant Center acceptance stays separate and external submission can remain disabled. [Google Merchant healthcare policy](https://support.google.com/merchants/answer/6150151?hl=en-GB) |

Supporting public sources were checked on 30 November 2026. Scope is UK merchant payments for Revolut and PayPal, medical devices and IVDs in GB/NI/EU for MHRA, UK online selling for GOV.UK, and healthcare listing rules by destination for Google. Recheck the applicable requirements and verify the actual merchant and SKU decisions before launch.

- **Capacity.** The original envelope is 200–240 developer hours plus about 42–83 separate catalogue person-hours at an assumed 10–20 minutes per record, before photography, specialist assessment and delays. Re-estimate at Days 5 and 15 using measured throughput and the staffed calendar. Assign capacity or adjust timing if the work exceeds it. Keep Days 19–24 available for verification, acceptance and corrections. [Original delivery assumptions](UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md#a-shared-delivery-team-every-day)
- **Quality targets.** Confirm the original proposed Lighthouse SEO 100 for audited public templates, median performance of at least 90 mobile and 95 desktop, 85 mobile at checkout with provider scripts, and manual WCAG 2.2 AA checks. Agree recovery targets before rehearsal and record the availability of field performance data separately. [Technical verification matrix](UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md#verification-matrix-and-definition-of-done)
- **Scope and failed gates.** Manual carrier booking, stock receipt entry and export-based accounting fit the original Phase 1. Automatic connectors, advanced trade features and marketing automation remain later work. With explicit owner approval, an independently eligible assortment or method mix may open. Keep unmet original features and held products visible as open work. If seller, payment, stock integrity, safe fulfilment or critical security gates fail, keep checkout closed. During launch, pause new checkout if stock or money cannot be reconciled, preserve accepted orders and follow the rehearsed recovery procedure.
- **Handover.** Deliver the accepted source revision and lockfile, API contracts and migrations, secret-free configuration, brand assets and rights inventory, reconciled catalogue and stock, test and approval evidence, owner-controlled service inventory, staff guides, release/rollback/restore procedures and the backlog of held products and open features.
