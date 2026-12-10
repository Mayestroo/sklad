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
