# Silver Medical project

The `silvermedical_project` workspace is for Silver Medical, a new UK-first, own-stock medical retailer, with later European expansion. The user confirmed Silver Medical and supplied silvermedical.co.uk on 18 November 2026. The legal operator remains undecided.

The [30-logo presentation](deliverables/html/SILVER_MEDICAL_LOGO_PRESENTATION.html) is a self-contained HTML review credited to shishirsabbir.

The selected homepage design is **The Silver Edit**. In the client preview, choose **Design system** in the storefront header to explore the palette, typefaces, artwork and live components. Follow the [Cloudflare Workers preview guide](apps/storefront/README.md#cloudflare-workers-client-preview) to run or publish the complete preview. The [offline homepage preview](deliverables/html/SILVER_MEDICAL_HOMEPAGE_MOCKUPS.html) is also available for visual review.

## Start development

Use Node.js 24 from the workspace root.

```powershell
pnpm install
pnpm dev
```

The command starts the Silver Edit storefront, Tilework staff workspace, Fastify API and service email worker with persistent local SQLite. Open the two **127.0.0.1 URLs printed in the terminal**. A repeat launch prints the existing stack's URLs. The original terminal owns the running services and stops them with Ctrl+C. The pnpm cache is stored under `.local/pnpm-store` on the project drive. The npm workflow still uses `npm install` and `npm run dev`. Choose the development payment method to try an order.

New databases start with the Human, Dental and Veterinary catalogue structure. To load ten synthetic SKUs and example delivery rates, set `SILVER_SEED=1` before starting the development stack. On a fixture database with a generated development account, run `node scripts/seed-photo-catalogue.mjs` to load ten additional demo products with licensed photographs across the three departments. The importer uses local SQLite and local media. Its stock and prices are illustrative. [Photo catalogue assets](assets/catalogue/photo-demo/catalogue.json)

On first launch, open the staff URL and choose **Set up WorkSpace** to create and sign in as the Super Admin. Development fixtures can opt into a generated account using `SILVER_AUTO_STAFF=1` or `npm run staff:setup`. That account's credentials and the local mailbox are under `.local/commerce/`. [Staff guide](apps/admin/README.md)

In the signed-in staff workspace, choose **Add product** to create a draft with photos. **Product images** opens existing galleries by SKU. Development stores uploads in `.local/media/images/`. [Product and photo guide](apps/admin/README.md#add-a-product-with-photos)

The [admin feature inventory](ADMIN_PANEL_FEATURES.md) lists the controls for running the business and publishing the storefront. The isolated customer demo runs with `npm run dev:storefront-preview` when the commerce API URL is unset. The [offline Pine & Pearl preview](deliverables/html/SILVER_MEDICAL_ADMIN_THEME.html) records the previous staff design. See [implementation and acceptance status](docs/development/IMPLEMENTATION_STATUS.md) for verified journeys and release dependencies.

Run `npm test` for the API and worker regression suites. Use `npm run build:all` to build both user interfaces.

1. Read [project instructions](AGENTS.md), [project memory](memory/PROJECT_MEMORY.md), [decisions](memory/DECISIONS.md) and [open questions](memory/OPEN_QUESTIONS.md).
2. Follow the [development handoff](docs/development/README.md) for the application boundaries, integration instructions and acceptance work.
3. Use the [25-day completion plan](docs/plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md) to sequence the remaining work. The [original 25-day plan](docs/plans/UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md), [technical specification](docs/plans/UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md) and [feature register](docs/registers/DAY_25_FEATURE_REGISTER.json) define the baseline scope.

## Repository layout

```text
dev/designs/homepage-concepts/  The Silver Edit homepage preview
apps/                  Next.js storefront, React staff admin, Fastify API and email worker
packages/              Shared React UI, commerce contracts and database adapters
infra/                 Deployment examples and recovery guidance
docs/
  development/         Development handoff and file-move manifest
  plans/               Readable project, technical and delivery plans
  analysis/            Business, regulatory and architecture analysis
  research/            Dated evidence and historical-site observations
  proposals/           Earlier discussion proposal
  content/             Editable Python document content
  registers/           Requirements, features, sources and page maps
  models/              Illustrative financial inputs and outputs
  templates/           Reusable business and product-review forms
  archive/             Superseded planning inputs and original empty note
memory/                Context, decisions, assumptions and open questions
scripts/               Document builders, model calculator and validation
assets/                Supporting document assets
deliverables/          Current PDFs/HTML and clearly separated archive
.local/                Ignored previews, bundled tools and migration backup
```

The Next.js storefront and React admin use component-driven design. The Fastify API uses Node SQLite locally and pg for PostgreSQL. Customer and staff sessions are scoped separately. Staff sign in with their work email and password. The production plan uses Hostinger and Cloudflare R2. The intended payment methods are Revolut, wallets and PayPal for eligible products and destinations, subject to merchant approval. The full product range remains the business objective.

## Useful commands

Run from the repository root:

```powershell
python scripts/check_workspace.py
python -m pip install -r scripts/requirements-docs.txt
python scripts/docs/build_technical_spec.py
python scripts/docs/build_25_day_development_plan.py
python scripts/docs/build_project_plan.py
python scripts/docs/build_client_proposal.py
python scripts/docs/build_ai_token_payment_proposal.py
python scripts/models/calculate_economics.py
```

The document builders use Windows fonts and overwrite their corresponding generated files. See [script notes](scripts/README.md) before editing or rebuilding.

Browse the [complete planning library](docs/README.md) or [deliverable index](deliverables/README.md). Existing commercial estimates and legal research retain their original dates and caveats; moving them does not refresh their evidence.
