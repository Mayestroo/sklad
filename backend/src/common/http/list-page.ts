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
