/** Periods offered by the accounting screens (same presets as the web). */
export type ReportPeriod = 'month' | 'lastMonth' | 'quarter' | 'year';
export const REPORT_PERIODS: ReportPeriod[] = ['month', 'lastMonth', 'quarter', 'year'];

/** Periods the analytics API accepts (`?range=`). */
export type AnalyticsRange = 'month' | 'quarter' | 'year';
export const ANALYTICS_RANGES: AnalyticsRange[] = ['month', 'quarter', 'year'];

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Inclusive local-day range of a preset: from its first day to today (last month: the whole month). */
export function reportRange(period: ReportPeriod, now: Date = new Date()): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (period) {
    case 'month':
      return { from: ymd(new Date(y, m, 1)), to: ymd(now) };
    case 'lastMonth':
      return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case 'quarter':
      return { from: ymd(new Date(y, Math.floor(m / 3) * 3, 1)), to: ymd(now) };
    case 'year':
      return { from: ymd(new Date(y, 0, 1)), to: ymd(now) };
  }
}

export function isReportPeriod(value: unknown): value is ReportPeriod {
  return typeof value === 'string' && (REPORT_PERIODS as string[]).includes(value);
}

export type Trend = { direction: 'up' | 'down' | 'flat'; amount: number };

/** How a card moved against its comparison figure (start of period / previous period). */
export function trend(value: number, previous: number): Trend {
  const diff = Math.round((value - previous) * 100) / 100;
  if (diff === 0) return { direction: 'flat', amount: 0 };
  return { direction: diff > 0 ? 'up' : 'down', amount: Math.abs(diff) };
}

/**
 * Bar lengths 0..1 relative to the largest absolute value, so a chart never
 * divides by zero and a negative month still gets a visible bar.
 */
export function barShares(values: number[]): number[] {
  const max = Math.max(0, ...values.map((v) => Math.abs(v)));
  return values.map((v) => (max > 0 ? Math.abs(v) / max : 0));
}

/** Where a journal entry's source document opens in the app, if it has a screen here. */
export function sourceDocRoute(type: string | null | undefined, id: string | null | undefined): string | null {
  if (!type || !id) return null;
  const at = encodeURIComponent(id);
  switch (type) {
    case 'SalesInvoice':
      return `/sales/invoice/${at}`;
    case 'SalesOrder':
      return `/sales/order/${at}`;
    case 'SalesReturn':
    case 'SalesReturnCancel':
      return `/sales/return/${at}`;
    case 'PurchaseReceipt':
      return `/more/purchase/${at}`;
    case 'AdditionalExpense':
    case 'PurchaseExpense':
      return `/more/expense/${at}`;
    case 'ProductionDocument':
      return `/more/production-doc/${at}`;
    case 'ServiceAct':
      return `/more/service-act/${at}`;
    case 'StockTransfer':
      return `/more/transfer/${at}`;
    case 'InventoryDocument':
      return `/more/inventory-doc/${at}`;
    default:
      return null;
  }
}

/** The web link of a health issue (`/sales/:id`, `/purchases/:id`) → the same document here. */
export function issueRoute(href: string | null | undefined): string | null {
  const m = /^\/(sales|purchases)\/([^/?#]+)$/.exec(href ?? '');
  if (!m) return null;
  return m[1] === 'sales' ? `/sales/invoice/${m[2]}` : `/more/purchase/${m[2]}`;
}

/** `2026-03` → month index 2 and the year, for an axis label. */
export function monthOf(period: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const month = Number(m[2]) - 1;
  return month >= 0 && month < 12 ? { year: Number(m[1]), month } : null;
}

/** Size of a journal entry: the sum of its lines (UZS), rounded to tiyin. */
export function entryTotal(lines: { amount: number | string }[] | null | undefined): number {
  const sum = (lines ?? []).reduce((acc, line) => acc + Number(line.amount || 0), 0);
  return Math.round(sum * 100) / 100;
}
