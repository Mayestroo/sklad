import type { TranslatableField } from './i18n';

export type ReportDepartment =
  | 'executive'
  | 'sales'
  | 'purchases'
  | 'inventory'
  | 'production'
  | 'finance'
  | 'accounting'
  | 'counterparties';

export type ReportStage = 'mvp' | 'v2';

export type ReportFilterKey =
  | 'period'
  | 'currency'
  | 'warehouse'
  | 'counterparty'
  | 'manager';

export type ReportExportFormat = 'XLSX' | 'CSV' | 'PDF';

export type ReportCurrencyMode = 'ALL_SEPARATED' | 'UZS' | 'USD';

export type ReportColumnType =
  | 'text'
  | 'date'
  | 'number'
  | 'money'
  | 'percent'
  | 'status';

export interface ReportColumnDef {
  key: string;
  label: TranslatableField;
  type: ReportColumnType;
  /** Key holding the row's currency code for `type: 'money'`. */
  currencyKey?: string;
  /** Fixed currency code for columns representing one currency explicitly. */
  fixedCurrency?: string;
  /** Whether Excel adds a `SUM()` formula row at the bottom. */
  summable?: boolean;
  align?: 'left' | 'right';
}

export interface ReportKpiCard {
  key: string;
  label: TranslatableField;
  /** Never sums across currencies; each currency gets its own entry. */
  values: Array<{
    currency?: string;
    value: number;
    previousValue?: number | null;
    changePercent?: number | null;
  }>;
  unit?: string;
}

export interface ReportRow {
  id: string;
  /** Optional click-through href to the source document inside the app. */
  href?: string;
  cells: Record<string, string | number | null>;
}

export interface ReportSection {
  key: string;
  title: TranslatableField;
  columns: ReportColumnDef[];
  rows: ReportRow[];
  /** Totals grouped by currency when money columns exist. */
  totalsByCurrency?: Record<string, Record<string, number>>;
  /** Totals for currency-less numeric columns (e.g. quantity, count). */
  numericTotals?: Record<string, number>;
}

export interface ReportAttentionItem {
  key: string;
  severity: 'info' | 'warning' | 'danger';
  title: TranslatableField;
  detail: TranslatableField;
  href?: string;
}

export interface ReportChartSeriesPoint {
  label: string;
  values: Record<string, number>;
}

export interface ReportChart {
  key: string;
  title: TranslatableField;
  kind: 'bar' | 'line' | 'pie';
  currency?: string;
  points: ReportChartSeriesPoint[];
}

export interface ReportCatalogItem {
  code: string;
  department: ReportDepartment;
  stage: ReportStage;
  title: TranslatableField;
  question: TranslatableField;
  isConfidential: boolean;
  requiresSignature: boolean;
  supportedFilters: ReportFilterKey[];
  isFavorite: boolean;
  lastOpenedAt: string | null;
}

export interface ReportRunParams {
  from?: string;
  to?: string;
  currencyMode?: ReportCurrencyMode;
  warehouseId?: string;
  counterpartyId?: string;
  managerId?: string;
  locale?: 'uz' | 'ru';
  search?: string;
  limit?: number;
}

export interface ReportMeta {
  code: string;
  department: ReportDepartment;
  title: TranslatableField;
  question: TranslatableField;
  companyName: TranslatableField;
  periodFrom: string;
  periodTo: string;
  previousPeriodFrom: string | null;
  previousPeriodTo: string | null;
  currencyMode: ReportCurrencyMode;
  locale: 'uz' | 'ru';
  asOf: string;
  timezone: 'Asia/Tashkent';
  preparedBy?: string | null;
  isConfidential: boolean;
  requiresSignature: boolean;
  showPoweredByFooter: boolean;
  confidentialWatermark: boolean;
}

export interface ReportResult {
  meta: ReportMeta;
  summaryText: string;
  kpis: ReportKpiCard[];
  columns: ReportColumnDef[];
  rows: ReportRow[];
  totalsByCurrency: Record<string, Record<string, number>>;
  numericTotals: Record<string, number>;
  /** Extra tables for Executive Monthly/Weekly reports (Sales, Purchases, etc.). */
  sections?: ReportSection[];
  attentionItems?: ReportAttentionItem[];
  charts?: ReportChart[];
  rowCount: number;
  isEmpty: boolean;
  /** Canonical SHA-256 of totals used for archive drift detection. */
  payloadHash: string;
}

export interface ReportArchiveSummary {
  id: string;
  reportCode: string;
  version: number;
  parentId: string | null;
  title: TranslatableField;
  locale: 'uz' | 'ru';
  periodFrom: string;
  periodTo: string;
  currencyMode: ReportCurrencyMode;
  preparedById: string;
  preparedByName: string | null;
  submittedTo: string | null;
  submittedAt: string;
  hiddenAt: string | null;
  isStale: boolean;
  files: ReportArchiveFileMeta[];
}

export interface ReportArchiveFileMeta {
  format: ReportExportFormat;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
}

export interface ReportArchiveDetail extends ReportArchiveSummary {
  summaryText: string;
  preparerNote: string | null;
  payload: ReportResult;
}

export interface ReportShareLinkInfo {
  id: string;
  archiveId: string;
  token: string;
  urlPath: string;
  expiresAt: string;
  hasPassword: boolean;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

export interface ReportExportJobInfo {
  id: string;
  reportCode: string;
  format: ReportExportFormat;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
  fileName: string | null;
  sizeBytes: number | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface ReportsExecutiveContact {
  name: string;
  email?: string;
  telegramChatId?: string;
}

export interface ReportsSettings {
  showPoweredByFooter?: boolean;
  confidentialWatermark?: boolean;
  defaultLocale?: 'uz' | 'ru';
  executiveContacts?: ReportsExecutiveContact[];
}
