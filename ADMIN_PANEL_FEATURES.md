# Silver Medical admin panel features

Reviewed 4 December 2026 against the local staff app, Fastify routes and the [25-day completion plan](docs/plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md). This is the review list for building a single staff workspace that can operate the store and manage what customers see. Use a feature ID such as **CMS-01** to request a feature.

**Local** means the current workspace and API support the listed workflow with development data. **Partial** means a narrower workflow exists. **Planned** means the admin capability is still to build. **Conditional** means activation requires a separate business, product, market or provider decision. These labels describe the code and approval dependencies as of the review date.

## 1. Workspace and daily operations

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| WS-01 | Workspace and navigation | Local | Sign in to the Tilework interface, open a direct link, navigate from desktop or phone and see the work areas available to the signed-in role. |
| WS-02 | Operational dashboard | Partial | See catalogue drafts and find products today. Add role-specific counts and queues for orders, stock, buyer reviews, refunds and failed jobs with links to the underlying records. |
| WS-03 | Global search | Partial | Extend lookup by product name and SKU with order reference, customer, supplier, batch, serial and support case search. Apply permissions to suggestions and results. |
| WS-04 | Work queues and saved views | Planned | Filter, sort, save and share permitted table views. Assign cases, record due dates, and receive alerts for ageing work. |
| WS-05 | Bulk operations | Partial | Extend CSV draft intake and exports with selected-record previews, validation, reason capture, per-row outcomes and safe retry. Sensitive approvals stay individually reviewable. |

## 2. Staff, roles and audit

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| IAM-01 | Staff sign-in and invitation | Local | Use work email and password, enrol through a single-use invitation, sign out and deactivate a staff member. |
| IAM-02 | Role and permission model | Partial | Extend the current role checks to an owner-reviewed permission matrix covering each read, write, export and approval, with exceptions for sensitive data. |
| IAM-03 | Staff lifecycle and sessions | Partial | Resend or revoke invitations, recover access through the agreed process, review and revoke sessions, change roles and transfer account ownership safely. Password sign-in follows [D054](memory/DECISIONS.md). |
| IAM-04 | Approval and audit trail | Partial | Review actor, timestamp, reason and prior values. Add searchable audit exports, approval queues, and separate requester/reviewer controls where the owner requires them. |
| IAM-05 | Sensitive actions | Planned | Apply configurable authority limits to refunds, exports, inventory adjustments, publication and go-live. Verify permission and state again when an action is submitted. |

## 3. Catalogue and product information

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| CAT-01 | Product and SKU editor | Local | Create, search and edit draft product records with SKU, URL, department, name, description, manufacturer reference, pack, price, tax and access settings. |
| CAT-02 | Families, variants and identifiers | Partial | Manage family and variant fields today. Add variant matrices, structured attributes, barcodes, packaging hierarchies, pack conversions and validation across variants. |
| CAT-03 | Categories, brands and collections | Planned | Manage the category tree, navigation labels, brand/manufacturer records, curated ranges, display order and product membership. |
| CAT-04 | Specifications and product relationships | Planned | Edit searchable specifications, documents, accessories, compatibility, replacement products, cross-sells and recommended alternatives. |
| CAT-05 | Product lifecycle | Partial | Draft, approve, hold or archive. Add future-dated changes, approval previews, change comparison, cloning and controlled discontinuation with redirects. |
| CAT-06 | Product content and locale | Planned | Maintain territory/language-specific names, units, attributes, warnings and editorial copy with per-market preview and translation review. |
| CAT-07 | Imports and data quality | Partial | Dry-run and commit draft CSV intake. Add field mapping, supplier file staging, duplicate matching, update previews, job history and completeness checks. Reconcile the reported warehouse count to source records. |

## 4. Images, documents and evidence

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| MED-01 | Product gallery | Local | Upload, preview, remove and choose the primary image. View approved gallery images in the relevant storefront territory. |
| MED-02 | Asset library and accessibility | Partial | Browse SKU-linked media in a paginated file library with search and grid or list views. Crop, rotate or flip images and save copies. Reusable campaign assets, editable alt text, captions, image ordering, usage lookup and rights expiry remain open. |
| MED-03 | Product documents | Partial | Attach and withdraw assets with public/private access controls. Add document language, revision, expiry, approved markets and who can download each version. |
| MED-04 | Private storage and integrity | Partial | Operate the local media driver and exercise the R2-compatible adapter. Verify the actual private bucket, uploads, transfer, backup recovery and withdrawn media on staging. |

