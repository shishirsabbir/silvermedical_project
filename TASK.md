# Task list

## Pending

### Research flexible product variants and JSON import

Benchmark Praxisdienst across **Human, Dental and Veterinary**. The preliminary review on 8 December 2026 identified at least 20 types of product variation in sampled UK and European English-language listings. Use representative families with independent choices and with combinations sold as a single option. [Stethoscope colour and finish](https://www.praxisdienst.com/en-en/product/littmann-cardiology-iv-stethoscope-caribbean-blue-champagne-finish/132890-6190) · [Dental size and taper](https://www.praxisdienst.com/en-en/product/iso-taper-paper-points-4-20/220130?specialization=Dental) · [Veterinary collar fit](https://www.praxisdienst.com/en-en/product/clic-e-collar-12-14-cm/606073?specialization=Veterinary) · [Dressing size and pack combinations](https://www.praxisdienst.com/en-en/product/tegaderm-hp/ex-604121)

- [ ] Record each sampled product family, source URL, check date, market, original selector labels, option values and verified sellable SKU combinations. Identify fixed specifications, search filters, bundled choices and add-ons such as engraving.
- [ ] Propose reusable option definitions with stable IDs, display labels, units and controls. Evaluate defaults by product type, overrides by family and support for dependent choices. Review the existing `variant_axis` contract and the migration path for legacy variant labels. [Catalogue schema](docs/registers/SILVER_MEDICAL_PRODUCT_SCHEMA_V1.json) · [Product data analysis](docs/analysis/11_STORE_AND_PRODUCT_DATA.md)
- [ ] Define how WorkSpace staff would create and bulk edit variants, and how storefront selections would resolve to the exact SKU, pack, images, stock and market price.
- [ ] Once the user provides the JSON, map a representative sample to the current catalogue. Test how the import preview reports duplicate combinations, missing identifiers or images, unrecognised options and conflicting supplier values. Prepare a proposed schema, a sample mapped JSON file and the validation findings for review before bulk import.
