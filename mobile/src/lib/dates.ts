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
