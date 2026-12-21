export type ReportPeriodPreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'quarter'
  | 'year'
  | 'custom';

export const REPORT_PERIOD_PRESETS: readonly ReportPeriodPreset[] = [
  'today',
  'this_week',
  'this_month',
  'last_month',
  'quarter',
  'year',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Shifts an instant to Asia/Tashkent (UTC+5) calendar coordinates. */
function tashkentToday(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()),
  );
}

export function resolveReportPeriodPreset(
  preset: Exclude<ReportPeriodPreset, 'custom'>,
  now = new Date(),
): { from: string; to: string } {
  const today = tashkentToday(now);
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();

  switch (preset) {
    case 'today':
      return { from: isoDate(today), to: isoDate(today) };
    case 'this_week': {
      const dow = today.getUTCDay();
      const diff = dow === 0 ? 6 : dow - 1;
      const monday = new Date(today);
      monday.setUTCDate(monday.getUTCDate() - diff);
      return { from: isoDate(monday), to: isoDate(today) };
    }
    case 'this_month':
      return { from: isoDate(new Date(Date.UTC(y, m, 1))), to: isoDate(today) };
    case 'last_month': {
      const start = new Date(Date.UTC(y, m - 1, 1));
      const end = new Date(Date.UTC(y, m, 0));
      return { from: isoDate(start), to: isoDate(end) };
    }
    case 'quarter': {
      const qStartMonth = Math.floor(m / 3) * 3;
      return {
        from: isoDate(new Date(Date.UTC(y, qStartMonth, 1))),
        to: isoDate(today),
      };
    }
    case 'year':
      return { from: isoDate(new Date(Date.UTC(y, 0, 1))), to: isoDate(today) };
  }
}

export function formatDotDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatAsOfTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const shifted = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  const datePart = `${pad2(shifted.getUTCDate())}.${pad2(shifted.getUTCMonth() + 1)}.${shifted.getUTCFullYear()}`;
  const timePart = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
  return `${datePart}, ${timePart}`;
}
