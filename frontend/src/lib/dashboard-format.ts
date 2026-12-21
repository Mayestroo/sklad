import { GROUP_SEPARATOR, formatNumber } from '../../../shared/format/money.ts';
import type {
  DashboardDynamicsCurrencySeries,
  DashboardDynamicsPoint,
} from '../../../shared/types/dashboard.ts';

/**
 * Dashboard number formatting strictly following TZ v1.2 section 8.2:
 * - thousands separated by a non-breaking space;
 * - UZS: no decimals (`26 513 180 UZS`);
 * - USD and other currencies: decimals ONLY when non-zero (`4 000 USD`, `20 633,20 USD`).
 */
export function formatDashboardMoney(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  const safe = Number.isFinite(amount) ? amount : 0;
  if (code === 'UZS') {
    const rounded = Math.round(safe);
    return `${formatNumber(rounded, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}${GROUP_SEPARATOR}${code}`;
  }
  const hasFraction = Math.round(Math.abs(safe) * 100) % 100 !== 0;
  const digits = hasFraction ? 2 : 0;
  return `${formatNumber(safe, { minimumFractionDigits: digits, maximumFractionDigits: digits })}${GROUP_SEPARATOR}${code}`;
}

/**
 * Compact display for big numbers on KPI cards (`26,5 mln UZS`, `1,2 mlrd UZS`).
 * Values under 1M keep their exact format so `4 000 USD` stays `4 000 USD`.
 */
export function formatCompactDashboardMoney(
  amount: number,
  currency: string,
  locale: 'uz' | 'ru',
): string {
  const code = currency.trim().toUpperCase();
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  const mln = locale === 'ru' ? 'млн' : 'mln';
  const mlrd = locale === 'ru' ? 'млрд' : 'mlrd';

  if (abs >= 1_000_000_000) {
    const v = formatNumber(abs / 1_000_000_000, { minimumFractionDigits: 0, maximumFractionDigits: 1 });
    return `${sign}${v}${GROUP_SEPARATOR}${mlrd}${GROUP_SEPARATOR}${code}`;
  }
  if (abs >= 1_000_000) {
    const v = formatNumber(abs / 1_000_000, { minimumFractionDigits: 0, maximumFractionDigits: 1 });
    return `${sign}${v}${GROUP_SEPARATOR}${mln}${GROUP_SEPARATOR}${code}`;
  }
  return formatDashboardMoney(safe, code);
}

/** Direction & relative change text vs previous period. */
export function computeDelta(
  current: number,
  previous: number,
): { direction: 'up' | 'down' | 'flat'; percent: number | null; diff: number } {
  const diff = current - previous;
  if (Math.abs(diff) < 0.01) {
    return { direction: 'flat', percent: 0, diff: 0 };
  }
  const direction = diff > 0 ? 'up' : 'down';
  if (Math.abs(previous) < 0.01) {
    return { direction, percent: null, diff };
  }
  const percent = Math.round((diff / Math.abs(previous)) * 100);
  return { direction, percent, diff };
}

/** Formats an ISO timestamp as local `HH:MM` (TZ 3.6 & 4.1). */
export function formatUpdatedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const MONTHS_UZ = [
  'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun',
  'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr',
];
const MONTHS_RU = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/** Short current date for header subtitle (`21 dekabr` / `21 декабря`, TZ 4.1). */
export function formatHeaderDate(date: Date, locale: 'uz' | 'ru'): string {
  const day = date.getDate();
  const month = (locale === 'ru' ? MONTHS_RU : MONTHS_UZ)[date.getMonth()] ?? '';
  return `${day} ${month}`.trim();
}

/** Default currency for dynamics chart: whichever has more total activity (TZ 4.5). */
export function defaultDynamicsCurrency(
  series: readonly DashboardDynamicsCurrencySeries[],
): string | null {
  if (series.length === 0) return null;
  let best = series[0];
  let bestTotal = Math.abs(best.totalSales) + Math.abs(best.totalPurchases);
  for (let i = 1; i < series.length; i += 1) {
    const candidate = series[i];
    const total = Math.abs(candidate.totalSales) + Math.abs(candidate.totalPurchases);
    if (total > bestTotal) {
      best = candidate;
      bestTotal = total;
    }
  }
  return best.currency;
}

/**
 * Fills every calendar day in `[from, to]` (capped at 120 points to keep charts
 * readable) so the daily line chart has continuous axes.
 */
export function fillDynamicsSeries(
  points: readonly DashboardDynamicsPoint[],
  from: string,
  to: string,
): DashboardDynamicsPoint[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return [...points];
  }
  const byDate = new Map(points.map((p) => [p.date, p]));
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (days <= 0 || days > 120) return [...points];

  const out: DashboardDynamicsPoint[] = [];
  for (let i = 0; i < days; i += 1) {
    const iso = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    const existing = byDate.get(iso);
    out.push(existing ?? { date: iso, sales: 0, purchases: 0 });
  }
  return out;
}

const CURRENCY_RANK: Readonly<Record<string, number>> = { UZS: 0, USD: 1 };
export function sortCurrencies<T extends { currency: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const ra = CURRENCY_RANK[a.currency] ?? 99;
    const rb = CURRENCY_RANK[b.currency] ?? 99;
    return ra - rb || a.currency.localeCompare(b.currency);
  });
}
