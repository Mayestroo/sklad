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
