import type { ReportKpiCard } from '../../../../shared/types/reports';
import { compareCurrencies } from '../../common/finance/currency-aggregates';

export type ReportLocale = 'uz' | 'ru';

/**
 * Formats numbers in plain human-readable form for executive summaries
 * (spaces as thousands separators, explicit currency code, no rounding surprises).
 */
export function formatPlainAmount(
  value: number,
  currency: string,
  locale: ReportLocale,
): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const billions = Math.round((abs / 1_000_000_000) * 10) / 10;
    const num = String(billions).replace('.', locale === 'ru' ? ',' : '.');
    return `${sign}${num} ${locale === 'ru' ? 'млрд' : 'mlrd'} ${currency}`;
  }
  if (abs >= 1_000_000) {
    const millions = Math.round((abs / 1_000_000) * 10) / 10;
    const num = String(millions).replace('.', locale === 'ru' ? ',' : '.');
    return `${sign}${num} ${locale === 'ru' ? 'млн' : 'mln'} ${currency}`;
  }
  const rounded = Math.round(abs * 100) / 100;
  const formatted = rounded
    .toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    })
    .replace(/,/g, ' ');
  return `${sign}${formatted} ${currency}`;
}

export function formatIsoDateDot(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function computeChangePercent(
  current: number,
  previous: number | null | undefined,
): number | null {
  if (previous === null || previous === undefined || previous === 0) {
    return null;
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

/**
 * Formats a currency-segregated list of amounts, e.g. "120 mln UZS va 4 500 USD".
 * Never sums different currencies together.
 */
export function joinCurrencyAmounts(
  values: Array<{ currency?: string; value: number }>,
  locale: ReportLocale,
): string {
  const sorted = [...values]
    .filter((v) => v.currency)
    .sort((a, b) => compareCurrencies(a.currency!, b.currency!));
  if (sorted.length === 0) return '';
  const parts = sorted.map((v) =>
    formatPlainAmount(v.value, v.currency!, locale),
  );
  if (parts.length === 1) return parts[0];
  const sep = locale === 'ru' ? ' и ' : ' va ';
  return `${parts.slice(0, -1).join(', ')}${sep}${parts[parts.length - 1]}`;
}

/**
 * Formats previous-period deltas only when previous-period data exists.
 * Omits comparison silently (as specified in TZ §6.2) when no prior data exists.
 */
function buildDeltaSentence(
  values: Array<{
    currency?: string;
    value: number;
    previousValue?: number | null;
    changePercent?: number | null;
  }>,
  locale: ReportLocale,
): string | null {
  const deltas = [...values]
    .filter(
      (v) =>
        v.currency &&
        v.previousValue !== null &&
        v.previousValue !== undefined &&
        v.previousValue !== 0 &&
        v.changePercent !== null &&
        v.changePercent !== undefined,
    )
    .sort((a, b) => compareCurrencies(a.currency!, b.currency!));

  if (deltas.length === 0) return null;

  const parts = deltas.map((d) => {
    const pct = Math.abs(Math.round(d.changePercent!));
    if (pct === 0) {
      return locale === 'ru'
        ? `по ${d.currency} без изменений`
        : `${d.currency} bo‘yicha o‘zgarishsiz`;
    }
    const dir =
      d.changePercent! > 0
        ? locale === 'ru'
          ? 'больше'
          : 'ko‘p'
        : locale === 'ru'
          ? 'меньше'
          : 'kam';
    return locale === 'ru'
      ? `по ${d.currency} на ${pct}% ${dir}`
      : `${d.currency} bo‘yicha ${pct}% ${dir}`;
  });

  return locale === 'ru'
    ? `По сравнению с прошлым периодом: ${parts.join(', ')}.`
    : `Oldingi davrga nisbatan ${parts.join(', ')}.`;
}

/**
 * Deterministic, plain-language executive summary (TZ §6.2).
 * Rules: facts and comparisons only, no advice/opinions, no jargon,
 * currencies strictly segregated.
 */
export function buildExecutiveSummary(params: {
  locale: ReportLocale;
  periodLabel: string;
  kpis: ReportKpiCard[];
  overdueReceivables?: Array<{ currency: string; value: number }>;
}): string {
  const { locale, periodLabel, kpis, overdueReceivables } = params;
  const sentences: string[] = [];
  const find = (key: string) => kpis.find((k) => k.key === key);

  const sales = find('sales');
  if (sales && sales.values.length > 0) {
    const joined = joinCurrencyAmounts(sales.values, locale);
    if (joined) {
      sentences.push(
        locale === 'ru'
          ? `За ${periodLabel} продажи составили ${joined}.`
          : `${periodLabel} davrida sotuv ${joined} bo‘ldi.`,
      );
      const delta = buildDeltaSentence(sales.values, locale);
      if (delta) sentences.push(delta);
    }
  }

  const profit = find('profit');
  if (profit && profit.values.length > 0) {
    const joined = joinCurrencyAmounts(profit.values, locale);
    if (joined) {
      sentences.push(
        locale === 'ru' ? `Прибыль: ${joined}.` : `Foyda: ${joined}.`,
      );
    }
  }

  const receivable = find('receivables');
  if (receivable && receivable.values.length > 0) {
    const joined = joinCurrencyAmounts(receivable.values, locale);
    if (joined) {
      const overdue = (overdueReceivables ?? []).filter((o) => o.value > 0);
      const overdueText =
        overdue.length > 0 ? joinCurrencyAmounts(overdue, locale) : '';
      if (overdueText) {
        sentences.push(
          locale === 'ru'
            ? `Долг клиентов: ${joined}, из них ${overdueText} просрочено.`
            : `Mijozlar qarzi ${joined}, shundan ${overdueText} muddati o‘tgan.`,
        );
      } else {
        sentences.push(
          locale === 'ru'
            ? `Долг клиентов: ${joined}.`
            : `Mijozlar qarzi ${joined}.`,
        );
      }
    }
  }

  const cash = find('cash');
  if (cash && cash.values.length > 0) {
    const joined = joinCurrencyAmounts(cash.values, locale);
    if (joined) {
      sentences.push(
        locale === 'ru'
          ? `На дату отчёта в кассе и банке ${joined}.`
          : `Hisobot kuniga kassa va bankda ${joined} bor.`,
      );
    }
  }

  if (sentences.length === 0) {
    return locale === 'ru'
      ? 'За выбранный период данных нет.'
      : 'Bu davrda ma’lumot yo‘q.';
  }

  return sentences.join(' ');
}

export function buildSingleLineSummary(params: {
  locale: ReportLocale;
  rowCount: number;
  totalsByCurrency: Record<string, Record<string, number>>;
  primaryMoneyKey?: string;
  emptyLabel?: { uz: string; ru: string };
}): string {
  const { locale, rowCount, totalsByCurrency, primaryMoneyKey } = params;
  if (rowCount === 0) {
    return locale === 'ru'
      ? (params.emptyLabel?.ru ?? 'За выбранный период данных нет.')
      : (params.emptyLabel?.uz ?? 'Bu davrda ma’lumot yo‘q.');
  }

  const base =
    locale === 'ru'
      ? `Всего записей: ${rowCount}.`
      : `Jami yozuvlar: ${rowCount} ta.`;

  if (!primaryMoneyKey) return base;

  const entries = Object.keys(totalsByCurrency)
    .sort(compareCurrencies)
    .map((currency) => ({
      currency,
      value: totalsByCurrency[currency]?.[primaryMoneyKey] ?? 0,
    }))
    .filter((entry) => entry.value !== 0);

  if (entries.length === 0) return base;
  const sumText = joinCurrencyAmounts(entries, locale);
  return locale === 'ru'
    ? `${base} Итого: ${sumText}.`
    : `${base} Jami summa: ${sumText}.`;
}
