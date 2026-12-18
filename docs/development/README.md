# Development handoff

**The Silver Edit** is the selected direction for the Next.js storefront. Start the app from the repository root with `npm install` and `npm run dev`. The homepage at `/` and component gallery at `/design-system` use the same UI components and design tokens. See the [storefront handoff](../../apps/storefront/README.md), [component reference](../../packages/ui/README.md) and [offline visual reference](../../dev/designs/homepage-concepts/README.md).

The Tilework React staff workspace calls the same Fastify API as the storefront. The email worker consumes the database outbox. The root starter runs all four processes. [Admin feature inventory](../../ADMIN_PANEL_FEATURES.md) · [Current implementation and acceptance](IMPLEMENTATION_STATUS.md) · [Staff guide](../../apps/admin/README.md) · [API guide](../../apps/api/README.md)

## Implementation references

| Reference | Use |
|---|---|
| [Technical specification](../plans/UK_MEDICAL_ECOMMERCE_TECHNICAL_SPECIFICATION.md) | Proposed architecture, workflows, security and acceptance requirements |
| [Technical requirements](../registers/TECHNICAL_SPEC_REQUIREMENTS.json) | Requirement identifiers and verification expectations |
| [25-day development plan](../plans/UK_MEDICAL_ECOMMERCE_25_DAY_DEVELOPMENT_PLAN.md) | Collaborative design, product intake, delivery tasks and release gates |
| [25-day completion plan](../plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md) | Remaining daily work, accountabilities, acceptance evidence and release decision from the current codebase |
| [Feature register](../registers/DAY_25_FEATURE_REGISTER.json) / [daily plan](../registers/DAY_25_DAILY_PLAN.json) | Planned scope and task tracking; entries are not completed work |
| [API and admin analysis](../analysis/20_API_FRAMEWORK_AND_ADMIN_ARCHITECTURE.md) | Historical framework comparison and proposed service boundaries. Fastify is the selected API framework. |
| [Decisions](../../memory/DECISIONS.md) / [open questions](../../memory/OPEN_QUESTIONS.md) | Confirmed directions versus choices requiring evidence or a decision |

The reported 250 warehouse products require reconciliation into actual SKUs, quantities and sale evidence. The previously illustrated calendar remains an assumption; this file does not establish an agreed kickoff or launch date.

## Code locations

| Location | Intended responsibility | Status |
|---|---|---|
| `apps/storefront/` | Next.js customer shopping experience | Responsive catalogue, accounts, basket, checkout, delivery tracking, returns, message previews and interactive design gallery. See the [storefront guide](../../apps/storefront/README.md). |
| `apps/admin/` | React staff workspace | Catalogue, import, review, receipts, stock, orders, returns, finance and staff access |
| `apps/api/` | Fastify | Authoritative catalogue, identity, checkout, fulfilment, ledger and audit |
| `apps/worker/` | Service email | Durable outbox with retries, local mailbox and SMTP transport |
| `packages/contracts/` | Browser-safe commerce contract | Checkout schemas and shared projection types |
| `packages/ui/` | Shared presentation components and tokens | Controls, navigation, overlays, feedback and shopping |
| `packages/database/` | Server-only connection | SQLite and PostgreSQL transaction adapters |
| `infra/` | Operations | Recovery and deployment handoff |

## Next acceptance run

Use the implementation record to reproduce a synthetic order through return, refund and restore. Rehearse the hosted provider flows with an authorised merchant sandbox. The warehouse and catalogue owners can supply the first real SKU dossier, lot count, pack, price, tax, rights and permitted destinations for a separate staging acceptance run. Record its disposition in the existing SKU intake materials. [Acceptance record](IMPLEMENTATION_STATUS.md) · [25-day plan](../plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md)

GB, Northern Ireland and later European destinations require separate treatment. Product routes, publication eligibility, buyer entitlement, payment acceptance and feed eligibility remain independent controls. The full-catalogue objective is preserved.

## Organization and recovery

The previous top-level analysis, research, proposals, models and templates now live under `docs/`. Readable plans, Python document content and JSON registers have separate folders. Builders moved from `tools/` into `scripts/docs/` and `scripts/models/`. Current outputs moved from `output/` to `deliverables/`; the superseded whole-project one-sheet and its builder/input are marked as archive.

Original file destinations and migration hashes are in [FILE_MOVES.json](FILE_MOVES.json). Original project files are backed up under `.local/organization/originals/`; the one-time migration script is retained beside them. PDF previews and bundled Poppler tools are preserved under `.local/pdfs/` and `.local/tools/`. Nothing was deleted. The original empty `Note.md` is retained under `docs/archive/notes/`.

See [validation results](VALIDATION.md) for preservation checks and document rebuild verification.

The workspace had no Git repository when inspected. `.gitignore` is prepared for future version control; initialization, remotes and commits remain unconfigured. Keep `.local/` available until you are satisfied with the migration. Do not copy that backup into source control.
