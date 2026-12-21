# Specification: «Hisobotlar» Module & Executive Reports

> Source: `TZ: «Hisobotlar» moduli` (v1.0, 2026-12-19)  
> Decisions: [ADR 0031](../adr/0031-reports-module-and-executive-reports.md) (supersedes ADR 0030 Decision 6)  
> Status: Ready for phased implementation

## 1. Locked-in Decisions (TZ §17 + Architecture)

| Area | Decision |
|---|---|
| Report constructor | Not in MVP. Data-driven definition registry only. |
| Canonical route | `/reports` (single hub in sidebar). `/accounting/reports` redirects/links to `/reports?department=accounting`. |
| Executive primary format | A4 PDF (light theme, brand blue/white, logo, `2 / 5` pagination, timestamp `Asia/Tashkent`, signature block). |
| Executive secondary format | Read-only mobile-responsive (375 px) share link `/share/reports/[token]`. |
| Delivery channels | **MVP:** download (Excel/PDF/CSV), print, share link. **Phase 2:** Telegram Bot + Email (SMTP) + scheduled jobs. |
| PDF engine | Server-side HTML → PDF via Playwright/Chromium (shared template with preview, share link, and print). |
| Excel / CSV engine | Server-side `exceljs` (already installed) for `.xlsx`; UTF-8 BOM CSV without formulas. |
| Plain summary | Deterministic auto-generated facts + period delta in UZ/RU; editable by preparer before archiving. |
| Archive | Immutable snapshot in `report_archive`; soft-hide only (no delete); drift badge + `Qayta tayyorlash` (versioned). |
| Signatures & statutory forms | Printed `Tayyorladi` / `Tasdiqladi` blocks; ERI and statutory tax/bank forms deferred to v2. |
| Footer & watermark | `«Tradeops orqali tayyorlandi»` enabled by default (`Company.settings.reports.showPoweredByFooter`); optional `«Maxfiy»` PDF watermark (`confidentialWatermark`). |
| Languages & timezone | `uz` and `ru` only (`next-intl`); `Asia/Tashkent` (`dd.mm.yyyy`). |
| Confidential reports | Profit, margin/COGS, cost reports restricted server-side to Owner/Director/Accountant (`company_admin`, `super_admin`, `accountant`). Note: payroll (`ish haqi tarkibi`) is out of scope — no payroll model exists yet. |

---

## 2. Existing Code to Reuse (No Duplication)

- **Shared currency aggregation layer:** `backend/src/common/finance/currency-aggregates.ts`
  - `aggregateMoneyByCurrency`, `aggregateProfitByCurrency`, `aggregateDebtsByCurrency`, `resolveCurrencyPeriod`, `businessIsoDate`, `compareCurrencies`
- **Accounting reports:** `backend/src/modules/accounting/reports/accounting-reports.service.ts`
- **Dashboard summary & attention items:** `backend/src/modules/dashboard/dashboard-summary.service.ts` (reuse overdue customer, low stock, and attention-item rules — cap at 5 items for executive report!)
- **ExcelJS:** already installed in `backend/package.json` (reference pattern: `frontend/src/lib/accounting-export.ts`)
- **Redis:** `ioredis` already installed in `backend/package.json`
- **Audit logging:** `backend/src/modules/audit/audit.service.ts` (`AuditService.logAction`)
- **Settings:** `backend/src/common/utils/company-settings.ts` (extend `CompanySettings` with `reports?: ReportsSettings`)
- **Navigation:** `frontend/src/lib/navigation.ts` (single source for sidebar, mobile drawer, breadcrumbs, Go-to palette)
- **Formatting invariants:** `shared/format/money.ts` and `formatCurrency(amount, locale, currency)` (ADR 0010, ADR 0022, ADR 0023)

---

## 3. Data Model Changes (Prisma)

All tables MUST carry `tenantId` with explicit index and tenant filtering on every query. Additive, idempotent migration SQL.

