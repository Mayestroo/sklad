# 31. Reports Module & Executive Reports Architecture (TZ v1.0)

## Status
Accepted (2026-12-21)

## Context
TZ «Hisobotlar» moduli (v1.0, 2026-12-19) defines a unified Reports Center, department operational reports (MVP and v2), executive Monthly/Weekly reports readable without entering the platform, immutable archiving, read-only share links, scheduled delivery, and RBAC/audit requirements. Section 17 of the TZ left several product and technical choices open for confirmation before implementation.

Additionally, Decision 6 of [ADR 0030](./0030-dashboard-redesign-and-currency-rules.md) placed the canonical Reports hub at `/accounting/reports`, whereas the new TZ mandates a dedicated top-level `/reports` center with the Accounting tab linking to it.

## Decisions

1. **Product scope & phased rollout**
   - **No report constructor in MVP.** Screen is the primary view; Excel, PDF, and CSV are faithful server-generated copies of the exact same dataset.
   - **Executive Monthly and Weekly reports** are prioritized immediately after the core definition runner and MVP operational reports because they deliver the highest standalone value.
   - **Single source of truth:** Reports read from the existing shared aggregate layer (`backend/src/common/finance/currency-aggregates.ts`) and `AccountingReportsService`, keeping numbers identical across Bosh sahifa, Buxgalteriya, screen reports, and exported files (ADR 0023, ADR 0030).

2. **Canonical Reports Center (supersedes ADR 0030 Decision 6)**
   - **Supersedes ADR 0030 Decision 6:** `/reports` is the single canonical Reports Center («Hisobotlar» / «Отчёты») in the main sidebar.
   - The Accounting section's «Hisobotlar» tab and `/accounting/reports` route link/redirect to `/reports?department=accounting` (existing `/accounting/reports` API endpoints remain untouched for backward compatibility and reuse).
   - Each module (Sales, Purchases, Inventory, Production, Finance, Counterparties) adds a shortcut button linking to `/reports?department=<key>`.
   - `/analytics` remains «Analitika» / «Аналитика» as a separate visual analytics view.

3. **Executive report formats & delivery channels (TZ §17)**
   - **Primary format:** A4 **PDF** (light theme always, brand colors blue & white, company logo, page numbers `2 / 5`, timestamp in `Asia/Tashkent`, signature blocks for `Tayyorladi` / `Tasdiqladi`).
   - **Secondary format:** Read-only, mobile-responsive (375 px) browser **share link** (`/share/reports/[token]`) with configurable expiry (`7` or `30` days), optional password (`passwordHash` via bcrypt), and instant revocation.
   - **MVP delivery:** Direct download (Excel, PDF, CSV), browser print, and share link creation.
   - **Phase 2 delivery:** Automated **Telegram Bot** and **Email (SMTP)** sending plus `report_schedules` cron execution. Telegram is prioritized over Email as the primary executive channel in Uzbekistan, with Email configured alongside it when SMTP credentials are supplied.

4. **Server-side PDF & Excel rendering strategy**
   - **Excel (`.xlsx`):** Server-side via the already-installed `exceljs` package (true numeric values, Excel formulas for totals, frozen header, auto-filter, separate columns or sheets per currency, `«Xulosa»` sheet first).
   - **CSV:** Server-side UTF-8 (with BOM for Excel compatibility), tabular only, no formulas.
   - **PDF:** Server-side **HTML → PDF via headless Chromium (Playwright)** using a dedicated shared report print template. This guarantees pixel-consistent output across the in-app PDF preview, the downloadable PDF, the mobile share link, and direct printing — including full Cyrillic/Uzbek Latin glyph coverage and crisp charts. Rendering runs inside a controlled worker pool with a bounded concurrency limit so web requests do not stall. (If a deployment host cannot run Chromium, PDF generation must fail explicitly with a clear bilingual error rather than silently returning another format — ADR 0022.)

