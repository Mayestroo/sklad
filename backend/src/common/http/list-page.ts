/**
 * Paging helpers for ListPageDto (kept apart from the decorated DTO so
 * services can use them without loading class-validator metadata).
 */
type Page = { page?: number; limit?: number };

/** Prisma `skip` / `take` for a ListPageDto; empty when no limit is asked. */
export function pageArgs(q: Page | undefined): {
  skip?: number;
  take?: number;
} {
  if (!q?.limit) return {};
  return { take: q.limit, skip: ((q.page ?? 1) - 1) * q.limit };
}

/** The same window applied to an array already filtered in memory. */
export function pageSlice<T>(rows: T[], q: Page | undefined): T[] {
  const { skip, take } = pageArgs(q);
  return take === undefined ? rows : rows.slice(skip, skip! + take);
}

/** One page of a list and the size of the whole filtered list. */
export interface ListPage<T> {
  data: T[];
  /** Rows matching the filters, across all pages. */
  total: number;
  page: number;
  limit: number;
}

/**
 * Runs a list query the ListPageDto way. Without `limit` the whole list comes
 * back as a plain array (the old contract, still used by pickers). With
 * `limit` it returns one page and the total, counted with the same filters,
 * so a list screen can show "page 2 of 7" without loading every row.
 */
export async function findListPage<T>(
  q: Page | undefined,
  find: (paging: { skip?: number; take?: number }) => Promise<T[]>,
  count: () => Promise<number>,
): Promise<T[] | ListPage<T>> {
  const paging = pageArgs(q);
  if (paging.take === undefined) return find({});
  const [data, total] = await Promise.all([find(paging), count()]);
  return { data, total, page: q?.page ?? 1, limit: paging.take };
}