```prisma
model ReportArchive {
  id             String   @id @default(uuid())
  tenantId       String   @map("tenant_id")
  reportCode     String   @map("report_code")
  version        Int      @default(1)
  parentId       String?  @map("parent_id")
  titleUz        String   @map("title_uz")
  titleRu        String   @map("title_ru")
  locale         Language @default(uz)
  periodFrom     DateTime @map("period_from") @db.Date
  periodTo       DateTime @map("period_to") @db.Date
  filters        Json     @default("{}")
  currencyMode   String   @map("currency_mode") // 'ALL_SEPARATED' | 'UZS' | 'USD'
  summaryText    String   @map("summary_text")
  preparerNote   String?  @map("preparer_note")
  payloadJson    Json     @map("payload_json")
  payloadHash    String   @map("payload_hash") // SHA-256 of canonical totals for drift detection
  sourceAsOf     DateTime @map("source_as_of")
  preparedById   String   @map("prepared_by_id")
  submittedTo    String?  @map("submitted_to")
  submittedAt    DateTime @default(now()) @map("submitted_at")
  filesJson      Json     @default("[]") // [{ format, storageKey, fileName, sizeBytes, sha256 }]
  hiddenAt       DateTime? @map("hidden_at")
  hiddenById     String?  @map("hidden_by_id")
  createdAt      DateTime @default(now()) @map("created_at")

  @@index([tenantId, reportCode, periodFrom, periodTo])
  @@index([tenantId, submittedAt])
  @@map("report_archive")
}

model ReportShareLink {
  id           String    @id @default(uuid())
  tenantId     String    @map("tenant_id")
  archiveId    String    @map("archive_id")
  token        String    @unique // 32+ bytes cryptographically random URL-safe token
  expiresAt    DateTime  @map("expires_at")
  passwordHash String?   @map("password_hash")
  revokedAt    DateTime? @map("revoked_at")
  revokedById  String?   @map("revoked_by_id")
  createdById  String    @map("created_by_id")
  viewCount    Int       @default(0) @map("view_count")
  lastViewedAt DateTime? @map("last_viewed_at")
  createdAt    DateTime  @default(now()) @map("created_at")

  @@index([tenantId, archiveId])
  @@map("report_share_links")
}

model ReportSchedule {
  id              String    @id @default(uuid())
  tenantId        String    @map("tenant_id")
  reportCode      String    @map("report_code")
  cronRule        String    @map("cron_rule") // e.g. weekly Mon 08:00, monthly 1st 08:00 Asia/Tashkent
  periodRule      String    @map("period_rule") // 'PREV_WEEK' | 'PREV_MONTH'
  recipients      Json      // [{ name, channel: 'TELEGRAM'|'EMAIL', address }]
  format          String    // 'PDF' | 'XLSX'
  locale          Language  @default(uz)
  isActive        Boolean   @default(true) @map("is_active")
  nextRunAt       DateTime  @map("next_run_at")
  lastRunAt       DateTime? @map("last_run_at")
  lastStatus      String?   @map("last_status") // 'OK' | 'FAILED'
  lastError       String?   @map("last_error")
  createdById     String    @map("created_by_id")
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")

  @@index([isActive, nextRunAt])
  @@index([tenantId])
  @@map("report_schedules")
}

model ReportExportJob {
  id           String    @id @default(uuid())
  tenantId     String    @map("tenant_id")
  userId       String    @map("user_id")
  reportCode   String    @map("report_code")
  format       String    // 'XLSX' | 'PDF' | 'CSV'
  locale       Language  @default(uz)
  paramsJson   Json      @map("params_json")
  status       String    @default("PENDING") // 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED'
  storageKey   String?   @map("storage_key")
  fileName     String?   @map("file_name")
  sizeBytes    Int?      @map("size_bytes")
  errorMessage String?   @map("error_message")
  createdAt    DateTime  @default(now()) @map("created_at")
  completedAt  DateTime? @map("completed_at")

  @@index([tenantId, userId, createdAt])
  @@map("report_export_jobs")
}

model ReportUserPreference {
  id           String    @id @default(uuid())
  tenantId     String    @map("tenant_id")
  userId       String    @map("user_id")
  reportCode   String    @map("report_code")
  isFavorite   Boolean   @default(false) @map("is_favorite")
  lastOpenedAt DateTime? @map("last_opened_at")

  @@unique([tenantId, userId, reportCode])
  @@map("report_user_preferences")
}
```

### `CompanySettings.reports` extension

