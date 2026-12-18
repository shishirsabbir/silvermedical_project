# Silver Medical project status

Reviewed 30 November 2026. Silver Medical has a working customer storefront preview. Production integration and first-sale readiness are still open.

Later on 30 November, the user selected Fastify for the API, SQLite for local development and component-first delivery for both interfaces. A fixture-driven React staff theme now accompanies the storefront. The observations below describe the earlier review. [Current completion plan](../plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md) · [Admin theme](../../apps/admin/README.md)

## Confirmed direction

The owners selected The Silver Edit and the silver interlocking emblem with the SilverMedical wordmark. The business is a UK-first, own-stock retailer serving consumers and verified professional or business buyers, with mixed UK/EU sourcing, a full-range catalogue ambition and later European expansion. `silvermedical.co.uk` is the supplied domain. Prescription-only medicine activity and initial Northern Ireland coverage remain open. The production direction is Next.js, a React admin and PostgreSQL on Hostinger, with Cloudflare R2 for object storage. The project has separately prepared a Cloudflare Workers client preview. [Decision log](../../memory/DECISIONS.md)

## Implementation and release evidence

| Area | Observed status on 30 November |
|---|---|
| Customer storefront | The Next.js app and shared UI implement the selected design, eight departments and ten sample SKUs. Browser-local journeys cover discovery, buyer accounts, professional applications, basket, checkout, simulated payments, tracking, returns and order-message previews. F01–F10 have frontend coverage. Sale acceptance still depends on approved data, server enforcement and live integrations. |
| Staff and commerce services | Admin, API, worker, database and contract packages are placeholders. F11–F20 remain substantially open, including staff permissions, imports and product approval, authoritative stock and traceability, order fulfilment, refunds, reconciliation and recovery. The API framework, ORM and authentication libraries remain undecided. |
| Catalogue and operations | The user reported 250 warehouse products. The repository has no verified item-level stock list or confirmed count of distinct SKUs, quantities and eligible listings. The legal seller, supplier and listing evidence, fulfilment ownership and procedures, and launch geography need confirmation. Commercial inputs still need supplier quotes and delivered-basket economics. |
| Deployment and version control | Local `main` pointed to `7814e82`, the 22 November Cloudflare build configuration fix. The approved-logo and wordmark revision was present in uncommitted local changes when review started. The deployed preview URL and its revision were unverified. An HTTPS check of the supplied domain could not establish a reachable storefront. Domain control and production hosting readiness remain unverified. |
| Schedule | The owner-facing 25-day first-selling target is measured from the agreed start. The plan's 15 November kickoff and 10 December 2026 release are illustrative. An agreed kickoff, a confirmed selling date and evidence of the Day 5 integrated transaction were not found in the project records. |

[Storefront handoff](../../apps/storefront/README.md) · [Development handoff](../development/README.md) · [25-day plan](24_25_DAY_DEVELOPMENT_PLAN.md) · [Feature register](../registers/DAY_25_FEATURE_REGISTER.json) · [Release gates](15_LAUNCH_PLAN_AND_GATES.md)

On the local working tree, `npm run typecheck`, `npm run build` and `python scripts/check_workspace.py` passed. The Cloudflare Workers bundle built and passed Wrangler's deployment dry run. The Chromium shopping regression passed at 390 px and 1440 px against the production-mode Next.js build. It exercised the design gallery, basket persistence, guest checkout, payment decline and retry, tracking, return, refund and message previews. [Shopping regression](../../scripts/qa/check_shopping_journey.py)

## Payment and market checks

| Source | Checked | Scope and observed finding |
|---|---|---|
| [Revolut UK Merchant policy](https://help.revolut.com/business/help/merchant-accounts/setting-up-a-merchant-account/prohibited-and-restricted-industries-business-models-for-a-merchant-account/) | 30 November 2026 | UK Merchant accounts. Published prohibited industries include medical devices, including needles. The policy separately lists medical and dental device manufacturers under restricted businesses. |
| [PayPal UK Acceptable Use Policy](https://www.paypal.com/uk/legalhub/paypal/acceptableuse-full) | 30 November 2026 | UK merchant payments. The policy dated 12 October 2026 lists prescription items and products classified as medical devices among activities that require prior approval. |
| [MHRA medical device guidance](https://www.gov.uk/guidance/regulating-medical-devices-in-the-uk) | 30 November 2026 | Medical devices and IVDs in Great Britain, Northern Ireland and the EU. The guidance distinguishes the market rules for each. |

The Revolut finding calls into question the planned Revolut and wallet route for any launch items classified as medical devices. Confirm the intended merchant and actual assortment with providers before selecting a live payment route. Website sale, buyer eligibility, merchant acceptance and shopping-feed eligibility each need their own evidence. [Open questions](../../memory/OPEN_QUESTIONS.md)

## Next milestone

Run two tracks together. The owners identify the legal seller, provide the warehouse export and product evidence, and confirm the intended territory and merchant route. Engineering selects the first integration stack and proves one representative product from staff intake and approval through PostgreSQL stock reservation, sandbox payment, dispatch and refund. Use that result and the verified stock list to size the remaining work and rebaseline the selling date.