## 5. Product approval, market eligibility and recalls

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| REG-01 | SKU classification and evidence dossier | Partial | Record a regime, review evidence and an approval reason today. Add dossier templates with intended use, label versions, supplier provenance, reviewer, expiry and market/lane scope. |
| REG-02 | Publication and sale eligibility | Partial | Manage the existing publication, destination, buyer entitlement, payment and feed gates. Add evidence-expiry holds, stale-checkout enforcement checks and review queues. |
| REG-03 | Separate product routes | Conditional | Review medical devices, IVDs, PPE, biocides, medicines and ordinary goods under distinct workflows. Confirm the applicable evidence and operator before enabling each route. |
| REG-04 | Safety complaints and recalls | Partial | Use the existing lot and order trace. Add incident intake, affected unit search, stock/listing holds, notification decisions, acknowledgements and closure evidence. |
| REG-05 | Prescription and other specialist routes | Conditional | Configure authorisation, role-restricted review, evidence handling, release and trace procedures for the individually approved activities. Determine the operator and permitted scope first. |
| REG-06 | Destination readiness | Partial | Review Great Britain and Northern Ireland separately. Add per-country dossiers and independent activation for later European destinations, including eligible SKUs, delivery, payment, tax, language and returns. |

## 6. Suppliers and purchasing

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| SUP-01 | Supplier and manufacturer register | Planned | Maintain approved contacts, territories, reseller/content permissions, agreements, evidence renewal dates and quality review history. |
| SUP-02 | Supplier SKU mapping and costs | Planned | Map supplier codes to sellable SKUs and track currency, pack, minimum order, lead time, trade terms, duty/freight and landed cost. |
| SUP-03 | Purchase orders and receiving | Partial | Receive stock today. Add draft and approved purchase orders, expected arrivals, partial receipts, discrepancies and returns to supplier. |
| SUP-04 | Replenishment and supply risk | Planned | Review reorder points, demand, low stock, ageing supply, open purchase orders, backorder risk and approved alternatives. |

## 7. Warehouse and inventory

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| INV-01 | Inventory register and exports | Local | View quantities and movements by SKU, lot and location. Record adjustments with reasons and export lot or movement records. |
| INV-02 | Lot, serial and expiry tracking | Local | Receive stock with lot, serial, location and expiry where applicable, allocate earliest-expiry stock and trace physical units through shipment or return. |
| INV-03 | Reservations and stock states | Partial | Use checkout reservations, expiry and quarantine. Add a dashboard to explain available, held, reserved and damaged stock with scoped interventions. |
| INV-04 | Warehouses, bins and transfers | Partial | Extend the location field with maintained warehouse/bin records, transfers, in-transit stock and receiving reconciliation. |
| INV-05 | Counts and expiry controls | Planned | Run cycle counts and stocktakes, reconcile variances, review dated stock and set applicable shelf-life rules and alerts. |
| INV-06 | Quarantine and disposition | Partial | Hold or release stock, receive returns into quarantine and record reasons. Add evidence, review ownership, disposition and destruction or supplier return records. |

## 8. Orders and fulfilment

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| ORD-01 | Order register and record | Local | Find orders and view status, line totals, payment, delivery information, shipments, returns and related stock allocations. |
| ORD-02 | Order holds and exception handling | Partial | Review existing payment exceptions and dispatch gates. Add explicit staff hold/release, reason, ownership, retry, cancellation and customer update procedures. |
| ORD-03 | Pick, pack and dispatch | Local | Print a pick/pack sheet, see lot/serial/location, dispatch selected quantities and record one or more tracked shipments. |
| ORD-04 | Carrier operations | Partial | Add carrier credentials status, label and manifest generation, tracking events, exceptions and shipment retries behind an approved integration. |
| ORD-05 | Assisted and trade orders | Planned | Build priced quotes and staff-assisted orders with the same eligibility and payment rules as storefront orders. Add approved purchase-order references and invoice terms for trade accounts. |
| ORD-06 | Delivery exceptions and changes | Planned | Review wrong-address, failed delivery, short pick and lost-parcel cases. Audit permitted changes and preserve original order pricing and trace history. |