```ts
reports?: {
  showPoweredByFooter?: boolean; // default true
  confidentialWatermark?: boolean; // default false
  defaultLocale?: 'uz' | 'ru';
  executiveContacts?: Array<{ name: string; email?: string; telegramChatId?: string }>;
};
```

---

## 4. Permissions & Role Matrix (TZ §12)

Extend `backend/src/common/auth/permission-catalog.ts` with module `reports` (using existing `PermissionAction` enum values — no enum migration required):
- `reports:view` — view Reports Center & run allowed reports
- `reports:create` — submit/archive reports & create share links / export jobs
- `reports:edit` — manage report schedules & edit report settings
- `reports:delete` — soft-hide archived reports (never hard-delete)

> Keep seed migration in sync with `permission-catalog.ts` (matching the pattern used in `production` and `accounting` permissions).

| Role (`SYSTEM_ROLES`) | Allowed departments / reports | Confidential (`profit`, `cost`) | Submit & share | Schedules | Hide archive |
|---|---|---|---|---|---|
| `super_admin`, `company_admin` | All | Yes | Yes | Yes | Yes |
| `accountant` | All | Yes | Yes | Yes | No |
| `salesperson` | Sales, Counterparties (own customers only) | **No** | Own only | No | No |
| `warehouse_manager` | Inventory, Purchases receipts | **No** | Own only | No | No |
| `cashier` | Finance (cash accounts) | **No** | No | No | No |
| `viewer` | Non-confidential `VIEW` only | **No** | No | No | No |

Every controller route enforces `PermissionsGuard`, `@RequirePermissions`, and report-definition `allowedRoles` / `isConfidential` checks on the server.

---

## 5. Report Definition Registry & MVP Catalog

Each report is registered as typed metadata in `backend/src/modules/reports/definitions/`:

```ts
export interface ReportDefinition {
  code: string;
  department: 'executive' | 'sales' | 'purchases' | 'inventory' | 'production' | 'finance' | 'accounting' | 'counterparties';
  stage: 'mvp' | 'v2';
  title: { uz: string; ru: string };
  question: { uz: string; ru: string };
  keywords: string[]; // plain search words in UZ/RU ("foyda", "qarz", "qoldiq", etc.)
  isConfidential: boolean;
  requiresSignature: boolean;
  supportedFilters: Array<'period' | 'currency' | 'warehouse' | 'counterparty' | 'manager'>;
  allowedModules: string[]; // checked against user permissions
  columns: ReportColumnDef[];
  buildSummary: (data: ReportData, locale: 'uz' | 'ru') => string;
}
```

### MVP Reports (11 Operational + 2 Executive)

1. **`executive-monthly`** (`executive`) — *«Oylik hisobot»*:
   - Page 1 (Summary): header (logo, company, period, preparer, date), 4–6 KPI cards segregated by currency (`Pul`, `Sotuv`, `Foyda`, `Qarzlar: menga qarz / men qarzman`, `Ombordagi mol`) with previous-period delta (`↑/↓ %`), 3–5 plain-language sentences, up to 5 attention items (`DashboardSummaryService`), 1–2 simple charts (sales trend, expense breakdown), `«Tayyorlovchi izohi»`.
   - Detail pages (1 page per table): Sales, Purchases, Cash Flow, Debts, Inventory Stock.
   - Last page: `Tayyorladi` / `Tasdiqladi` signature blocks, note, optional `«Tradeops orqali tayyorlandi»` footer.
