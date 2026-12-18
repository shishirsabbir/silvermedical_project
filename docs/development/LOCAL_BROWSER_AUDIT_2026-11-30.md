# Local storefront and staff browser audit

**30 November 2026.** The audit ran on Windows against a production Next.js storefront build, a production Vite staff build and an isolated Fastify/SQLite development service. The catalogue and credentials were synthetic. The store used its GB catalogue and local payment simulator. Requests remained on loopback.

## Accessibility and navigation

Playwright 1.64.0 and Chromium 156.0.8078.4 ran axe-core 4.14.1 against WCAG 2.0/2.1 A and AA, WCAG 2.2 AA and best-practice tags. Each row below was checked at 390 × 844 and 1440 × 900. Checkout contained a real fixture product, and its delivery form was visible. The staff overview and catalogue used an authenticated MFA session.

| View | Automated violations, phone / desktop | Horizontal overflow, phone / desktop |
| --- | --- | --- |
| Store homepage | 0 / 0 | No / No |
| Search for gloves | 0 / 0 | No / No |
| Gloves product detail | 0 / 0 | No / No |
| Guest checkout | 0 / 0 | No / No |
| Staff sign-in | 0 / 0 | No / No |
| Staff overview | 0 / 0 | No / No |
| Staff product catalogue | 0 / 0 | No / No |

The first pass found that three guide links omitted the visible “Read the guide” text from their accessible names. The desktop basket name also inserted punctuation between its visible label and quantity. Both shared components were corrected and retested.

Keyboard actions moved navigation into the main content from each storefront skip link. Enter opened the department menu and Escape returned focus to its trigger on both viewports. The phone staff drawer also opened, closed with Escape and restored focus. The browser recorded zero attempted third-party requests across these views. Axe returned colour-contrast items for manual inspection on some composed backgrounds. Screen-reader, zoom, full manual contrast review and real payment overlays remain outside this sample.

## Performance and search

Lighthouse 13.6.0 used Chrome 158.0.8127.37, its default simulated mobile profile and its desktop preset. Each navigation used a fresh browser context. The checkout run populated only the guest basket in local storage and confirmed the delivery form after navigation. The development service, browser and both builds ran on one workstation. Network conditions and payment scripts on a deployed store will differ.

| Route | Mobile scores → median | Desktop scores → median | Median LCP, mobile / desktop | SEO, mobile / desktop |
| --- | --- | --- | --- | --- |
| Homepage | 89, 95, 96 → **95** | 100, 100, 100 → **100** | 2.86 s / 0.73 s | 69 / 69 |
| Search | 89, 96, 96 → **96** | 100, 100, 100 → **100** | 2.71 s / 0.65 s | 69 / 69 |
| Product | 98, 97, 97 → **97** | 100, 100, 100 → **100** | 2.41 s / 0.65 s | 69 / 69 |
| Populated checkout | 98, 98, 98 → **98** | 99, 99, 99 → **99** | 1.06 s / 0.25 s | 66 / 66 |

The mobile homepage's largest painted element was the hero photograph. The earlier three-run median performance score was 91 with 151 ms total blocking time. The final build selected and preloaded the matching hero crop and rendered static editorial sections on the server while keeping the product shelf interactive. The retest recorded a median score of 95 and 25 ms total blocking time. Median LCP was 2.86 s in both builds. The first mobile homepage and search runs each scored 89. Keyboard and pointer checks confirmed the responsive hero source, shelf filters and grid/list switch on the final build.

All four routes deliberately return a prelaunch indexing restriction. The only failed scored SEO audit was `is-crawlable`. Keep the release decision explicit for each public template and keep checkout private. These scores establish a local baseline and do not measure UK field traffic or provider wallet performance. [Project verification targets](../plans/SILVER_MEDICAL_25_DAY_COMPLETION_PLAN.md)

## Repeat the checks

Install the locked workspace dependencies. Use a disposable SQLite file and development staff bootstrap. Run the following PowerShell blocks from the repository root in separate terminals. The current audit signs in with the email and password from the private bootstrap file.

```powershell
$env:PORT='4188'
$env:SILVER_SQLITE_PATH='.local/web-audit/audit.sqlite'
$env:SILVER_STAFF_FILE='.local/web-audit/staff.json'
$env:SILVER_ORIGINS='http://127.0.0.1:3119,http://127.0.0.1:5188'
npm run dev:api
```

```powershell
$env:SILVER_COMMERCE_API_URL='http://127.0.0.1:4188'
npm run build
npm run start -w @silver-medical/storefront -- --hostname 127.0.0.1 --port 3119
```

```powershell
$env:API_URL='http://127.0.0.1:4188'
npm run build:admin
npm exec -w @silver-medical/admin -- vite preview --host 127.0.0.1 --port 5188 --strictPort
```

Install the isolated measurement dependencies under `.local`, run the checks and review the JSON output. Python Playwright requires its Chromium runtime. Supply the installed Chrome executable to Lighthouse.

```powershell
npm install --prefix .local/web-audit-tools --no-audit --no-fund --ignore-scripts lighthouse@13.6.0 axe-core@4.14.1
python -m pip install playwright==1.64.0
python -m playwright install chromium
python scripts/ops/accessibility-audit.py --store http://127.0.0.1:3119 --admin http://127.0.0.1:5188 --staff .local/web-audit/staff.json --axe .local/web-audit-tools/node_modules/axe-core/axe.min.js --output .local/web-audit/axe.json
node scripts/ops/performance-audit.mjs http://127.0.0.1:3119 .local/web-audit-tools "$env:ProgramFiles/Google/Chrome/Application/chrome.exe" .local/web-audit/lighthouse.json 3
```

The two runners preserve per-route evidence, including affected nodes, keyboard outcomes, SEO failures and lab timing metrics. [Accessibility runner](../../scripts/ops/accessibility-audit.py) and [performance runner](../../scripts/ops/performance-audit.mjs).
