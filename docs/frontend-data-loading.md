# Frontend data loading

One approach for loading server data in pages and components:
**TanStack Query** (`@tanstack/react-query` 5.104.5, pinned) through two
project hooks in `frontend/src/lib/query/useApiQuery.ts`.

Why: the old pattern — `const load = async () => { setLoading(true); … }`
called from `useEffect` — is what the 123 `react-hooks` lint problems flag
(`set-state-in-effect`, `exhaustive-deps`), and "fixing" the dependency
lists by hand creates refetch loops. The project's own `useApiData` was used
by a single page and needed a disable comment, so it was replaced rather than
extended.

## Reading

```tsx
const accountsQuery = useApiQuery<Account[]>('/accounting/accounts');
const accounts = accountsQuery.data ?? [];

if (accountsQuery.isError) {
  return <LoadError error={accountsQuery.error} onRetry={() => void accountsQuery.refetch()} />;
}
if (accountsQuery.isPending) return <Loading />;
```

- The hook adds the token, company (`X-Tenant-Id`) and locale; it waits
  while there is no token or company. Pass `null` as the endpoint (or
  `enabled: false`) to wait for something else.
- **Filters go into the endpoint string** (`/sales/orders?status=NEW&take=50`),
  built with `useMemo` from the filter state. The string is the query key: a
  new filter is a new request, the same filters reuse the cache. There is no
  `useEffect` and no dependency list to get wrong, so no refetch loops.
- The query key is `['api', tenantId, endpoint, locale]`: switching company
  never shows another tenant's cached data. The cache is cleared on logout.
- Defaults (`lib/query/query-client.ts`): fresh for 15 s, no refetch on window
  focus, one retry except for 4xx. Override `staleTime` per query for
  reference data (e.g. 5 minutes for counterparties).
- Errors are shown with `components/ui/LoadError.tsx` (message + retry).
- **Typed filters** (search boxes): debounce the endpoint input with
  `useDebouncedValue(filterString, 300)` from `lib/useDebouncedValue.ts`.
  Debounce a string, not an object built during render.
- **Keep the old numbers while a new period loads**: `{ keepPrevious: true }`
  (TanStack `keepPreviousData`); `isPlaceholderData` is true meanwhile.
- **Super-admin endpoints** (`/super-admin/...`) are not about one company:
  `{ scope: 'platform' }` loads them with only a token and never sends the
  selected company as `X-Tenant-Id`.

## Server-paged lists

Document lists grow without bound, so their screens load one page at a time
(sales invoices, purchase receipts, inventory documents, each column of the
transfers board). Helpers live in `lib/paged-list.ts`, the controls in
`components/ui/list/Pager.tsx`.

```tsx
const [pageState, setPageState] = useState({ filters: endpoint, page: 1 });
const page = pageFor(pageState, endpoint); // new filters → page 1, no effect
const query = useApiQuery<ListPage<Row>>(withPage(endpoint, page, DOCUMENT_PAGE_SIZE), { keepPrevious: true });
const rows = query.data?.data ?? [];
// <Pager total={query.data?.total ?? 0} page={page} limit={DOCUMENT_PAGE_SIZE}
//        shown={rows.length} onPage={(next) => setPageState({ filters: endpoint, page: next })} />
```

- With `limit` the API answers `{ data, total, page, limit }`; without it, the
  whole list as an array (pickers). `limit` is at most 200.
- Every filter must go to the server: filtering or counting the rows of one
  page in the browser shows wrong numbers. Counts over the whole list come
  from the API (`total`, or e.g. `/inventory/documents/counts`); a count alone
  is `withPage(endpoint, 1, 1)` and its `total`.
- Column sorting in `DataTable` and the totals row cover the rows on the page.

## After a write

```ts
const invalidateApi = useInvalidateApi();
await apiFetch(`/sales/orders/${id}/status`, { method: 'PATCH', … });
void invalidateApi('/sales/orders'); // list, stats and details reload
```

Writes still call `apiFetch` directly (or `useMutation` if a page needs its
pending state). `invalidateApi(prefix)` marks every cached endpoint that
starts with the prefix stale; the ones on screen reload.

## Forms and modals

Do not copy props into state with an effect to "reset" a form. Give the form
component a `key` that changes when it should start over
(`<OrderForm key={order?.id ?? 'new'} … />`) and initialise state from props
in `useState(() => …)`.

## Tests

Component tests are `*.test.tsx` next to the page, run by Vitest + jsdom +
Testing Library (`npm run test:components`, also part of `npm test`). Render
with `renderPage()` from `src/test/render-page.tsx` (fresh query client, no
retries) and mock `@/lib/api`, `@/context/AuthContext` and `next-intl`. Each
migrated page has a test for the initial load (called once — no loop), the
error state and the retry. Keep `beforeEach(() => { mock.mockReset(); })` in
braces: a function returned from `beforeEach` is run as a cleanup hook.

## Migration status

See `docs/progress.md` (Phase 5): migrated pages, and pages left on the old
pattern with the reason.