2. **`executive-weekly`** (`executive`) — *«Haftalik hisobot»*: 1-page compact summary (`Pul`, `Sotuv`, `Qarzlar`, attention items).
3. **`sales-journal`** (`sales`) — *Sotuv jurnali*: date, number, customer, currency, amount, paid, debt, status (drill-down → `/sales/[id]`).
4. **`sales-by-customer`** (`sales`) — *Mijoz bo‘yicha sotuv*: customer, docs count, currency, amount, paid, debt.
5. **`sales-by-product-profit`** (`sales`, **confidential**) — *Mahsulot bo‘yicha sotuv va foyda*: product, qty, currency, revenue, COGS, profit.
6. **`purchases-journal`** (`purchases`) — *Xarid jurnali*: date, number, supplier, currency, amount, paid, debt.
7. **`inventory-stock`** (`inventory`) — *Qoldiq*: product, unit, qty, unit cost (`landedCost`), total value.
8. **`inventory-low-stock`** (`inventory`) — *Kam qoldiq*: product, current qty, min threshold.
9. **`production-documents`** (`production`) — *Hujjatlar ro‘yxati*: date, number, product, qty, status, cost.
10. **`finance-statement`** (`finance`) — *Kassa va bank ko‘chirmasi*: date, cash account, currency, inflow, outflow, running balance.
11. **`accounting-pnl`** (`accounting`, **confidential**) — *Daromad va xarajat (Foyda va zarar)*: revenue, COGS, expenses, profit per currency (reusing `AccountingReportsService` / `currency-aggregates.ts`).
12. **`counterparties-reconciliation`** (`counterparties`, **signature**) — *Akt sverka*: date, document, debit, credit, running balance, signature block.
13. **`counterparties-overdue`** (`counterparties`) — *Muddati o‘tgan qarzlar*: counterparty, amount, currency, overdue days.

---

## 6. File Format Rules (TZ §7)

- **File naming:** `[CompanySlug]_[ReportSlug]_[YYYY-MM].[ext]` (or `_YYYY-MM-DD_YYYY-MM-DD` for custom ranges).
- **Excel (`.xlsx`):** First sheet `«Xulosa»` (UZ) / `«Итоги»` (RU) with metadata + KPI cards; subsequent sheets detail tables. Real numeric cells, Excel `SUM()` formulas for totals, frozen header row, auto-filter enabled, currencies in separate columns/sheets, dates `dd.mm.yyyy`.
- **PDF (A4):** Light theme always, brand blue/white, logo + company name header, running header/footer with report name, period, `2 / 5` page number, generated timestamp (`Asia/Tashkent`). Long tables repeat `<thead>` across page breaks. Numbers right-aligned with thin-space thousands separators and explicit currency code.
- **CSV:** UTF-8 with BOM, tabular only, no formulas, `dd.mm.yyyy` dates.

---

## 7. API Surface (`backend/src/modules/reports/`)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/reports/catalog` | Filtered catalog by user permissions, favorites, recent, search keywords |
| `POST` | `/api/reports/:code/run` | Run report → returns `{ meta, kpis, summaryText, columns, rows, totals, asOf }` |
| `POST` | `/api/reports/:code/export` | Sync export (small) or enqueue `ReportExportJob` (large / > threshold) |
| `GET` | `/api/reports/jobs/:jobId` | Poll export job status & download URL |
| `GET` | `/api/reports/jobs/:jobId/download` | Stream finished export file (auth + tenant + permission checked) |
| `POST` | `/api/reports/:code/preview` | Return rendered HTML/PDF preview stream |
| `POST` | `/api/reports/:code/submit` | Freeze report into `ReportArchive` (+ generate PDF/XLSX snapshot) |
| `GET` | `/api/reports/archive` | List archived reports with filters/search + drift indicator (`isStale`) |
| `GET` | `/api/reports/archive/:id` | View archived snapshot |
| `POST` | `/api/reports/archive/:id/regenerate` | Re-run with same parameters as `version + 1` |
| `POST` | `/api/reports/archive/:id/hide` | Soft-hide (`reports:delete`) |
| `POST` | `/api/reports/archive/:id/share-links` | Create expiring/password-protected read-only share link |
| `DELETE` | `/api/reports/share-links/:id` | Immediately revoke share link |
| `GET` | `/api/public/share/reports/:token` | Public read-only endpoint (no auth; validates expiry, revocation, optional password) |
| `POST` | `/api/reports/favorites/:code` | Toggle favorite star |
| `GET/POST/PATCH/DELETE` | `/api/reports/schedules` | Phase 2 scheduled deliveries |
| `GET/PUT` | `/api/reports/settings` | Manage `Company.settings.reports` |

---

## 8. Frontend Routes & UI/UX (TZ §3, §5, §8, §11)

- `/reports` — **Reports Center**:
  - Top highlighted block: **Rahbar uchun hisobotlar** (`Oylik hisobot`, `Haftalik hisobot` — one-click prepare)
  - Search bar (`foyda`, `qarz`, `qoldiq`), department filter pills, `Sevimlilar`, `Oxirgi ochilgan`
  - Uniform cards: title, 1-sentence question, period picker, `Ochish` button
  - Tabs: `Hisobotlar` | `Arxiv` | `Rejalashtirilganlar`
