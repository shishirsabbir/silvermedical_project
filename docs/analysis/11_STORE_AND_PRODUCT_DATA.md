# Store and product data requirements

The 5 December 2026 release defines the product data contract after a nine-store audit. The original requirements follow it and date to 8 November 2026. See the [implementation status](../development/IMPLEMENTATION_STATUS.md) for the current stack and release dependencies.

## Silver Medical catalogue schema v1.0.0

The [nine-store product data audit](04_PRAXISDIENST_AND_COMPETITORS.md#product-data-audit-for-the-catalogue-schema) shows why exact pack identity, compatibility, expiry and delivery need consistent data across search, product pages, checkout and reorder. The [JSON Schema contract](../registers/SILVER_MEDICAL_PRODUCT_SCHEMA_V1.json) defines the internal import and exchange format, and the [synthetic example](../templates/SILVER_MEDICAL_PRODUCT_SCHEMA_V1_EXAMPLE.json) covers box and case packs, an accessory, a kit, a price tier and market review states. The schema uses Draft 2020-12. The catalogue service will enforce the cross-record rules below when this design is implemented. Source checked 5 December 2026 for the schema dialect. [JSON Schema specification](https://json-schema.org/draft/2020-12)

## Recommended catalogue design for Silver Medical

The local application has SKU-linked orders, lot and serial tracking, image galleries, reviews, and approval controls. `family`, `variant` and `pack` are text fields. Connected catalogue search matches the product name or internal SKU. The draft CSV importer checks duplicate SKUs and slugs. This proposal builds on those workflows. [Catalogue schema](../../apps/api/src/catalogue/schema.mjs) · [Search and validation](../../apps/api/src/catalogue/products.mjs) · [CSV intake](../../apps/api/src/catalogue/imports.mjs)

| Record | Recommended fields and behaviour |
|---|---|
| Product family | Stable ID, brand and manufacturer, model or range, category, shared description and approved photos. A category describes how buyers shop. Classification is reviewed separately. |
| Sellable SKU | Stable internal SKU, family, typed variant values, manufacturer part/reference number, verified GTIN for the actual trade item where assigned, and applicable UDI identifiers by type and package. Keep supplier codes as aliases with supplier scope. Keep identifiers as text to preserve leading zeros. |
| Packaging | Sellable unit, contents, count, order multiple, parent/child pack relationship and shipment dimensions. Give independently sellable boxes and cases distinct internal SKUs. Record the verified identifier for each applicable packaging level. |
| Category specifications and relationships | Typed values with units, controlled terms and facet settings. Use `compatible_with`, `requires_adapter` and `replaces` links with exact target model or SKU, conditions, source and review status. A replacement requires explicit buyer selection when reordering. |
| Offer and approval | Price and currency per sellable pack and price list, applicable tax treatment, shipping class and buyer eligibility. Scope evidence, publication, checkout and channel decisions to the SKU revision and relevant destination. Review GB, NI and each later destination independently. |
| Lot and fulfilment | Keep quantity, reservations, lot, serial, expiry, quarantine and bin in inventory. Derive available quantity and delivery estimates from allocatable stock and the selected postcode. Calculate any shelf-life promise from eligible lots and enforce it when allocating stock. |
| Documents and evidence | Track document type, exact SKU or model scope, issuer/source, language, revision, review and expiry where relevant. Mark the approved public document version and keep supplier terms and internal approval evidence private. |

For example, a medium glove box contains 100 gloves. If the supplier delivers a sealed case of 10 boxes, record 10 × 100 = 1,000 gloves. If the store sells both configurations, each has its own SKU and pack price. A stock conversion consumes a case and adds ten boxes in one transaction, or a common inventory balance allocates both offers from the same underlying stock. Record a package-specific GTIN wherever the trade item has one. Source checked 5 December 2026 for healthcare packaging identifiers. [GS1 Healthcare GTIN allocation rules](https://www.gs1.org/docs/gsmp/healthcare/GS1_Healthcare_GTIN_Allocation_Rules.pdf#page=26)

Use category templates to drive the editor, search filters and comparison columns. For gloves, start with material, size, sterile status and count. For an accessory, capture connector or dimensions, confirmed device models and any adapter. For equipment, capture included items, parcel or freight handling, and warranty or installation terms where relevant. Keep source, scope and review attached to claims that affect selection or eligibility. The [SKU approval form](../templates/SKU_APPROVAL.md) provides the route-specific review fields.

### Record keys and ownership

| Data | Identity and authority |
|---|---|
| Family and SKU | A family groups the same manufacturer range. Order and stock identity is the immutable sellable `sku`. Business-facing records reference an exact `(sku, revision)`. Keep historic revisions when a document, attribute or approved claim changes. Allocate a new SKU when changing what customers physically receive, including a different pack quantity, and revise the GTIN mapping according to the verified trade item. |
| Templates and attributes | Resolve `(template ID, revision)` using the family's primary category and the SKU's template revision. Require a single value per attribute key with the declared type, allowed values and canonical unit. Use controlled variants to create filters. Dimensions, connector, sterility and similar fields may differ across variants. |
| Listings and offers | Listing key is `(sku, revision, market, locale)`. Keep each public slug unique in its market and locale, with redirects for renamed URLs. Offer scope is `(sku, revision, market, buyer segment, price list, currency, effective window)`. Use integer minor units, pre-tax as the stored price basis, and evaluate tax for the sale. Quantity tiers count sellable packs. |
| Procurement and approval | Maintain supplier code, source, purchase quantity and mapped SKU revision per lane. Approval scope is `(sku, revision, market, lane, buyer and entitlement set, channel)`. Allow multiple assessed product regimes where applicable. Keep purchasing cost and supply contracts in procurement. Use GB and NI as separate internal market keys, and use individual country keys for later European markets. Map each market key to provider-specific destination codes. |
| Operational references | Inventory, pricing, tax, service, delivery and media identifiers refer to their owning systems. The catalogue stores pack, classification, content and policy references. Orders snapshot what was bought and its confirmed offer. Inventory keeps balances, lots and reservations. Evaluate delivery and sale eligibility from the same stock and policy records during quote, reservation and dispatch. |

### Application validation and publication

1. **Match identity before enriching a record.** Trim and validate identifier formats and check digits. Preserve printed GTIN text and derive a padded GTIN-14 search key. Block two active trade items from sharing a verified GTIN. Keep reported and disputed identifiers for review and exclude them from public GTIN export. Require evidence for manufacturer and supplier matches, and keep unmatched imports as drafts. Match an MPN within the manufacturer and the specific pack. Keep local codes scoped to their market and scheme.
2. **Validate references and template rules.** Reject missing references, duplicate keys, incompatible types or units, invalid ranges and unrecognised attribute values. Let drafts save with incomplete identity or evidence, and present explicit missing fields in review. Before release, require the relevant template specifications, product and packaging evidence, approved market and buyer decisions, and a complete public locale record. Distinguish absent, pending and explicitly inapplicable information in review notes.
3. **Check the physical pack.** Resolve every component to an approved, immutable SKU configuration and prevent cycles. Check unit conversions and order multiples. A sealed case can be fulfilled from sealed-case inventory, or from whole sealed cases reserved in a shared pool. Breaking one case to create sellable boxes changes inventory in one auditable transaction. For retailer-assembled kits, reserve the exact authorised components as one operation. Keep sealed kits and their underlying contents out of separate available balances unless processed through an approved inventory movement.
4. **Evaluate approval for the requested purchase.** Check the SKU revision, allocated stock's supply lane, applicable evidence, destination, buyer entitlement, publication channel and payment method. Require a valid online offer for a purchase and an approved listing for public discovery. A public listing can be informational, quote-only or unavailable for a given buyer. On evidence expiry or a hold, re-evaluate storefront visibility, feeds and open reservations under that scope. For medical devices, the regulatory register must support separately assessed GB and NI routes. Source checked 5 December 2026 for UK device scope. [MHRA UK medical-device guidance](https://www.gov.uk/guidance/regulating-medical-devices-in-the-uk)
5. **Generate a shared buying view.** Resolve the selected sellable pack, display the price basis and, when comparable, price per relevant unit. Calculate delivery from the postcode, dispatch cutoff, package profile, available lot and selected quantity. For dated stock, evaluate expiry against the latest promised delivery date and the minimum remaining shelf life. Bind any short-dated offer and price to eligible lots. If location or availability is unresolved, display the relevant status and omit a promised date. Revalidate at checkout and snapshot the pack and terms in the order. Legacy orders retain their original line description and quantity.
6. **Export approved data by channel.** Build search indexing, the product page, quote and feed from the same approved records. Keep internal supplier terms, checkpoints, commercial costs and private documents out of public payloads. Map true selectable variants and confirmed identifiers into permitted Search and Merchant Center fields. Preserve the distinction between manufacturer pack, retailer multipack and kit. Check landing-page parity for the exact offer, price and availability. Source checked 5 December 2026 for Google Search and Merchant Center. [Google variants](https://developers.google.com/search/docs/appearance/structured-data/product-variants/) · [Merchant product data](https://support.google.com/merchants/answer/7052112?hl=en-GB)

### Build and validate with the warehouse intake

1. Sample 12–20 real warehouse lines across a routine consumable, an accessory with compatibility constraints and an equipment item, using available stock. Include a second packaging level and a dated lot if available. Reconcile product families, distinct sellable SKUs and physical quantities before counting the reported 250.
2. Extend CAT-02 and CAT-04 first. Keep existing SKU keys, introduce family IDs, structured pack and category fields, and reviewed compatibility links. Use the current text labels for older records during migration. Verify structured values against packaging and supplier files before publishing those records. [Admin feature inventory](../../ADMIN_PANEL_FEATURES.md#3-catalogue-and-product-information)
3. Extend CAT-07 to preview supplier-to-SKU mappings, flag identifier and pack conflicts, and import drafts with row-level errors. Require explicit review for unresolved matches, stock conversions and claims affecting publication. Retain the source row and check date.
4. Show the fields at the point of decision. Exact SKU, manufacturer reference and barcode search should return the correct sellable pack. Product pages should present contents, comparable unit pricing where meaningful, verified fit, available stock and the applicable delivery estimate. At reorder, display changes to pack, item revision, price or eligibility and preserve the purchased pack and price in order history.
5. Generate public product data and permitted feeds from the same approved SKU and offer used by checkout. The current JSON-LD emits a basic product record. Add Google variant or offer markup where the page structure and product are eligible and map feed rules separately. Source check 5 December 2026 for Google Search and Merchant Center product-data specifications. [Google product variants](https://developers.google.com/search/docs/appearance/structured-data/product-variants/) · [Google Merchant Center product data](https://support.google.com/merchants/answer/7052112?hl=en-GB)

Compare Silver Medical with the [UK shortlist](04_PRAXISDIENST_AND_COMPETITORS.md#uk-supplier-shortlist) on the same buyer tasks and, where verifiable, the same manufacturer part, pack and postcode. Record time to correct pack, first-attempt success, compatibility evidence and any mismatch between product page, basket and checkout. Before bulk intake, test that case and box purchases share stock correctly, exact identifiers with leading zeros work, a held or short-dated lot cannot fulfil an ineligible promise, and a reordered discontinued item requires explicit selection of a replacement. The sample size and build sequence are proposals. Real warehouse records and a measured comparison remain open.

## Core design principle

8 November business-model clarification: build for one retailer procuring and holding its own inventory. Supplier accounts are procurement data, not independent sellers. Include purchasing, receipt, stock/lot control and dispatch requirements; a vendor marketplace portal, commissions and split seller payouts are not requested.

Model products, regulatory evidence, destinations, buyer permissions, price lists and fulfilment sources separately. One global published flag is insufficient for a full-range UK/EU medical catalogue.

## Product information record

| Domain | Fields |
|---|---|
| Identity | Internal SKU, manufacturer, MPN, GTIN/EAN, family, variant, applicable UDI identifiers |
| Sellable unit | Unit/box/case, units per pack, base unit, order multiple, dimensions and weight |
| Intended purpose | Manufacturer's intended use, intended users, professional/self-test status, relevant warnings |
| Classification | Device/IVD/PPE/biocide/medicine/ordinary goods, class where applicable, rationale and reviewer |
| Evidence | Declaration/certificate IDs, manufacturer label/IFU, version, dates, scope and source |
| Supply role | Manufacturer, supplier, importer, UKRP/EU representative where applicable and role by lane |
| Destination | GB, NI and each approved country/channel; reason and review date |
| Commercial | Currency, landed cost, tax code, price list, discounts, freight class, minimum margin |
| Fulfilment | Own stock, supplier-direct, quote only, availability timestamp, lead time and cutoff |
| Traceability | Lot/serial requirement, expiry, storage limits, recall link and minimum delivered shelf life |
| Service | Warranty owner, installation, training, calibration, spares and return conditions |
| Content rights | Image/data permission, translation owner and claims approval |

Not every field is legally mandatory for every product. Required-field rules should follow the product regime and business activity. Store confidential supplier cost separately from public product content. Use the [SKU approval form](../templates/SKU_APPROVAL.md).

## Discovery and purchasing

Support category and specialty navigation, exact identifier search, synonyms, common abbreviations, spelling tolerance and filters for pack, size, sterility, connector, compatibility and intended use. A search match must not imply that two products are clinically interchangeable.

Product pages should show clear identifiers, pack quantity, gross/net prices as appropriate, availability source, destination-specific delivery, shelf-life promise where relevant, essential warnings, permitted buyer type, downloadable instructions and service/warranty information. Restriction rules should apply to feeds and ads as well as checkout.

At reorder, flag changed price, pack, availability, product revision, expiry promise, restriction or discontinued status. Never silently substitute a revised/alternative device in a saved basket. Saved lists and organisation purchasing patterns are useful benchmark features. [Praxisdienst](https://www.praxisdienst.com/).

## Accounts and checkout

Support organisation and consumer account types, professional verification where required, multiple ship-to sites, purchase permissions, PO references, approved price lists, quotes, invoices/credit notes, eligible tax-relief review and trade credit. Do not require account creation for ordinary consumer purchasing without a commercial reason.

Validate address, country, postcode, product eligibility, stock reservation, tax, delivery class and complete total before payment. Split incompatible shipments and disclose separate costs/timing. Mixed restricted/ordinary baskets need a deliberate review/acceptance model to avoid charging for an order that cannot be supplied.

## System boundaries

| System | Responsibility |
|---|---|
| Commerce | Presentation, basket, buyer access and order capture |
| PIM/document store | Approved product data, evidence and publication rules |
| ERP/accounting | Purchasing, supplier costs, tax, invoices, credits and receivables |
| WMS/3PL | Stock, lots, expiry, quarantine, allocation and shipments |
| Order management | Split sourcing, acceptance, promises and exception handling |
| CRM/helpdesk | Organisation context, support, complaints and recall contacts |
| Analytics | Consent-aware behavioural and commercial measurement |

A platform comparison should test actual workflows, APIs, auditability, scale and total cost. Avoid choosing solely from storefront appearance or theme availability.

## Security and accessibility

Use MFA and least privilege for staff, approved payment-provider components, signed/validated integrations, backups, audit logs and incident procedures. Minimise health information in orders and support. Define retention and processor contracts.

Proposed accessibility acceptance target: WCAG 2.2 AA with keyboard, screen-reader, form/error, contrast and checkout checks. This is a design target, not a claim of universal legal certification. Assess destination legal obligations separately, including EU consumer ecommerce accessibility requirements. [European Accessibility Act](https://commission.europa.eu/strategy-and-policy/policies/justice-and-fundamental-rights/disability/european-accessibility-act-eaa_en).

## Essential acceptance scenarios

Test exact pack ordering, product/country blocks, professional validation, mixed VAT/relief, bulky/hazardous shipping, supplier feed failure, split shipment, cancellation/refund, reorder changes, lot-to-order recall and invoice reconciliation. Include failures and recovery, not only successful payment.
