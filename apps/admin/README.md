# Silver Medical staff workspace

The React staff application uses Tilework UI with same-origin Fastify sessions. The shell adapts to the signed-in staff member's role. Writes use the API's SQLite development database. The [admin feature inventory](../../ADMIN_PANEL_FEATURES.md) records local coverage and the storefront controls that still need implementation.

## Run locally

1. From the repository root install the workspaces with `npm install` and start the platform with `npm run dev`. To run only the API and admin, start `npm run dev:api` and `npm run dev:admin` in separate terminals.
2. Open the staff URL printed by Vite, normally `http://127.0.0.1:5173`. The development proxy sends `/api/v1` to `http://127.0.0.1:4100`. Override the upstream with `API_URL` and set `SILVER_ORIGINS` on the API when using a custom browser origin.
3. On a fresh database, select **Get started** on **Set up WorkSpace**, create your Super Admin account and then sign in. The Overview offers links to delivery settings, catalogue structure and staff access. The staff session uses an HTTP-only cookie.
4. For another staff member, use **Staff access → Invite staff**. The recipient selects **Accept a staff invitation**, enters the invitation token and chooses a password. The [service email worker](../worker/README.md) handles delivery.

## Add a product with photos

1. Open the Staff URL printed by `npm run dev` and sign in with an administrator or catalogue account.
2. Select **Add product** and enter the name, department and pricing. WorkSpace assigns the SKU on the first save. The URL slug is generated from the product name and can be unlocked with the pencil button. Use the description toolbar for headings, bold, italic, lists and links.
3. Choose **Own stock** or **Dropshipping**. Dropshipping requires the supplier's SKU or article number and the product source URL. These details are visible to catalogue staff and administrators. Dropshipping records need a supplier fulfilment connection before online checkout.
4. Under **Product identifiers**, record the brand, manufacturer and barcode. Mark an identifier verified after checking the manufacturer or packaging source. In **Packaging and fulfilment**, the contained SKU fills in when the inner pack level, product family and variant identify a single match. Select a pack when several match, or choose **Contents sold only in this pack**. Use **Catalogue JSON** for a single SKU that needs additional lanes, detailed documents or offer rules. [v1 catalogue contract](../../docs/registers/SILVER_MEDICAL_PRODUCT_SCHEMA_V1.json)
5. In **Product images**, choose one or more still JPEG, PNG or WebP files up to 12 MiB each. Review the original and optimised dimensions, choose a crop preset or open **Edit image**, then select **Add to gallery**. Set the main image before saving. Use **Supplier and review evidence** to prepare one supplier lane, evidence, photo rights and the markets being reviewed.
6. Select **Save draft** and read **Publication readiness**. In the catalogue, open **More actions → Review status** and choose the eligible destinations and payment routes. The prepared-scope confirmation applies to the selected markets. Receipts for structured SKUs use the approved supply lane and require any configured tracking information.
7. For existing uploads, open **Media library → Product folders** and find the product by name or SKU. Each SKU gets a folder when it receives its first upload. Inside a folder, browse, search and sort its files, open an image editor, or select **Upload to this folder**. Use **Upload to product** to pick an upload destination from anywhere in the library.

In **Media library → All media**, search by filename, product name or SKU. Use the file type filter for product documents or private evidence. Image uploads are reviewed one file at a time. In a product folder, **Upload image** saves each confirmed file. In the product form, **Add to gallery** stages the image until the product is saved.

From upload review, **Edit image** opens a full-page workspace. Select **Done** to apply your edits and return to the same file in review. The upload queue and unsaved product details stay in place.

The tool rail opens Crop, Resize, Presets, Layers and History. A fresh upload edit starts on a 1000 × 1000 px canvas with the full image centred proportionally. Explicit review crops, saved projects and recovered drafts open at their own dimensions. **Presets** fits the composition to catalogue square, portrait, landscape or wide sizes. Use **Save current size** to reuse named dimensions in this browser.

Use **Layers** to add images, text or shapes and control their position, order, visibility and appearance. **History** lets you revisit steps during the editing session. Download the canvas as WebP, PNG or JPEG. When you edit a library image, WorkSpace can restore the current edit in the same browser. **Save copy** adds an editable WebP to the same SKU folder, retains its main image and moves the product to draft for review.

Review shows the original dimensions and the 1000 × 1000 px upload preview for each photo. WorkSpace scales the complete image proportionally, centres it on solid white and converts it to an opaque WebP before upload. Rectangular photos gain white space and transparent areas become white. An explicit crop sets the content inside the same square output. This also applies to Media Library copies.

The API enforces the square master for new uploads and generates 245, 500 and 750 px square display sizes. New photos and edited copies receive a filename such as `arterial-catheter-22g-SMH000001-01.webp`. The draft gallery previews the name and adds the SKU when it is assigned. The sequence belongs to the image, so changing the main image keeps the same filename. Original files and layer sources stay in protected storage. The local default is `.local/media/`, and `SM_MEDIA_DIR` overrides it.

For batch intake, open **Catalogue → Import CSV** and choose **Catalogue JSON v1**. The preview checks up to 250 distinct SKU drafts and rolls back its writes. Importing a valid batch creates drafts together. Review pack, price, tax and market evidence before approval.

### Catalogue structure

Open **Catalogue structure** to manage **Department → Category → Subcategory → Type** under **Human**, **Dental** and **Veterinary**. Select a parent, then use **+** in the next column to add a category, subcategory or type with a name and icon. Select an entry to edit it, or choose **View products** to filter the catalogue to that branch.