- `/reports/[code]` — **Report Screen**:
  - Top bar: report title, period presets (`Bugun`, `Bu hafta`, `Bu oy`, `O‘tgan oy`, `Chorak`, `Yil`, `Boshqa`), currency filter (`UZS`, `USD`, `Ikkalasi alohida`), applicable filters, `Ma’lumot: DD.MM.YYYY, HH:mm holatiga`
  - Right actions: `Yuklash` (Excel, PDF, CSV), `Oldindan ko‘rish`, `Yuborish` (share link / Phase 2 Telegram & Email), `Topshirish (arxivga)`, `Chop etish`
  - 1-sentence summary + KPI cards + sortable/searchable/paginated table with pinned totals row + drill-down click to source document
  - Mobile (375 px): cards instead of wide table, `>= 44 px` touch targets
  - Dark & Light mode on screen; **always Light** in PDF/Excel preview and downloads
- `/share/reports/[token]` — **Public Executive View** (outside `(dashboard)` shell; no sidebar/auth; optional password gate; mobile-first 375 px; read-only)
- `/accounting/reports` — redirect/link to `/reports?department=accounting`
- Module shortcuts — small `«Hisobotlar»` button in Sales, Purchases, Inventory, Production, Finance, Counterparties headers linking to `/reports?department=<key>`

---

## 9. Acceptance Test Matrix (TZ §14: A–N)

| ID | Scenario | Verification |
|---|---|---|
| A | 3-click download | Select report → period → Excel downloads |
| B | Consistency | Automated test compares screen API totals vs exported Excel totals & Dashboard/Accounting aggregates |
| C | Currency segregation | UZS & USD never summed; separate columns/sheets |
| D | Executive monthly | 1-page summary, plain sentences, previous-period delta, signature block |
| E | Readable without platform | Manual UX check of standalone PDF by non-user |
| F | Share link expiry | Expired token returns 410/403; read-only |
| G | Share link revoke | Revoked token fails immediately |
| H | Archive immutability | Post-submit cancellation leaves snapshot intact + shows `«Joriy ma’lumot farq qiladi»` |
| I | Scheduled send (Phase 2) | Monday cron sends weekly report & writes `ReportArchive` |
| J | RBAC confidentiality | `salesperson` cannot list/run/export `sales-by-product-profit` or `accounting-pnl` (403) |
| K | Large export (100k rows) | Runs via async `ReportExportJob` in `< 60s`; UI stays responsive |
| L | Empty period | Shows `«Bu davrda ma’lumot yo‘q»` |
| M | Mobile 375 px | Table collapses to cards; public share view readable without horizontal scroll |
| N | Audit log | Export, share link, submit, and hide events recorded in `audit_logs` |

---

## 10. Phased Implementation Sequence

1. **Core engine & schema:** Prisma migration (`report_archive`, `report_share_links`, `report_schedules`, `report_export_jobs`, `report_user_preferences`), permissions + seed migration, `ReportsModule`, definition registry, shared export/storage interface, `exceljs` + CSV exporters, `ReportExportJob` async runner.
2. **Reports Center & MVP operational reports:** `/reports` & `/reports/[code]` UI, UZ/RU translations, sidebar update + `/accounting/reports` link/redirect + module shortcuts, all 11 MVP operational reports wired to shared aggregates + consistency tests.
3. **Executive Monthly & Weekly reports + PDF engine:** Shared A4 HTML print template, Playwright/Chromium PDF service, plain-language auto-summary generator (UZ/RU), charts, editable summary/note before submit.
4. **Archive & Share Links:** `Topshirish` snapshot flow, SHA-256 drift detection (`«Joriy ma’lumot farq qiladi»`), versioned `Qayta tayyorlash`, soft-hide, public `/share/reports/[token]` mobile view with expiry/password/revocation.
5. **Phase 2 delivery & scheduling:** Telegram Bot adapter, Email (SMTP) adapter, `report_schedules` UI + cron dispatcher + failure notifications.
6. **v2 reports & polish:** Remaining TZ §4 `v2` reports, ERI/statutory templates (if requested), user acceptance test pass (A–N).
