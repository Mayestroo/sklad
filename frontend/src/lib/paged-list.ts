/**
 * Server-side paging of document lists. With `limit` the API answers one page
 * plus the total (`ListPage`, backend `findListPage`); without it, the whole
 * list as a plain array, which pickers still use.
 */

/** Rows per page of a document list (the API accepts at most 200). */
export const DOCUMENT_PAGE_SIZE = 50;

export interface ListPage<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export type PagedOrArray<T> = ListPage<T> | T[];

/**
 * Unwraps a server-paged list (`{ data, total }`) or a plain array (e.g. an
 * unpaginated/legacy API response) into `{ rows, total }`.
 */
export function listPageOf<T>(
  res: PagedOrArray<T> | null | undefined,
  page = 1,
  limit = DOCUMENT_PAGE_SIZE,
): { rows: T[]; total: number } {
  if (!res) return { rows: [], total: 0 };
  if (Array.isArray(res)) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.max(1, limit);
    const start = (safePage - 1) * safeLimit;
    return {
      rows: res.slice(start, start + safeLimit),
      total: res.length,
    };
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    rows,
    total: typeof res.total === 'number' ? res.total : rows.length,
  };
}

/** The endpoint with `page` and `limit` added to its query string. */
export function withPage(endpoint: string, page: number, limit: number): string {
  const [path, query = ''] = endpoint.split('?');
  const params = new URLSearchParams(query);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return `${path}?${params.toString()}`;
}

export interface PageInfo {
  /** 1-based number of the first row shown; 0 when the list is empty. */
  from: number;
  /** Number of the last row shown. */
  to: number;
  pageCount: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export function pageInfo(total: number, page: number, limit: number, shown: number): PageInfo {
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const from = shown === 0 ? 0 : (page - 1) * limit + 1;
  return {
    from,
    to: shown === 0 ? 0 : from + shown - 1,
    pageCount,
    hasPrev: page > 1,
    hasNext: page < pageCount,
  };
}

/**
 * The page to show for these filters. A page number is remembered together
 * with the filters it was chosen for, so new filters start at page 1 without
 * an effect resetting state.
 */
export function pageFor(state: { filters: string; page: number }, filters: string): number {
  return state.filters === filters ? state.page : 1;
}
