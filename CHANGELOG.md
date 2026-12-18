# Changelog

## 2026-12-08 17:02 (Asia/Shanghai) · Local catalogue draft import

- Imported 20 sourced product drafts into local WorkSpace, with seven Human, seven Dental and six Veterinary records. Saved product specifications, source links, pack details and observed prices for staff review.
- Imported three distinct reference photos for each SKU through the catalogue media API. Verified all 60 square WebP masters, their display sizes and the draft access rules.

## 2026-12-08 16:05 (Asia/Shanghai) · Delivery profile startup migration

- Added and populated the missing delivery profile name key on existing databases before seeding the default profile. Preserved saved settings and product assignments. A regression test covers the earlier table layout and repeated startup.

## 2026-12-08 15:56 (Asia/Shanghai) · Product delivery profiles

- Replaced the free-text field with a Tilework selector that defaults to Standard parcel. Existing product assignments carry over.
- Added delivery profile management under Settings → Delivery. Market preview and checkout check compatible services across product profiles and apply the destination’s configured rates.

## 2026-12-08 13:37 (Asia/Shanghai) · Markets, Country Data and VPS assets

- Added country-linked markets with Draft, Open and Paused states, per-SKU prices, checkout previews, tax, delivery, returns, payment methods and buyer rules. Catalogue review uses configured destinations. Checkout records the order currency and returns terms.
- Bundled 249 MobiOrbit country and territory records and their licensed flags. Added editable Country Data, flag upload and Media Library selection, bundled flag restoration and change history.
- Added optional flag installation and verified private Media Library restoration for a VPS migration. [Deployment steps](infra/README.md#load-country-reference-assets-on-the-vps)

## 2026-12-08 13:13 (Asia/Shanghai) · WorkSpace card shadows

- Applied a shared soft shadow to square WorkSpace cards and panels, including the Overview setup panel and attention queues, Delivery Settings and Media Library tiles.

## 2026-12-08 13:09 (Asia/Shanghai) · WorkSpace scrollbars

- Added thin teal scrollbars with transparent tracks to the staff sidebar, scrollable panels and dialogs. The thumb appears during scrolling, hover and keyboard focus, then fades without shifting the layout. Touch and high-contrast modes use native scrollbars.

## 2026-12-08 11:45 (Asia/Shanghai) · WorkSpace redesign and operations

- Redesigned the staff admin with square Tilework controls, a deep pine shell, clearer table labels and responsive Settings navigation. Added interactive HTML, CSS and JavaScript [mockups for Overview, Catalogue and Delivery](dev/admin/workspace/index.html).
- Added an operations overview with role-specific queues and search for products, orders and lots. Catalogue links preserve filters, sort, page and page size. Product review, stock, finance and order links open the relevant record.
- Grouped delivery rates by destination and recorded the named reviewer, reason and policy changes. Added store identity, staff profiles, preferences, role assignment, staff recovery and individual session revocation.
- Added a filterable Activity Log with administrator CSV export and a System Status area for payments, mail, the worker heartbeat, media checks and verified database backups. The pending-refund queue opens the order and records the refund result in Activity Log.
- Added staff notifications with persistent read state and preferences. Bug reports capture page and request context, private screenshots, discussion, ownership and status through independent verification.
- Named new product uploads and edited copies `{product-slug}-{sku}-{sequence}.webp`. The staged gallery previews the name before SKU assignment. Per-product sequence allocation remains stable through retries, withdrawal and main-image changes.

## 2026-12-08 11:04 (Asia/Shanghai) · Square product photo uploads

- Product forms and Media Library uploads automatically fit each photo proportionally on opaque white, preview the original and output dimensions, and prepare a 1000 × 1000 px WebP. Private originals and editable layers are retained.
- The API applies the same output rule to direct uploads and older clients. Crops stay clipped to the chosen frame before white padding is added. The aspect ratio selector retains the chosen preset when the canvas already has that ratio.

## 2026-12-08 10:20 (Asia/Shanghai) · Tool-rail image editor

- Product uploads and Media Library edits open in a full-page Tile UI editor with a left tool rail, contextual settings, editable layers and session history.
- Fresh upload edits fit the source to a 1000 × 1000 px canvas. Saved edits retain their dimensions. Added four canvas presets and reusable named sizes stored in the browser.
- Verified the admin build, desktop and mobile upload review, crop handles, layers, history, custom presets and library draft recovery using browser fixtures.

## 2026-12-08 10:07 (Asia/Shanghai) · Image editor mockups

- Added [Canvas-first](dev/admin/index.html) and [Tool rail](dev/admin/tool-rail.html) as standalone Tile UI prototypes. Both use the same catalogue photo and return edits to image review.
- Verified crop handles, rotation, resize, undo, redo and the review round trip by opening the HTML directly at 1440, 390 and 320 pixels wide.

## 2026-12-08 09:53 (Asia/Shanghai) · Full-page upload editor

- **Edit image** opens a full-page Tile UI workspace from product authoring and Media Library upload review. **Done** applies the edit and returns to the same file. **Review** and Escape return to the review dialog and restore keyboard focus.
- The upload queue and unsaved product fields stay in place while the editor is open. Verified the admin build and desktop, mobile and theme preview flows using browser fixtures in the running WorkSpace.

## 2026-12-08 00:36 (Asia/Shanghai) · WorkSpace image review and editing

- Added batch image review to product authoring and Media Library folders. Staff see original and optimised dimensions, choose a crop preset or edit manually, then confirm each file. Product form uploads are staged until the draft is saved.
- Added a square Tile UI editor with an edge-to-edge canvas, crop, resize, rotate, flip, guides, colour adjustments, layers, undo and redo, and WebP, PNG and JPEG downloads. The library restores local edits in the same browser and saves copies to the existing SKU folder.
- New uploads keep the original and layer sources private. The API stores an optimised WebP up to 2,048 px on the longest side and serves 245, 500, 750 and 1,000 px variants where the image supports those widths. Older uploads open from their saved WebP.
- Verified the admin and storefront builds, SQLite and PostgreSQL API suites, desktop and mobile review and editing, storefront image revalidation, and backup and restore of variants and editable sources.

## 2026-12-07 23:49 (Asia/Shanghai) · Product editor header and URL slug control

- Unified the Add product and Edit product headers. Back to catalogue sits above the title and Save draft or Save changes aligns to the right. On narrow screens, both actions share the row above the title.
- Joined the square pencil button to the URL slug field with a shared border and matching height. Activating it with the mouse or keyboard unlocks the slug and focuses the input.
- Verified the admin build and WorkSpace browser suite, including the shared header and pencil alignment at 320 px.

## 2026-12-07 21:30 (Asia/Shanghai) · Product editor fulfilment and authoring

- Added Own stock and Dropshipping, with a private supplier SKU or article number and source URL for dropshipping. Dropshipping checkout requires a supplier fulfilment integration.
- New WorkSpace drafts receive an `SMH`, `SMD` or `SMV` SKU from a shared six-digit sequence. Generated slugs preserve the meaning of superscripts and subscripts and strip trademark symbols. The pencil unlocks the slug for manual entry.
- Contained SKU matches separately sellable packs by department, family, variant and inner pack level. WorkSpace fills a unique match, offers a choice when several packs match and allows a pack with no separately sold contents.
- Added a square Tile UI rich-text editor and storefront rendering for headings, bold, italic, lists and links. Verified desktop and mobile WorkSpace, the connected storefront, and the SQLite and PostgreSQL API suites.

## 2026-12-07 18:32 (Asia/Shanghai) · WorkSpace first-run setup and catalogue consolidation

- Added Quiet Clinical first-run setup with square Tilework controls, Super Admin creation, regular staff sign-in and links to delivery settings, catalogue structure and invitations.
- Production setup uses `ADMIN_SETUP_TOKEN` over HTTPS. Account creation and completion share one transaction. Verified invalid tokens, simultaneous submissions, sign-in, staff invitations and the setup lock after restart and token rotation on PostgreSQL.
- Consolidated WorkSpace into Human, Dental and Veterinary with 25 categories, 103 subcategories and 580 types. Verified all 20 SKUs and 10 file links on a copy of the earlier database, and checked authoring and catalogue filters in the browser.
- Reset local development SQLite and restarted WorkSpace at `http://127.0.0.1:5175`. Verified the setup screen and zero accounts, products, lots, orders and media records. A verified snapshot is at `.local/backups/before-workspace-first-run-reset-20261207T102919166Z.sqlite`.

## 2026-12-07 15:34 (Asia/Shanghai) · Local development database reset

- Replaced the local SQLite database with a fresh schema after verifying the recovery backup in `.local/backups/before-local-database-reset-20261207T073331405392Z.sqlite`.
- Restarted WorkSpace on 5175, the storefront on 3001 and the API on 4100 with demo seeding and automatic staff creation disabled for this run. Verified SQLite integrity and zero staff accounts, products, stock lots, orders, media records and taxonomy assignments.

## 2026-12-07 04:58 (Asia/Shanghai) · Product editor header, Tile UI checkboxes and media folders

- Redesigned the Edit product toolbar as a sticky, square Tile UI header with product name, SKU, publication badge and Save changes. Added a draft notice when staff edit an approved product.
- Applied the shared Tile UI checkbox to WorkSpace forms and verified label clicks, checked and unchecked states, disabled styling and keyboard focus.
- Added SKU-backed Media Library folders with existing uploads, file counts, search, grid and list views, sorting and folder-targeted uploads. Image editing can return directly to the source folder.
- Verified the admin build, 27 API tests, four worker tests and the WorkSpace browser suite. Checked the live folder grid and product header at desktop and mobile widths.

## 2026-12-07 03:26 (Asia/Shanghai) · Square product editor fieldsets

- Applied the Tile UI radius to Compatibility and Specification entries. Verified newly added entries on desktop and mobile and added a browser regression check.

## 2026-12-07 02:35 (Asia/Shanghai) · Square corners across WorkSpace

- Set the admin radius token to zero and applied it to Tile UI, the Publication readiness shortcuts, product editing controls, catalogue badges and shared overlays.
- Verified square corners in the running app on desktop and mobile. The admin production build passed.

## 2026-12-06 23:41 (Asia/Shanghai) · Praxisdienst catalogue taxonomy import

- Matched all 353 Human navigation entries in the supplied homepage HTML to the public source and extracted the complete Dental and Veterinary navigation trees. Recorded source links, display-name mappings and icon keys in the [navigation audit](docs/research/PRAXISDIENST_TAXONOMY.md).
- Imported 709 classification nodes into the local SQLite database and reused the existing Dental and Veterinary departments. The imported branches contain 25 categories, 103 subcategories and 580 types.
- Verified all 711 paths, compared existing product records and assignments against the verified SQLite backup, and confirmed repeat import would add zero rows. WorkSpace displayed the branches on desktop and mobile.

## 2026-12-06 23:29 (Asia/Shanghai) · WorkSpace close icon alignment

- Centred the × in the shared Tile UI close and dismiss buttons. Verified both axes, hover colours and keyboard focus in Review standard delivery at desktop and mobile widths.

## 2026-12-06 23:06 (Asia/Shanghai) · Four-level catalogue structure

- Added Department, Category, Subcategory and Type to WorkSpace. Staff with catalogue permissions can create entries, edit their names and choose from 20 React Icons. The product editor can create missing classifications while keeping the current form open.
- Mapped existing records to their departments, added branch-aware catalogue filters, and kept department slugs stable when names change. The storefront department pages surface branches with approved products for the selected destination.
- Verified the admin build, storefront typecheck, 27 API tests, four worker tests and desktop and mobile browser workflows, including inline creation, assignment persistence and storefront browsing.

## 2026-12-06 22:08 (Asia/Shanghai) · Catalogue categories in the running dev stack

- Restarted the existing local stack on the same ports so WorkSpace could reach the new catalogue categories endpoint.
- Enabled automatic API reloads when its source files change. Verified that the API reloaded independently of the storefront and WorkSpace, then confirmed all eight categories, category filtering and stock sorting in the live staff browser.

## 2026-12-06 22:00 (Asia/Shanghai) · WorkSpace sign-in, close controls and compact catalogue

- Implemented the Quiet Clinical staff sign-in with the approved stethoscope and penlight still life, a warm ivory form, Tile UI fields, full-width sign-in, password visibility and the existing invitation flow. On narrow screens, the form takes the full width.
- Standardised WorkSpace close and dismiss controls with a red surface, deeper red on hover, white labels and visible keyboard focus.
- Implemented the approved compact catalogue with separated price, stock and publication columns, visible Edit and a role-aware More menu. Added category and publication filters, server-side sorting and eight SKUs per page. Quantities from one through five display as low stock.
- Verified the admin production build, all 26 API tests and the desktop and mobile staff browser smoke test. The browser test covers authentication errors and invitations, catalogue sorting and filtering, row-action focus and delivery review dismissal.

## 2026-12-06 21:36 (Asia/Shanghai) · Catalogue design mockups

- Created a compact SKU table, a table with a product details pane and an expandable product-family view in [the catalogue design review](dev/designs/admin/catalogue/index.html).
- Used standalone HTML, CSS and JavaScript with 18 shared sample SKUs across eight departments. Each layout shows price, stock and publication status separately.
- Verified local file loading, keyboard navigation, filtering and preview edits in Chromium at desktop and mobile widths.

## 2026-11-16 interactive storefront mockup

- Implemented the requested local design in `dev/designs/web/`, with a provisional Medora identity, responsive customer storefront, 20 illustrative products, nine categories and original local SVG artwork.
- Added collection/search/filter/sort/pagination, product options, basket, simulated checkout/confirmation, saved items, demo account/orders/reorder/address/preferences, professional application, help/contact/guides and draft policies.
- Shared sample stock and money rules across all screens, gated restricted/unavailable products and unsupported destinations, and avoided real payment/credential collection. Production Next.js and backend choices remain separate.
- Added a dependency-free Node preview server, launch instructions and 16 passing automated commerce/route/event tests. Browser visual/mobile/keyboard verification remains open because browser/native automation was unavailable; no production launch acceptance is claimed.

## 2026-11-16 development workspace organization

- Grouped planning documents, analysis, evidence, models, templates, content and registers under docs/; indexed current deliverables and separated superseded one-sheet material.
- Added documented apps/, packages/ and infra/ locations for future implementation, a concise root README and a development handoff; no application code or library selection was introduced.
- Moved builders to scripts/, corrected repository paths and links, and made generated project-plan page-map paths portable. Added tooling dependency pins, ignore/editor conventions and a workspace checker.
- Preserved all 814 original files, including PDF previews/bundled tools in .local/, with a destination/hash manifest and local original-file backup. Updated project memory, decisions and open questions.
- Verified local links, JSON, Python syntax and artifact hashes; ran all eight existing scripts in a separate copy. All six current PDFs retained page counts and the financial outputs matched. See docs/development/VALIDATION.md.


## 2026-11-09 collaborative 25-day execution plan

- Added a 17-page dedicated development/launch plan: Day 1 co-design workshop, proposed brand/packaging asset pack, 20 feature groups and 25 daily build/client/evidence cards.
- Recorded the user's reported 250 warehouse products, with explicit SKU-count/evidence assumptions, parallel five-batch intake and a reusable new-product workflow.
- Preserved the one-page overview, prior illustrative Day 0/date convention and conditional release gates; created editable Markdown/Python plus JSON feature/day/source/page registers.
- Rechecked relevant official brand/device/ecommerce/channel references, rendered all PDF pages and reviewed the layout. No store, real artwork or external account was created or published.

## 2026-11-09 detailed technical specification

- Created a separate 47-page technical handbook with 39 sections and acceptance requirements, 11 diagrams/interface illustrations, linked contents, 40 outline entries and 49 dated/scoped references.
- Defined proposed frameworks, customer journeys, secure customer/staff authentication, roles, admin operations, logical data model, REST contracts, stock/payment transaction rules, media processing and background jobs.
- Specified measurable SEO/performance/accessibility targets, Merchant feed controls, deployment, recovery, cost constraints, four-phase delivery and release evidence.
- Added editable Markdown/Python, JSON source/page/requirement registers and a repeatable PDF generator. Preserved the earlier proposal and detailed business plan.
- Rendered all pages with Poppler and visually reviewed the entire document plus full-size key pages. Local documentation only; no application implementation, deployment or external sending.

## 2026-11-09 illustrated client proposal

- Updated the proposal cover banner to UNITED KINGDOM FIRST / EUROPE NEXT and the title to Medical E-commerce; widened the banner to fit.
- Created a separate 20-page proposal with 90 vector icons, banners, architecture/roadmap graphics, the supplied portrait and contact links. Preserved the detailed 27-page plan.
- Used the user's assumed 15 November kickoff and calendar-month-plus-10-day cadence to calculate four release dates; kept the Day 25 feature plan to one page.
- Omitted development fees; added explicit human-hour/token estimates for seven supporting AI roles and calibration guidance.
- Added a lean USD platform cost model, upfront/renewal/tax sensitivities, sales contribution scenarios and a six-month trading review without a sales guarantee.
- Refreshed primary requirements/provider evidence and added dated/scoped source records, editable content and a repeatable generator. No application deployment or external sending occurred.

## 2026-11-08 corrected full-document format

- Corrected the assistant's whole-project one-page interpretation: the user requires detailed multi-page documentation, with only the Day 25 launch plan brief and on one page.
- Created the 27-page project plan, navigable responsive HTML, Markdown text and a launch-only one-page extract (page 19 of the full plan).
- Added editable content and a reproducible full-document generator, with PDF contents/bookmarks and a source appendix carrying checked dates and applicability.
- Superseded the earlier whole-project one-sheet in current memory, README and proposal links without treating the mistake as a changed business scope.

## 2026-11-08 Day 25 one-page brief

- Recorded the user's first-selling-phase target of Day 25 and immediate one-page PDF format, with expanded pages later.
- Created a designed A4 PDF and responsive HTML brief covering initial scope, UK routes, selling process, budget, implementation, later features/exclusions and growth ideas.
- Added analysis/23, transparent budget inputs/calculated outputs and a repeatable PDF/HTML generator.
- Refreshed Hostinger, R2, email-example and payment pricing; replaced earlier cost envelopes with a clearly unapproved latest-topology example.
- Kept licences, products, payment approval, stock and fulfilment as parallel business dependencies. No live store was built or published by this documentation task.

## 2026-11-08 messaging and proposal gaps

- Added detailed email/WhatsApp/SMS feasibility, lifecycle journeys, consent/suppression, CRM/admin integration, deliverability and cost drivers in analysis/21.
- Added a proposal gap register distinguishing absent scope from existing high-level requirements, with launch priorities and optional features.
- Expanded the proposal and master selling register; aligned architecture, memory, decisions, open questions and historical budget qualifications.
- Checked official WhatsApp/Google policies and current indexed ICO guidance, recording access limits. No messaging vendor was selected, customer data imported or messages sent.

## 2026-11-08 proposal and buyer clarification

- Confirmed launch support for consumers and verified professional/business customers; prescription medicines explicitly remain undecided with a separate requirements/decision path.
- Recorded regular React admin/Next.js/PostgreSQL direction and kept the API framework open.
- Added a client discussion proposal covering UK product routes, consumer rights, Google policies/campaigns, privacy, VAT, operations, technical scope and acceptance dependencies.
- Added an architecture recommendation comparing NestJS/Fastify and plain Fastify, with admin, inventory, payments and Hostinger design implications.
- Refreshed primary-source evidence and aligned memory, assumptions and open questions. No app, provider onboarding, licence application, external sending or deployment was performed.

## 2026-11-08

- Confirmed the owners selected a single-retailer own-stock business rather than a multi-vendor marketplace; removed that model ambiguity from open questions.
- Recorded the commissioned-developer role and new non-dropshipping supplier brief.
- Attributed the reported old Economed catalogue, scraping, Google enforcement and closure history without treating it as verified.
- Superseded Cloudflare frontend hosting with Hostinger and recorded Revolut/wallets/PayPal requirements with Stripe excluded.
- Marked prior hosting/payment budgets and token estimates as requiring scope review; retained their history.
- Kept the current activity at discussion/research, with no implementation started.

## 2026-11-07

- Established repository-local memory, decision, assumption and open-question records.
- Recorded confirmed full-catalogue ambition, mixed UK/EU sourcing, UK-first launch and later European expansion.
- Added 16 analysis documents, five reusable research templates and a source register.
- Preserved the earlier Economed investigation as separate dated context.
- Added an assumption-led financial calculator and generated scenario report.
- Documented outstanding commercial validation and specialist legal/tax/product review requirements.
- Recorded the user's Cloudflare Next.js / Hostinger KVM 4 hosting direction and added assumption-led frontend cost scenarios with current Cloudflare sources.
- Recorded upload-time image optimisation, excluded the on-demand transformation illustration from the active budget, and separated prepared-image storage/delivery options.
- Recorded Cloudflare domain registration and added a combined technical-running-cost budget, including upfront-versus-monthly cash treatment and separate payment fees.
- Recorded R2 selection and added Standard storage examples beyond the free allowance, with request overages separated from bandwidth.
- Added a provisional AI development token estimate, module breakdown, accounting definitions and pilot-calibration plan; recorded that models will be used alongside the user.