## 9. Returns, refunds and after-sales

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| RET-01 | Returns and receipt | Local | See the customer return request and receive the returned units into quarantine against the source allocation. |
| RET-02 | Return authorisations | Partial | Add approvals, reasons, return instructions, labels, deadlines, evidence and clear customer-visible progress. |
| RET-03 | Refunds and credit notes | Partial | Issue bounded partial or full refunds and produce linked credit notes in development. Add authority limits and verify actual provider settlement, reversals and exception handling. |
| RET-04 | Exchanges, warranty and service | Planned | Track replacements, product defects, repairs, warranty, supplier escalation and communication history. |

## 10. Customers, organisations and support

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| CRM-01 | Customer register | Planned | Find customers, view scoped account history, verification, contact records, orders, returns and preferences with sensitive fields limited by role. |
| CRM-02 | Customer lifecycle and recovery | Planned | Support account corrections, merge review, recovery escalation and account status. Audited staff actions preserve customer session and consent boundaries. |
| CRM-03 | Professional approval | Local | Review an application, grant entitlement codes, reject it or revoke approval. Checkout and dispatch recheck applicable entitlement. |
| CRM-04 | Trade organisations | Planned | Manage organisations, sites, members, purchasing roles, buyer evidence, entitlement expiry, quotes, terms and account limits. |
| CRM-05 | Support inbox and cases | Planned | Assign enquiries, add internal notes, link records, track service deadlines, escalate safety complaints and maintain a visible response history. |
| CRM-06 | Privacy requests and consent | Partial | Extend customer preference controls with staff-visible consent provenance, access/correction/deletion workflows, retention holds, redaction and export audit. |

## 11. Checkout, pricing, tax and delivery

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| SET-01 | Store and seller settings | Planned | Maintain reviewed legal seller, addresses, company and tax details, support contacts, operating hours, branding and document identity. |
| SET-02 | Price lists and pricing changes | Partial | Edit SKU prices and VAT rates on drafts. Add dated price lists, trade tiers, quantity breaks, currency controls, approval and change history. |
| SET-03 | Delivery rules | Partial | Configure current standard/express charges, free-delivery thresholds and VAT separately for GB and NI. Add postcode zones, order cut-offs, exclusions, weight bands, oversize and restricted shipment rules. |
| SET-04 | Tax configuration | Partial | Review the server's saved tax basis and order snapshots. Add controlled rules by product, seller and destination, with sample calculations and finance sign-off. |
| SET-05 | Checkout settings and sale control | Planned | Preview buyer, product, destination, delivery and payment outcomes. Control guest/trade flows, checkout closure and resumable release through audited switches. |
| SET-06 | Localisation and international settings | Conditional | Open a reviewed destination with its own currency, language, tax, product eligibility, payments and return lane. |

## 12. Payments, finance and reporting

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| FIN-01 | Payment attempts and exceptions | Partial | View development payment, refund and delayed-capture states. Add live provider monitoring, webhook outcomes, retry/reconciliation and alert ownership. |
| FIN-02 | Merchant and wallet activation | Conditional | Verify supported methods for the legal seller, assortment and destination. Activate only reviewed payment routes, after sandbox and permitted live acceptance. |
| FIN-03 | Ledger and documents | Partial | Use the current ledger, receipts, credit notes and exports. Add approved numbering, tax/invoice output, invoice search, accounting period controls and reproductions. |
| FIN-04 | Settlement reconciliation | Partial | Compare statement rows and exceptions today. Add configured file formats, fees/payouts, review assignments, evidence, status history and accounting export. |
| FIN-05 | Disputes, chargebacks and trade credit | Planned | Track dispute evidence and deadlines, debtor balances, credit limits, payment terms and authorised credits. |
| FIN-06 | Business reports | Planned | Report sales, margin, tax, inventory value, returns, acquisition and service metrics by approved filters with export permissions and documented calculation rules. |