In **Add product** or **Edit product**, use **Catalogue classification** to choose a department and any deeper levels that apply. The **+** buttons create levels without leaving the product form. Existing products are migrated by SKU, with their files and existing assignments carried over to the new structure. The storefront shows branches with approved products for the selected destination.

For a later R2 cutover, configure the server-side storage driver and bucket, copy the existing objects with their keys and verify them before switching the API. The storefront and admin keep using the same API URLs. [Storage and recovery guide](../../infra/README.md)

## Markets and Country Data

In **Settings → Country Data**, search the 249 bundled countries and territories. Edit the name, region, codes, currencies and time zones, or add a new country. Upload a flag or choose an image from the approved Media Library. **Restore bundled flag** is available for countries with a reference flag installed. The country record shows who changed it and when. [VPS asset loading](../../infra/README.md#load-country-reference-assets-on-the-vps)

In **Settings → Markets**, select **Add market** and choose a country. A new market starts in Draft. Configure its currency, price list, tax, delivery, returns, payment methods and buyer access. Add prices by SKU and preview a basket before opening the market. Opening enables the destination for storefront selection. Pausing closes it to new orders. Great Britain and Northern Ireland retain separate market and delivery settings.

Catalogue staff choose configured markets under **Markets to review** and in **Review status**. Publication checks apply per SKU and destination. The public catalogue requires a price for that market when it uses a price list. Checkout records the selected price, currency and returns terms with the order. Non-GBP checkout currently uses the development payment simulator. GBP is the currency supported by the current external adapters.

## Delivery profiles

In **Settings → Delivery**, administrators can add and edit named delivery profiles with compatible services. In the product form, choose a saved profile under **Packaging and fulfilment**. New products default to **Standard parcel**, which starts with compatibility for Standard and Express delivery.

Checkout offers services compatible with every product in the basket and enabled for its destination. The market supplies the charge, free delivery threshold and tax. Use the market preview to check a SKU before publishing it. For advanced catalogue JSON, use the profile ID shown in its edit dialog.

## Work areas

| Work area | Operations |
|---|---|
| Overview | Open role-specific queues for catalogue review, dispatch, stock, professional applications, finance and failed mail. Use **Search WorkSpace** to jump to a product, order or lot. |
| Product catalogue | Find, create and edit SKU drafts. Import CSV with a dry run and per-row results. Maintain variants, pack, price, VAT, professional entitlement and regime. Attach product images and private evidence. Record a publication decision for specific destinations, payment routes and feeds. Inspect prior decisions. |
| Product images | Search by product or SKU, open its gallery, choose the main photo and manage additional photos. |
| Stock register | Receive into a location and lot, record expiry, adjust quantities with a reason, quarantine and release stock, and inspect movement history. |
| Orders & returns | Look up customer orders, print a pick and pack sheet with lots, serials and locations, dispatch selected lines in one or more tracked shipments, receive a requested return against its original lot into quarantine, and issue a partial or full refund. |
| Professional review | Review applicant details, grant entitlement codes, reject an application or revoke approval. |
| Finance | Review captured charges, refunds and unresolved payment handoffs. Check the provider, compare a settlement CSV, download exceptions, and export the ledger. |
| Staff access | Invite and deactivate staff, assign roles, review their capabilities, and manage account recovery and sessions. |
| Settings | Maintain private store identity, delivery, integration status, profile and personal preferences. Configure standard and express delivery independently for GB and Northern Ireland. Each rate review retains the reviewer, reason and before-and-after values. |
| Activity Log | Filter activity by area, staff member, action, record or date. Open the affected record. Administrators can export the filtered log. |
| System status | Inspect database and media checks, configured payment methods, email worker status, failed messages and the latest reported database recovery check. Retry failed service emails from the email queue. |
| Notifications and bug reports | Open staff notifications from the top bar. Report a bug with reproduction details and an optional private screenshot. Follow discussion and status through assignment, fix and independent verification. |

The API enforces staff roles on every protected route. Invitation, approval, inventory and financial actions become available to the applicable role. The product editor submits the last observed version. Stock receipts, shipments, returned units and refunds carry a retry key maintained in the browser tab.

## Design and verification

The [staff workspace styles](src/live/workspace.css) use square Tilework surfaces, Manrope and a deep pine sidebar. The [interactive mockups](../../dev/admin/workspace/index.html) show Overview, Catalogue and Delivery Settings. [Workspace components](src/live/kit.tsx) connect Tilework controls to the Fastify workflows.

The [pinned Tilework package](../../packages/vendor/tilework-ui-0.1.0.tgz) was packed from the supplied local Tilework build. Installs resolve it from this repository. To update it, build and pack a reviewed version from the Tilework source, add its tarball under `packages/vendor/`, then update the admin dependency and lockfile together.

The previous Pine & Pearl design is available at `?preview=theme` or in the [standalone theme](../../deliverables/html/SILVER_MEDICAL_ADMIN_THEME.html). That composition uses illustrative records from [sample-data.ts](src/sample-data.ts).

Run `npm run build:admin` for TypeScript checks and a Vite production bundle. Deploy the generated assets behind an origin that also serves `/api/v1`. With Python Playwright and Chromium installed, run `python apps/admin/tests/workspace_smoke.py` from the repository root. It starts isolated local services and exercises staff sign-in, catalogue review, stock, split dispatch, return quarantine, refund, settlement comparison, invitation enrolment and mobile role navigation.