5. **Plain-language auto-summary & immutability (TZ §6.2, §9, §17)**
   - Summaries are generated deterministically from real report numbers in plain UZ/RU prose: facts and previous-period comparisons only, no opinions or advice, no accounting jargon, currencies segregated (`UZS` and `USD` never summed). If no previous-period data exists, comparison text is omitted.
   - Preparers may edit the generated summary and add a short `«Tayyorlovchi izohi»` **before** submitting (`Topshirish`).
   - Once submitted, the report is frozen in `report_archive` (data payload JSON, summary text, note, metadata, generated file artifacts/references). It can **never** be mutated or hard-deleted (only soft-hidden via `hiddenAt` by authorized roles).
   - When live data diverges from an archived snapshot's hash/totals, the UI displays a badge (`«Joriy ma’lumot farq qiladi»`) and a `«Qayta tayyorlash»` action that creates a new version (`version + 1`) while preserving the original.

6. **Signatures, statutory forms, footer, and languages (TZ §17)**
   - **Signatures:** Printed signature blocks (`Tayyorladi` / `Tasdiqladi`) are sufficient for v1. Electronic signature (ERI / E-IMZO) integration is deferred to v2.
   - **Statutory tax/bank forms:** Standard Tradeops A4 layouts ship in v1 (including a clean `Akt sverka` with debit/credit/balance and signature block). Strict government/bank statutory form overrides can be added as versioned templates later without changing report data contracts.
   - **Footer & watermark:** `Company.settings.reports.showPoweredByFooter` defaults to `true` (`«Tradeops orqali tayyorlandi»`, toggleable in settings). `Company.settings.reports.confidentialWatermark` defaults to `false` (optional `«Maxfiy»` PDF watermark).
   - **Languages:** `uz` and `ru` only, matching the platform standard (`next-intl` and `I18nMiddleware`). No hardcoded user-facing strings.

7. **Confidential reports & RBAC (TZ §12, §17)**
   - Confidential reports (`isConfidential: true`: profit reports, cost/COGS breakdowns, product profitability, and future payroll reports) are restricted server-side to `super_admin`, `company_admin`, and `accountant` (owner/director/accountant equivalents).
   - Payroll (`ish haqi tarkibi`) is **not** part of the current database schema and is explicitly marked out-of-scope until a Payroll module exists.
   - Server enforces row/scope filtering as well as report access (e.g., `salesperson` sees only own customers/sales documents when scoped).
   - File exports must enforce the exact same permission check as screen views.

8. **Background jobs & storage**
   - Small reports render synchronously (target `< 3s`).
   - Large exports (up to `100,000` rows, target `< 60s`) and scheduled deliveries run asynchronously via a Redis/DB-backed job tracker (`report_export_jobs`), returning status updates and a download action without freezing the UI. Existing `ioredis` infrastructure is reused; if Redis is unavailable, fallback to DB-polled queue worker is explicit in configuration (never silently dropping jobs).
   - Generated archive binaries and large exports are stored behind a storage adapter interface (local disk volume in single-node VPS deploys, S3-compatible bucket ready via env config) with DB metadata storing `storageKey`, `sha256`, `sizeBytes`, and `mimeType`.

9. **Audit logging**
   - Every view-export (Excel/PDF/CSV), share link creation/revocation, submission/archiving, hide action, and scheduled send is logged via `AuditService` (`entityType: 'Report' | 'ReportArchive' | 'ReportShareLink' | 'ReportSchedule'`, keeping action metadata, recipient, format, and locale in `newValue`) without breaking existing `AuditAction` enum consumers.

10. **Deferred to v2**
    - Custom report builder / constructor
    - Electronic signature (ERI / E-IMZO) integration
    - Multi-company consolidation
    - Direct submission to tax/bank APIs
    - Non-MVP reports marked `v2` in TZ §4 (`Yetkazib beruvchi bo'yicha`, `Kirim-chiqim harakati`, `Xomashyo sarfi`, `Tannarx kalkulyatsiyasi`, `Pul oqimi`, `Konvertatsiyalar`, `Xarajatlar`, `Mol-mulk va qarzlar (balans)`, `Aylanma-saldo / Provodkalar jurnali` unification)

## Consequences
- Teams can implement the module incrementally in 6 vertical slices without blocking on external credentials (Telegram/SMTP) or legal forms.
- One single report definition registry powers UI cards, API queries, exports, previews, share links, and schedules — guaranteeing consistency and preventing duplicate business logic.
- Superseding ADR 0030 Decision 6 requires updating the sidebar (`frontend/src/lib/navigation.ts`), Accounting «Hisobotlar» tab, and `frontend/src/app/[locale]/(dashboard)/accounting/reports/page.tsx` when Phase 2 of implementation lands.