## 13. Website and content management

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| CMS-01 | Homepage and layout sections | Planned | Edit and reorder the homepage's approved sections, banners, featured categories, product selections and calls to action. Preview desktop and mobile, then publish or roll back. |
| CMS-02 | Menus, footer and navigation | Planned | Manage header and department navigation, footer links, breadcrumbs where editorially configurable and site-wide announcements. Check broken links and accessibility labels. |
| CMS-03 | Pages, help and journal | Planned | Create and edit static pages, help topics, FAQs, contact pages and journal entries using validated blocks. Control routes, translations and publishing schedules. |
| CMS-04 | Legal policies and customer notices | Planned | Version the terms, privacy, cookie, delivery, returns and other approved notices. Preview and record what was effective when a customer placed an order. |
| CMS-05 | Drafts, previews and publishing | Planned | Preview a staged change privately, send it for review, schedule publish/unpublish, inspect diffs and restore a previous revision. Apply public changes without a code deployment. |
| CMS-06 | Storefront design and brand settings | Planned | Manage approved logo variants, contact details and reusable assets within a validated set of themes and page sections. |
| CMS-07 | SEO and site discovery | Partial | Extend the existing metadata, indexing guard and feed with editable titles, descriptions, social images, canonical/redirect rules, sitemap inclusion and structured-data previews. |
| CMS-08 | Search merchandising | Planned | Maintain synonyms, editorial boosts, filter facets, featured positions and zero-result reviews, with stock and eligibility rules applied to results. |

## 14. Promotions, messages and channels

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| MKT-01 | Promotions and coupons | Planned | Configure approved discount types, eligibility and usage limits, dates, exclusions, stacking rules and preview totals before activation. |
| MKT-02 | Service email templates and delivery | Partial | View and retry failed outbox messages today. Add reviewed template versions, test sends, sender configuration, delivery/bounce evidence and per-event history. |
| MKT-03 | Campaigns and preferences | Conditional | Manage consent-safe audiences, suppressions, approved email automations and campaign performance after the channel and catalogue are reviewed. |
| MKT-04 | Product feeds and Merchant Center | Partial | Review the current per-SKU feed flag and publication checks. Add diagnostics, destination/channel settings, SKU rejection history and controlled feed submission. |
| MKT-05 | Analytics and measurement | Planned | Configure approved measurement and consent settings, review funnel events and conversion reports, and validate events against commerce records. |
| MKT-06 | Loyalty, referrals and additional channels | Conditional | Review eligibility and business scope before enabling loyalty credit, referrals, SMS or WhatsApp. Use the same approved product and consent controls. |

## 15. System operations and release acceptance

| ID | Feature | State | What staff should be able to do |
| --- | --- | --- | --- |
| OPS-01 | Integration administration | Partial | Show status for payments, mail, storage, carriers and accounting. Add connection tests, last-success/failure timestamps and health alerts. Keep provider secrets in the deployment secret store. |
| OPS-02 | Jobs, alerts and incidents | Partial | View existing worker diagnostics and retry mail. Add safe job history and per-type retry, incident ownership, alert escalation and remediation notes. |
| OPS-03 | Backup and recovery | Partial | Review local restore evidence today. Expose backup age and verification status, then rehearse target-host recovery and reconcile orders, stock and provider records. Restore execution belongs to the assigned infrastructure operator. |
| OPS-04 | Releases and emergency controls | Planned | View the release/migration reference, support owner, approved toggle state and release checks. Pause affected sale routes and verify the state before resuming. |
| OPS-05 | Acceptance and handover | Planned | Let named staff demonstrate an approved staging SKU from draft through receipt, purchase, fulfilment, refund and reconciliation. Record owner, provider and equipment acceptance as applicable. |

## Definition of done for each feature

- Name the roles allowed to view, change, approve and export. Verify the API enforces that access and audited changes persist.
- Check loading, empty and error states, keyboard and phone operation, validation and the result of a failed or repeated request. Exercise concurrent edits where they could affect orders, stock, approvals or money.
- For customer-facing settings, confirm what changes in the storefront, which destination sees it, how staff preview it and how they can withdraw or roll it back.
- For a provider or regulated product route, complete the owner and provider approvals and verify the actual staging workflow before enabling it. Initial catalogue activation preserves the [full-range project objective](memory/PROJECT_MEMORY.md#meaning-of-the-scope).

Scope and current evidence come from the [staff guide](apps/admin/README.md), [implementation and acceptance record](docs/development/IMPLEMENTATION_STATUS.md), [technical specification](docs/plans/UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md), [completion plan](docs/plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md) and [open business decisions](memory/OPEN_QUESTIONS.md).
