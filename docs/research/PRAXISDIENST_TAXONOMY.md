# Praxisdienst catalogue navigation audit

Checked on 2026-12-06 against the public English-language shop. The scope is the product navigation published for Human, Dental and Veterinary across four levels.

| Published department | Silver Medical department | Categories | Subcategories | Types |
|---|---|---:|---:|---:|
| [Human](https://www.praxisdienst.com/) | Human | 10 | 43 | 300 |
| [Dental](https://www.praxisdienst.com/dental/) | Dental | 6 | 20 | 87 |
| [Veterinary](https://www.praxisdienst.com/veterinary/) | Veterinary | 9 | 40 | 193 |
| **Total** | **3 departments** | **25** | **103** | **580** |

## HTML extraction

The supplied homepage body contains the Human desktop category flyout. Its ten header links represent categories, the first nested list represents subcategories, and the next list represents types. The supplied HTML and the server-browsed homepage produced the same 353 ordered labels and parent paths. The Dental and Veterinary navigation trees came from their department landing pages. The extraction used each primary navigation tree once and scoped the records to product-classification links. [Human](https://www.praxisdienst.com/) · [Dental](https://www.praxisdienst.com/dental/) · [Veterinary](https://www.praxisdienst.com/veterinary/)

The audit includes the screenshot branch under **Human → Infusion/Injection**, including the Needles and Syringes & Pens subcategories and their types. The [import dataset](../../assets/catalogue/praxisdienst-taxonomy.json) records the hierarchy, display names and icon keys. It includes source labels where wording was adapted, direct URLs for links in the supplied Human HTML, and the source navigation URL for each department. [Needles](https://www.praxisdienst.com/infusion-injection/needles/) · [Syringes](https://www.praxisdienst.com/infusion-injection/syringes/)

## Local import

On 7 December 2026 the WorkSpace starter tree adopted **Human**, **Dental** and **Veterinary** as its three roots. The former Clinical Supplies branch and other legacy classifications migrate into those departments by SKU. The starter tree has 711 nodes. An upgrade rehearsal against the previous local snapshot preserved 20 products and 10 linked files.

The 6 December import added 709 nodes and reused the Dental and Veterinary roots. WorkSpace had 717 nodes including the six additional legacy departments. A before-and-after comparison verified the 20 existing product records and their assignments.

The [SQLite importer](../../scripts/import-praxisdienst-taxonomy.mjs) previews the merge with `node scripts/import-praxisdienst-taxonomy.mjs` and applies it with `--apply`. It matches existing siblings by slug or name and creates new paths in one transaction. The post-import preview matched all 711 nodes and planned zero additions. A pre-import SQLite backup is recorded under `.local/backups/`.

WorkSpace browser checks covered the Clinical Supplies branch, filtering by an imported type, and Dental and Veterinary on mobile. The dataset describes product classifications. Storefront visibility follows the existing approval and destination rules for assigned products.
