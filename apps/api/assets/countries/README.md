# Country reference snapshot

This copy retains MobiOrbit's 19 October 2026 reference dataset and 249 matching flag sources. It covers country and territory reference data. It does not confer sales eligibility, shipping coverage, or exchange rates. The snapshot and flag inventory were checked against the local MobiOrbit source on 8 December 2026. The normalized `countries.json` SHA-256 is `014f2df7f4769a3802aa449c0e7e986b4e05952f6e4f26db709d75beae63e373`.

- Unicode CLDR 48.2.3 supplies names, codes, and currency metadata. [CLDR release](https://cldr.unicode.org/downloads/cldr-48) · [Unicode licence](LICENSE-UNICODE)
- IANA tzdb 2026e supplies timezone identifiers. IANA root-zone designations supply available country-code domains. [IANA time zones](https://www.iana.org/time-zones) · [IANA root zone files](https://www.iana.org/domains/root/files)
- UN Statistics M49 supplies regions and subregions. The inherited M49 upstream digest remains unverified as recorded in the source metadata. [UN M49](https://unstats.un.org/unsd/methodology/m49/overview/)
- Flag artwork is from flag-icons 7.5.0. The local flag manifest records each checked byte digest and source. [Flag-icons sources](https://github.com/lipis/flag-icons/tree/v7.5.0/flags/4x3) · [Flag licence](LICENSE-FLAGS)

[Source snapshot details](provenance.json) · [Flag manifest](flags-manifest.json)

The deployment import validates the inputs and decodes the curated SVGs to WebP. The API returns raster files. Git preserves the hashed source bytes in this directory.
