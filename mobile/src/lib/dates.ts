export type Period = 'today' | 'week' | 'month';

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Local calendar range for the dashboard period; the week starts on Monday. */
export function periodRange(period: Period, now: Date = new Date()): { from: string; to: string } {
  const to = ymd(now);
  if (period === 'today') return { from: to, to };
  if (period === 'week') {
    const start = new Date(now);
    const dow = (now.getDay() + 6) % 7; // Monday = 0
    start.setDate(now.getDate() - dow);
    return { from: ymd(start), to };
  }
  return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to };
}

/** `02.12.2026` — the date format used across the web app. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

export function todayYmd(): string {
  return ymd(new Date());
}

/** Local calendar day of an ISO timestamp, as YYYY-MM-DD; null for nothing or garbage. */
export function isoToYmd(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : ymd(d);
}

/** `2026-12-05` → `05.12.2026`. */
export function formatYmd(value: string | null): string {
  if (!value) return '—';
  const [y, m, d] = value.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Days of one month laid out in weeks that start on Monday; blanks before the
 * 1st and after the last day are null. `month` is 0-based.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(ymd(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
