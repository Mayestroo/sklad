export type ApiBase =
  | { ok: true; url: string }
  | { ok: false; reason: 'missing' | 'invalid' | 'insecure'; value?: string };

/**
 * Where the API lives. A development bundle may fall back to the backend on
 * this machine; a release build must be given an https URL ending in /api at
 * build time (EAS environment variable EXPO_PUBLIC_API_URL) — never a silent
 * localhost that only fails on the customer's phone (ADR 0022).
 */
export function resolveApiBase(
  value: string | undefined,
  { dev, platform }: { dev: boolean; platform: string },
): ApiBase {
  const raw = value?.trim();
  if (!raw) {
    if (!dev) return { ok: false, reason: 'missing' };
    return { ok: true, url: platform === 'android' ? 'http://10.0.2.2:3001/api' : 'http://localhost:3001/api' };
  }
  const url = raw.replace(/\/+$/, '');
  const m = /^(https?):\/\/[^/\s]+(\/\S*)?$/.exec(url);
  if (!m || !url.endsWith('/api')) return { ok: false, reason: 'invalid', value: raw };
  if (!dev && m[1] !== 'https') return { ok: false, reason: 'insecure', value: raw };
  return { ok: true, url };
}

/**
 * Joins the API base (which already ends in `/api`) with an endpoint written
 * either as `/sales/invoices` or `/api/sales/invoices`, and a query object.
 * Undefined / empty query values are dropped.
 */
export function buildApiUrl(
  base: string,
  endpoint: string,
  query?: Record<string, string | number | boolean | null | undefined>,
): string {
  const trimmedBase = base.replace(/\/+$/, '');
  let path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  if (path.startsWith('/api/')) path = path.slice(4);
  const params = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return `${trimmedBase}${path}${params.length ? `?${params.join('&')}` : ''}`;
}

/** Some list endpoints answer an array, others `{ data: [...] }`. */
export function listOf<T>(res: T[] | { data?: T[] | null } | null | undefined): T[] {
  if (Array.isArray(res)) return res;
  return res?.data ?? [];
}

/** Picks the uz/ru text of a translatable `{ uz, ru }` name. */
export function localized(
  name: { uz?: string; ru?: string } | string | null | undefined,
  locale: 'uz' | 'ru',
): string {
  if (!name) return '';
  if (typeof name === 'string') return name;
  return name[locale] || name.uz || name.ru || '';
}
