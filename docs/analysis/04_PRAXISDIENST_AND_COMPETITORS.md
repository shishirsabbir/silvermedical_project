# Praxisdienst and competitors

Praxisdienst and the original UK delivery offers were checked on 7 November 2026. The UK supplier shortlist was checked on 5 December 2026. The observations describe published offers. Delivery performance, stock counts and checkout outcomes require separate evidence.

## Praxisdienst operating patterns

The homepage exposes human, dental and veterinary divisions; detailed product categories; search by identifiers; lists; account-based repeat orders; comparison tools; and product availability states. The useful principle is to help a professional buy an accurate recurring basket quickly. [Praxisdienst homepage](https://www.praxisdienst.com/).

The 2026-12-06 navigation audit records 25 categories, 103 subcategories and 580 types across those three divisions. The verified tree is in the local catalogue under Clinical Supplies, Dental and Veterinary. [Navigation audit and import record](../research/PRAXISDIENST_TAXONOMY.md)

Its FAQ states that offers target professional/institutional use, with net prices and destination-dependent tax/shipping. This is a benchmark for professional procurement, not a conclusion about UK consumer price presentation. [FAQ](https://www.praxisdienst.com/en-en/information-pages/contact/frequently-asked-questions-faqs).

Its PD PLUS page describes a 5% discount programme, a one-year term and no automatic renewal; the page text lists EUR75. Do not turn that into a verified UK membership quote without checking destination and checkout. [PD PLUS](https://www.praxisdienst.com/product/praxisdienst-plus/pdplus).

For selected products, the guaranteed-usable-until date is visible before purchase. This is particularly relevant for buyers balancing order size against expiry risk. [Shelf-life feature](https://www.praxisdienst.com/en-en/guaranteed-usable-until-date/).

| Observed pattern | Proposed application | Dependency |
|---|---|---|
| Deep taxonomy | Product and specialty navigation | Clean PIM data and agreed category tree |
| Identifier search | Exact MPN/GTIN plus synonyms and units | Reliable supplier data |
| Repeat ordering | Reorder past basket with changes shown | Stock, price and restriction revalidation |
| Lists | Lists by clinic, procedure or location | Organisation accounts |
| Availability states | Separate own stock, supplier-direct and backorder | Fresh availability feeds and promise engine |
| Expiry visibility | Guaranteed minimum remaining shelf life | Lot-aware inventory and allocation |
| Loyalty | Costed benefit for repeat buyers | Positive basket contribution after discounts |
| Professional advice | Technical support with escalation | Trained team and manufacturer support |

These are functional requirements to evaluate, not a request to reproduce proprietary text, branding or assets.

## UK supplier shortlist

Checked on 5 December 2026. This shortlist covers eight UK-facing online stores and their published catalogue and purchasing terms. A market ranking would require a defined metric and comparable data across suppliers.

| Supplier | Published evidence and scope |
|---|---|
| Medisave UK | Broad clinical range including Littmann stethoscopes, Welch Allyn diagnostic sets, scrubs and medical furniture. The UK catalogue serves clinics and healthcare professionals as well as students. Littmann lists Medisave as an authorised dealer. Medisave itself claims UK distribution authorisation for Welch Allyn diagnostic sets. Manufacturer confirmation was verified for Littmann only. [UK store](https://www.medisave.co.uk/) · [Furniture](https://www.medisave.co.uk/collections/furniture) · [Littmann dealer list](https://www.littmann.com/en-gb/home/where-to-buy/) |
| Williams Medical Supplies | GP and primary-care catalogue with gloves, sutures, diagnostics and minor procedure packs. Its monthly offers page lists bulk savings on selected products and practice bundles. [UK store](https://www.wms.co.uk/) · [Procedure packs](https://www.wms.co.uk/Medical-Consumables/Single-Use-Instruments-and-Procedure-Packs/c/single-use-instruments-and-procedure-packs) · [Bulk and bundle offers](https://www.wms.co.uk/Monthly-offers-and-featured-products/c/WMS-Monthly-Offers) |
| MedTree | First aid, trauma, paramedic and emergency-response supplies. The delivery page lists paid DPD next-working-day service for mainland UK with a 4 pm weekday dispatch cutoff. It lists DPD Express at three to five working days and Royal Mail tracked at up to seven working days for Northern Ireland and the Scottish Highlands and islands. [UK store](https://medtree.co.uk/) · [Delivery options](https://medtree.co.uk/pages/delivery-options) |
| MediSupplies | Advertises over 4,800 products across consumables, infection control, diagnostics and furniture. The homepage markets invoice credit to NHS buyers, businesses and schools. The terms specify 30 days from invoice for established UK organisations subject to verification. The homepage advertises £1,000, while the FAQ gives £500 for eligible UK businesses. The applicable limit is unresolved. [UK store](https://www.medisupplies.co.uk/) · [Account FAQ](https://www.medisupplies.co.uk/page/faqs) · [Credit terms](https://www.medisupplies.co.uk/page/Terms) |
| Primary Care Supplies | Frontline medical equipment specialist with UK listings for ECG machines, spirometers, blood-pressure monitors and cabinets. [UK store](https://www.primarycaresupplies.co.uk/) · [Blood-pressure monitor offers](https://www.primarycaresupplies.co.uk/offers/) · [Cupboards and cabinets](https://www.primarycaresupplies.co.uk/furniture-lighting/cupboards-cabinets/) |
| My Doctor Shop | UK-facing catalogue covering diagnostics, disposables and minor-procedure instruments. An indexed copy of the homepage advertises over 29,000 lines in stock. The count is a retailer claim from that copy. Current stock across the site remains unverified. [Store homepage](https://mydoctorshop.com/) · [Minor operations catalogue](https://mydoctorshop.com/collection/minor-operations/) |
| MedicalSupplies.co.uk | Broad catalogue from a London address, including diagnostics, surgical instruments and furniture. Published UK delivery terms offer free mainland shipping from £65 excluding VAT. Some larger or heavier courier shipments to Northern Ireland, the Scottish Highlands and offshore islands may incur a supplement. [UK store](https://www.medicalsupplies.co.uk/) · [Delivery policy and registered address](https://www.medicalsupplies.co.uk/delivery-information.html) |
| My Medical Supplies | PPE and clinical disposables including gloves and syringes. The UK store explicitly targets healthcare, dental, veterinary and aesthetics professionals. [UK store](https://www.mymedicalsupplies.co.uk/) · [PPE listings](https://www.mymedicalsupplies.co.uk/category/ppe) |

Trustpilot's main UK category page supports review discovery. Its default relevance order combines TrustScore and review volume. Use the exact store domain to match profiles and record the score and review count together on the date of any comparison. The supplied UK page 7 URL could not be verified directly. [UK directory](https://uk.trustpilot.com/categories/medical_equipment_supplier) · [Trustpilot category methodology](https://help.trustpilot.com/s/article/Find-and-explore-categories?language=en_US)

## Product data audit for the catalogue schema

Checked on 5 December 2026. The samples cover public UK pages for the eight UK stores and international English or Luxembourg English pages for Praxisdienst. The observations describe what the sampled pages display. Logged-in procurement, warehouse accuracy, and checkout delivery quotes were outside the sample. Product descriptions and retailer codes are evidence of presentation and possible matches. Verify identity and claims against the actual packaging and manufacturer evidence before Silver Medical publishes them.

| Store and sample | Observed product-data pattern | Silver Medical schema decision |
|---|---|---|
| Medisave UK, otoscope tips and treatment couches | The accessory page displays a retailer SKU, barcode with leading zeros, pack breakdown, visible stock and named compatibility entries. The couch collection lists different configurations. [Otoscope tips](https://www.medisave.co.uk/products/welch-allyn-425mm-specula-for-various-otoscopes-x-850) · [Treatment couches](https://www.medisave.co.uk/collections/specialist-treatment-couches) | Store identifiers as text, tie barcodes to the sellable pack, and represent fit and configuration separately. |
| Williams Medical Supplies, otoscope tips and glove range | The accessory page lists a GTIN, specifications, pack size, a warranty field, downloads and related devices. The glove range exposes filters for pack size and stock. [Otoscope tips](https://www.wms.co.uk/Medical-Equipment/Otoscopes-and-Ophthalmoscopes/Specula-and-Accessories/Welch-Allyn-KleenSpec-Disposable-Otoscope-Specula/p/W5340_6) · [Glove range](https://www.wms.co.uk/Medical-Consumables/Medical-Gloves/Medical-Nitrile-Gloves/c/Nitrile-Gloves-279403) | Use the same structured specifications for filtering and comparison. Publish warranty or compatibility only when supported for the exact item. |
| MedTree, glove listing and delivery options | The listing shows size choices, SKU, box quantity and an availability message. The delivery policy lists different services for mainland UK, Northern Ireland and other postcode groups. [Gloves](https://medtree.co.uk/products/powder-free-nitrile-glove-box-of-100) · [Delivery options](https://medtree.co.uk/pages/delivery-options) | Keep size and pack at SKU level. Calculate stock and delivery for the selected variation and postcode. |
| MediSupplies, wipe listing and bulk offers | One family page puts dimensions, format, code, quantity and price in rows, with single packs and cases, and links a data sheet. [Wipes](https://www.medisupplies.co.uk/Wipes/Disinfectant-Wipes/Clinell-Universal-Sanitising-Wipes) · [Bulk offers](https://www.medisupplies.co.uk/page/bulk-buy-offers) | Generate a variant table from typed fields. Model case composition and quantity pricing independently. |
| Primary Care Supplies, monitor and AED cabinet | Sampled equipment pages distinguish SKU and MPN, show delivery or specification sections and offer a large-order enquiry. [Monitor](https://www.primarycaresupplies.co.uk/medical-equipment/blood-pressure-abpm/omron-907-professional-upper-arm-blood-pressure-monitor/) · [Cabinet](https://www.primarycaresupplies.co.uk/medical-equipment/defibrillators/aivia-100-aed-wall-cabinet/) | Separate model identity, technical attributes, delivery profile and assisted quote from the online offer. |
| My Doctor Shop, wipes and monitor | The pages show product code, pack quantity, VAT-inclusive and excluding-VAT prices, stock text and delivery content. The sampled wipes page displays an out-of-stock status beside a two-to-five-day line and a separate three-to-five-day delivery section. [Wipes](https://mydoctorshop.com/products/pdi-sani-cloth-70-alcohol-wipes/) · [Monitor](https://mydoctorshop.com/products/omron-907-blood-pressure-monitor/) | Use one evaluated stock and delivery result per offer. Display an availability notice if no fulfilment promise can be issued. |
| MedicalSupplies.co.uk, glove listing and accessory range | The glove listing puts size selection, per-box pricing, specifications and a delivery estimate together. The accessory range lists different pack counts. [Gloves](https://www.medicalsupplies.co.uk/nitrex-extra-length-egn08-powder-free-nitrile-examination-gloves.html) · [Accessories](https://www.medicalsupplies.co.uk/ophthalmoscope-and-otoscope-accessories.html) | Display the selected pack, price basis and delivery beside the purchase action, with meaningful per-unit comparisons. |
| My Medical Supplies, dressing pack and maternity kit | The pages provide SKUs and itemised contents. The dressing pack distinguishes the included glove size. [Dressing pack](https://www.mymedicalsupplies.co.uk/product-page/polyfield-dressing-packs-medium-10pk) · [Maternity kit](https://www.mymedicalsupplies.co.uk/product-page/emergency-maternity-obstetrical-kit-11-items-sterile-disposable-pre-hospital) | Store a versioned bill of materials with a quantity and exact item per line, and distinguish sealed packs from retailer-assembled kits. |
| Praxisdienst, otoscope tips, gloves and expiry feature | The pages show retailer codes, EAN and in some cases PZN and manufacturer numbers. The glove listing states that XL has 180 gloves while other sizes have 200. Praxisdienst describes a guaranteed usable-until date for selected products and displays a short-expiry offer on the sampled glove page. [Otoscope tips](https://www.praxisdienst.com/en-en/product/kleenspec-disposable-ear-specula/ex-124506) · [Gloves](https://www.praxisdienst.com/en-en/product/vasco-nitril-soft/ex-146851) · [Usable-until feature](https://www.praxisdienst.com/lu-en/guaranteed-usable-until-date/) | Let both pack quantity and identifiers vary by SKU. Scope local codes by market and bind any expiry promise and short-dated offer to the lots that fulfil it. |

### Same description, different barcode

For Welch Allyn 4.25 mm tips described as packs of 850, Medisave displays `00732094107654`, Williams displays `732094107678`, and the selected 4.25 mm variant on Praxisdienst displays `732094230543`. All three pass the GS1 check-digit calculation and remain different after left-padding to GTIN-14. The observed difference does not establish the reason for the different codes or whether any retailer's code matches the actual pack. Flag the three as candidate records for packaging/manufacturer review before merging or comparing prices. [Medisave](https://www.medisave.co.uk/products/welch-allyn-425mm-specula-for-various-otoscopes-x-850) · [Williams](https://www.wms.co.uk/Medical-Equipment/Otoscopes-and-Ophthalmoscopes/Specula-and-Accessories/Welch-Allyn-KleenSpec-Disposable-Otoscope-Specula/p/W5340_6) · [Praxisdienst](https://www.praxisdienst.com/en-en/product/kleenspec-disposable-ear-specula/ex-124506) · [GS1 healthcare packaging allocation](https://ref.gs1.org/standards/gtin-allocation-healthcare/#page=26)

## UK delivery benchmark from 7 November 2026

| Supplier | Published offer observed | Caveat | Source |
|---|---|---|---|
| Medisave | Free delivery above GBP35 excluding VAT; free service within five working days; paid next-working-day option with 4pm cutoff | Geographic, stock and manufacturer-direct exceptions; another policy page shows a different cutoff | [Shipping and returns](https://www.medisave.co.uk/pages/shipping-and-returns) |
| MediSupplies | Free next-working-day mainland delivery from GBP50 excluding VAT/carriage; 4:30pm in-stock cutoff | Off-mainland charges and category exceptions; some products ship separately | [Carriage](https://www.medisupplies.co.uk/page/Carriage) |
| EconoMed | GBP4.95 below GBP85; free from GBP85; 1–3-business-day total estimate | Company-published claims, not verified delivery performance | [Shipping policy](https://www.economed.co.uk/policies/shipping-policy) |

A shipping threshold is not comparable until VAT basis, postcode, package size, service speed, stock and extra charges match. Do not choose a threshold by copying the lowest competitor.

## Competitive position to test

Test dependable documentation, shelf-life certainty and fewer procurement errors alongside basket price. Established sellers can compete on brand access, service, breadth and credit; winning through headline discount alone may leave insufficient contribution.

Complete the [matched basket](../templates/COMPETITOR_BASKET.md) with manufacturer identifiers, pack sizes, stock, gross and net totals, freight and dates before drawing a price ranking.
