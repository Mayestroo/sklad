'use client';

import { useMemo, useState } from 'react';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch, listOf, type ListResponse } from '@/lib/api';
import { formatCurrency, formatPercent, formatDate, formatDateTime, errorMessage, type LocalizedName, LEDGER_CURRENCY } from '@/lib/utils';
import { MultiCurrencyValue } from '@/components/ui/MultiCurrencyValue';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReportsShortcut } from '@/components/reports/ReportsShortcut';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { toast } from '@/context/ToastContext';
import { totalsByCurrency } from '@/lib/currency-totals';
import { usePersistentState } from '@/lib/usePersistentState';
import { CurrencyTotals } from '@/components/ui/list/ListKit';
import { ColumnChooser, FilterBar, periodRange, useFilterState, type FilterDef } from '@/components/ui/filters';
import { StatCard, StatCardGrid } from '@/components/ui/stats/StatCard';
import { DataTable, type Column, type SortState } from '@/components/ui/list/DataTable';
import { Pager } from '@/components/ui/list/Pager';
import { DOCUMENT_PAGE_SIZE, listPageOf, pageFor, withPage, type PagedOrArray } from '@/lib/paged-list';
import { Facts, PaidProgress, PreviewHead, SectionTitle } from '@/components/ui/list/Preview';
import { CreditCard, Plus, RotateCcw, ShoppingCart, ExternalLink, FileText, Trash2, PackageCheck } from 'lucide-react';
import { SalesInvoice, SalesSummaryStats } from '@shared/types';
import { PaySalesInvoiceModal } from '@/components/sales/PaySalesInvoiceModal';
import { CreateSalesReturnModal } from '@/components/sales/CreateSalesReturnModal';

interface CounterpartyItem {
  id: string;
  name: string;
}

interface WarehouseItem {
  id: string;
  name: LocalizedName;
}

type InvoiceRow = SalesInvoice & {
  docNumber?: string;
  items?: Array<{ id: string; quantity: number | string; unitPrice: number | string; totalPrice: number | string; product?: { name?: LocalizedName; unitOfMeasure?: string } }>;
  createdBy?: { firstName?: string; lastName?: string } | null;
  postedAt?: string | null;
};

const FILTER_DEFAULTS = {
  status: '',
  paymentStatus: '',
  dispatchStatus: '',
  counterpartyId: '',
  warehouseId: '',
  period: '',
};

/** GET /sales/invoices with the non-empty filters. */
function invoicesEndpointFor(filters: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.append(key, value);
  }
  return `/sales/invoices?${query.toString()}`;
}

const numberOf = (inv: InvoiceRow) => inv.invoiceNumber || inv.docNumber || '—';
const dueOf = (inv: InvoiceRow) => Math.max(0, Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));

export default function SalesPage() {
  const tx = useTranslations('screens.salesPage');
  const { token, company, hasPermission } = useAuth();
  const canDispatch = hasPermission('inventory:edit');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const router = useRouter();
  const tl = useTranslations('rd.list');
  const td = useTranslations('rd.doc');
  const ts = useTranslations('rd.sales');

  // Filters live in the URL and are remembered per user; a link may open the list pre-filtered (?status=DRAFT).
  const lf = useFilterState('sales.list', FILTER_DEFAULTS);
  const filters = lf.values;
  const debouncedSearch = lf.debouncedSearch;
  const [hiddenCols, setHiddenCols] = usePersistentState<string[]>('sales.list.hidden', ['warehouse']);
  const [sort, setSort] = usePersistentState<SortState | null>('sales.list.sort', null);
  const range = periodRange(filters.period);

  const invoicesEndpoint = useMemo(
    () =>
      invoicesEndpointFor({
        search: debouncedSearch,
        status: filters.status,
        paymentStatus: filters.paymentStatus,
        dispatchStatus: filters.dispatchStatus,
        counterpartyId: filters.counterpartyId,
        warehouseId: filters.warehouseId,
        dateFrom: range.from,
        dateTo: range.to,
      }),
    [debouncedSearch, filters.status, filters.paymentStatus, filters.dispatchStatus, filters.counterpartyId, filters.warehouseId, range.from, range.to],
  );
  // Paged on the server: a page number belongs to the filters it was chosen for.
  const [pageState, setPageState] = useState({ filters: invoicesEndpoint, page: 1 });
  const page = pageFor(pageState, invoicesEndpoint);
  const invoicesQuery = useApiQuery<PagedOrArray<InvoiceRow>>(withPage(invoicesEndpoint, page, DOCUMENT_PAGE_SIZE), { keepPrevious: true });
  const { rows: invoices, total: invoiceTotal } = useMemo(
    () => listPageOf(invoicesQuery.data, page, DOCUMENT_PAGE_SIZE),
    [invoicesQuery.data, page],
  );
  // Summary tiles and dropdown lists are optional: a failure leaves them empty.
  const statsQuery = useApiQuery<SalesSummaryStats>('/sales/summary');
  const stats = statsQuery.data ?? null;
  // Only the count is needed: one row and the total.
  const draftsQuery = useApiQuery<PagedOrArray<InvoiceRow>>(withPage('/sales/invoices?status=DRAFT', 1, 1));
  const draftCount = listPageOf(draftsQuery.data, 1, 1).total;
  const counterpartiesQuery = useApiQuery<ListResponse<CounterpartyItem>>('/sales/counterparties');
  const warehousesQuery = useApiQuery<ListResponse<WarehouseItem>>('/tenants/warehouses');
  const counterparties = useMemo(() => (counterpartiesQuery.data ? listOf(counterpartiesQuery.data) : []), [counterpartiesQuery.data]);
  const warehouses = useMemo(() => (warehousesQuery.data ? listOf(warehousesQuery.data) : []), [warehousesQuery.data]);

  // Preview drawer and action modals
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = invoices.find((i) => i.id === previewId) ?? null;
  const [payInvoice, setPayInvoice] = useState<InvoiceRow | null>(null);
  const [returnInvoice, setReturnInvoice] = useState<InvoiceRow | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState<InvoiceRow | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  const nameOf = (name: LocalizedName | null | undefined) => {
    if (!name) return '—';
    if (typeof name === 'string') return name;
    return name[locale] || name.ru || name.uz || Object.values(name)[0] || '—';
  };

  const refresh = () => {
    void statsQuery.refetch();
    void invoicesQuery.refetch();
    void draftsQuery.refetch();
  };

  const handleDeleteInvoice = async () => {
    if (!deletingInvoice || !token || !company) return;
    setDeleteLoading(true);
    try {
      if (deletingInvoice.status === 'POSTED') {
        // Step 1: Unpost (reverses stock levels, batches, ledger entries, customer debt)
        await apiFetch(`/sales/invoices/${deletingInvoice.id}/unpost`, { method: 'POST', token, tenantId: company.id, locale });
      }
      // Step 2: Delete invoice
      await apiFetch(`/sales/invoices/${deletingInvoice.id}`, { method: 'DELETE', token, tenantId: company.id, locale });
      setDeletingInvoice(null);
      if (previewId === deletingInvoice.id) setPreviewId(null);
      toast.success(tx('nukladnoyMuvaffaqiyatliOchirildi'));
      refresh();
    } catch (err) {
      toast.error(errorMessage(err) || (tx('nukladnoyniOchirishdaXatolik')));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleUpdateDispatch = async (inv: InvoiceRow, nextStatus: 'SHIPPED' | 'NOT_SHIPPED') => {
    if (!token || !company || dispatchingId) return;
    setDispatchingId(inv.id);
    try {
      await apiFetch(`/sales/invoices/${inv.id}/dispatch`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(nextStatus === 'SHIPPED' ? ts('dispatchMarkedShipped') : ts('dispatchMarkedNotShipped'));
      refresh();
    } catch (err) {
      toast.error(errorMessage(err) || ts('dispatchUpdateError'));
    } finally {
      setDispatchingId(null);
    }
  };

  const statusBadge = (st: string) =>
    st === 'DRAFT' ? <Badge variant="warning">{td('draft')}</Badge> : st === 'POSTED' ? <Badge variant="success">{td('posted')}</Badge> : st === 'CANCELLED' ? <Badge variant="error">{td('cancelled')}</Badge> : <Badge>{st}</Badge>;
  const paymentBadge = (pst: string | undefined) =>
    pst === 'PAID' ? <Badge variant="success">{td('paid')}</Badge> : pst === 'PARTIALLY_PAID' ? <Badge variant="warning">{td('partial')}</Badge> : <Badge variant="error">{td('unpaid')}</Badge>;
  const dispatchBadge = (inv: InvoiceRow) =>
    inv.status !== 'POSTED' ? (
      <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>
    ) : inv.dispatchStatus === 'SHIPPED' ? (
      <Badge variant="success">{ts('dispatched')}</Badge>
    ) : (
      <Badge variant="warning">{ts('notDispatched')}</Badge>
    );

  /** The one next step of a row: finish the draft, or take the money. */
  const nextAction = (inv: InvoiceRow) => {
    if (inv.status === 'DRAFT')
      return (
        <Link href={`/sales/${inv.id}`} className="rd-next-btn">
          {td('continue')}
        </Link>
      );
    if (inv.status === 'POSTED' && inv.paymentStatus !== 'PAID')
      return (
        <button type="button" className="rd-next-btn" onClick={() => setPayInvoice(inv)}>
          <CreditCard size={14} aria-hidden /> {td('takePayment')}
        </button>
      );
    return null;
  };

  const rowMenu = (inv: InvoiceRow) => (
    <ActionsMenu
      label={tl('rowActions')}
      actions={[
        { label: tl('open'), onSelect: () => router.push(`/sales/${inv.id}`) },
        { label: tl('edit'), onSelect: () => router.push(`/sales/${inv.id}?edit=true`) },
        {
          label: ts('markDispatched'),
          onSelect: () => void handleUpdateDispatch(inv, 'SHIPPED'),
          hidden: !canDispatch || inv.status !== 'POSTED' || inv.dispatchStatus === 'SHIPPED',
        },
        {
          label: ts('markNotDispatched'),
          onSelect: () => void handleUpdateDispatch(inv, 'NOT_SHIPPED'),
          hidden: !canDispatch || inv.status !== 'POSTED' || inv.dispatchStatus !== 'SHIPPED',
        },
        { label: td('return'), onSelect: () => setReturnInvoice(inv), hidden: inv.status !== 'POSTED' },
        { label: tl('delete'), onSelect: () => setDeletingInvoice(inv), danger: true },
      ]}
    />
  );

  const totals = (amount: (r: InvoiceRow) => number) => <CurrencyTotals totals={totalsByCurrency(invoices, (r) => r.currency, amount)} locale={locale} />;

  const columns: Column<InvoiceRow>[] = [
    {
      key: 'number',
      label: tIn('sana'),
      primary: true,
      locked: true,
      sortValue: (r) => r.invoiceDate || r.createdAt || '',
      render: (r) => (
        <div>
          <div className="rd-doc-no">{numberOf(r)}</div>
          <div className="rd-sub">{formatDate(r.invoiceDate || r.createdAt)}</div>
        </div>
      ),
      footer: <span>{tl('total')} · {tl('results', { count: invoices.length })}</span>,
    },
    { key: 'customer', label: ts('customer'), sortValue: (r) => r.counterparty?.name ?? '', render: (r) => <span style={{ fontWeight: 'var(--font-medium)' }}>{r.counterparty?.name || '—'}</span> },
    { key: 'warehouse', label: tl('warehouse'), sortValue: (r) => nameOf(r.warehouse?.name), render: (r) => <span style={{ color: 'var(--color-text-secondary)' }}>{nameOf(r.warehouse?.name)}</span> },
    { key: 'amount', label: tl('amount'), numeric: true, sortValue: (r) => Number(r.totalAmount || 0), render: (r) => <strong>{formatCurrency(Number(r.totalAmount || 0), locale, r.currency)}</strong>, footer: totals((r) => Number(r.totalAmount || 0)) },
    { key: 'paid', label: tl('paid'), numeric: true, sortValue: (r) => Number(r.paidAmount || 0), render: (r) => formatCurrency(Number(r.paidAmount || 0), locale, r.currency), footer: totals((r) => Number(r.paidAmount || 0)) },
    {
      key: 'due',
      label: tl('due'),
      numeric: true,
      sortValue: (r) => (r.status === 'POSTED' ? dueOf(r) : 0),
      render: (r) => (r.status === 'POSTED' && dueOf(r) > 0 ? <span className="rd-due">{formatCurrency(dueOf(r), locale, r.currency)}</span> : <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>),
      footer: totals((r) => (r.status === 'POSTED' ? dueOf(r) : 0)),
    },
    {
      key: 'status',
      label: tl('status'),
      sortValue: (r) => `${r.status}-${r.paymentStatus}`,
      render: (r) => (
        // Posted is the normal state: show what matters about it — paid or not.
        <div className="rd-status-stack">{r.status === 'POSTED' ? paymentBadge(r.paymentStatus) : statusBadge(r.status)}</div>
      ),
    },
    {
      key: 'dispatch',
      label: ts('dispatchCol'),
      sortValue: (r) => (r.status === 'POSTED' ? (r.dispatchStatus === 'SHIPPED' ? 1 : 0) : -1),
      render: (r) => dispatchBadge(r),
    },
    {
      key: 'actions',
      label: tIn('amallar'),
      locked: true,
      render: (r) => (
        <div className="rd-row-actions">
          {nextAction(r)}
          {rowMenu(r)}
        </div>
      ),
    },
  ];

  const filterDefs: FilterDef[] = [
    { key: 'status', kind: 'segmented', label: tl('status'), options: [{ value: 'DRAFT', label: td('draft') }, { value: 'POSTED', label: td('posted') }, { value: 'CANCELLED', label: td('cancelled') }] },
    { key: 'paymentStatus', kind: 'select', label: tl('payment'), options: [{ value: 'UNPAID', label: td('unpaid') }, { value: 'PARTIALLY_PAID', label: td('partial') }, { value: 'PAID', label: td('paid') }] },
    { key: 'dispatchStatus', kind: 'select', label: ts('dispatchCol'), options: [{ value: 'NOT_SHIPPED', label: ts('notDispatched') }, { value: 'SHIPPED', label: ts('dispatched') }] },
    { key: 'counterpartyId', kind: 'select', label: ts('customer'), searchable: true, options: counterparties.map((c) => ({ value: c.id, label: c.name })) },
    { key: 'warehouseId', kind: 'select', label: tl('warehouse'), options: warehouses.map((w) => ({ value: w.id, label: nameOf(w.name) })) },
    { key: 'period', kind: 'period', label: tl('period') },
  ];
  const anyFilter = Boolean(debouncedSearch || lf.activeCount > 0);
  const clearAll = lf.reset;
  return (
    <div className="rd-page">
      <PageHeader
        title={tx('sotuvlar')}
        subtitle={ts('subtitle')}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <ReportsShortcut department="sales" />
            <Link href="/sales/new" style={buttonStyle('primary')}>
              <Plus size={18} aria-hidden /> {ts('newSale')}
            </Link>
          </div>
        }
      />

      <StatCardGrid label={tl('summary')} count={4}>
        <StatCard
          label={ts('sigDebt')}
          loading={statsQuery.isPending}
          value={stats?.totalCustomerDebtByCurrency?.some((i) => i.amount !== 0) ? <MultiCurrencyValue inherit items={stats.totalCustomerDebtByCurrency} locale={locale} /> : formatCurrency(0, locale, LEDGER_CURRENCY)}
          secondary={ts('sigDebtHint', { count: stats?.customersWithDebtCount ?? 0 })}
        />
        <StatCard label={ts('sigDrafts')} loading={draftsQuery.isPending} value={draftCount} secondary={ts('sigDraftsHint')} />
        <StatCard label={ts('sigMonth')} loading={statsQuery.isPending} value={<MultiCurrencyValue inherit items={stats?.monthlySalesByCurrency} locale={locale} />} secondary={ts('sigMonthHint', { count: stats?.monthlySalesCount ?? 0 })} />
        <StatCard label={ts('sigProfit')} loading={statsQuery.isPending} value={<MultiCurrencyValue inherit items={stats?.monthlyGrossProfitByCurrency} locale={locale} />} secondary={ts('sigProfitHint', { pct: formatPercent(Number(stats?.monthlyGrossProfitMargin || 0)) })} />
      </StatCardGrid>

      <FilterBar
        state={lf}
        defs={filterDefs}
        searchPlaceholder={ts('searchPh')}
        resultCount={invoicesQuery.isPending ? null : invoiceTotal}
        columns={<ColumnChooser columns={columns.map((c) => ({ key: c.key, label: c.label, locked: c.locked }))} hidden={hiddenCols} onChange={setHiddenCols} />}
      />

      <div className="rd-table-card">
        {invoicesQuery.isError ? (
          <LoadError error={invoicesQuery.error} onRetry={() => void invoicesQuery.refetch()} retrying={invoicesQuery.isFetching} />
        ) : (
          <>
            <DataTable
              rows={invoices}
              columns={columns}
              rowKey={(r) => r.id}
              hidden={hiddenCols}
              sort={sort}
              onSortChange={setSort}
              onRowClick={(r) => setPreviewId(r.id)}
              selectedKey={previewId}
              loading={invoicesQuery.isPending}
              caption={tl('clickRowHint')}
              empty={
                anyFilter ? (
                  <EmptyState icon={ShoppingCart} title={tl('nothingFound')} description={tl('nothingFoundHint')} action={<Button variant="secondary" onClick={clearAll}>{tl('clearFilters')}</Button>} />
                ) : (
                  <EmptyState
                    icon={ShoppingCart}
                    title={ts('noSalesYet')}
                    description={ts('noSalesHint')}
                    action={
                      <Link href="/sales/new" style={buttonStyle('primary')}>
                        <Plus size={16} aria-hidden /> {ts('newSale')}
                      </Link>
                    }
                  />
                )
              }
            />
            <Pager
              total={invoiceTotal}
              page={page}
              limit={DOCUMENT_PAGE_SIZE}
              shown={invoices.length}
              loading={invoicesQuery.isFetching}
              onPage={(next) => setPageState({ filters: invoicesEndpoint, page: next })}
            />
          </>
        )}
      </div>

      {/* Row preview: check a sale without leaving the list */}
      {preview && (
        <Drawer icon={<FileText size={20} />}
          isOpen
          onClose={() => setPreviewId(null)}
          title={ts('previewTitle', { number: numberOf(preview) })}
          description={`${preview.counterparty?.name ?? '—'} · ${formatDate(preview.invoiceDate || preview.createdAt)}`}
          size="lg"
          footer={
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'flex-end', width: '100%' }}>
              {preview.status === 'POSTED' && canDispatch && preview.dispatchStatus !== 'SHIPPED' && (
                <Button
                  variant="secondary"
                  loading={dispatchingId === preview.id}
                  onClick={() => void handleUpdateDispatch(preview, 'SHIPPED')}
                >
                  <PackageCheck size={16} aria-hidden /> {ts('markDispatched')}
                </Button>
              )}
              {preview.status === 'POSTED' && (
                <Button variant="secondary" onClick={() => setReturnInvoice(preview)}>
                  <RotateCcw size={16} aria-hidden /> {td('return')}
                </Button>
              )}
              <Link href={`/sales/${preview.id}`} style={buttonStyle('secondary')}>
                <ExternalLink size={16} aria-hidden /> {tl('openFull')}
              </Link>
              {preview.status === 'POSTED' && preview.paymentStatus !== 'PAID' && (
                <Button onClick={() => setPayInvoice(preview)}>
                  <CreditCard size={16} aria-hidden /> {td('takePayment')}
                </Button>
              )}
              {preview.status === 'DRAFT' && (
                <Link href={`/sales/${preview.id}`} style={buttonStyle('primary')}>
                  {td('continue')}
                </Link>
              )}
            </div>
          }
        >
          <PreviewHead
            badges={
              <>
                {statusBadge(preview.status)}
                {preview.status === 'POSTED' && paymentBadge(preview.paymentStatus)}
                {preview.status === 'POSTED' && dispatchBadge(preview)}
              </>
            }
            amount={formatCurrency(Number(preview.totalAmount || 0), locale, preview.currency)}
            caption={
              preview.status === 'POSTED' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <PaidProgress paid={Number(preview.paidAmount || 0)} total={Number(preview.totalAmount || 0)} label={tl('paidShare')} />
                  <span>
                    {tl('paid')}: {formatCurrency(Number(preview.paidAmount || 0), locale, preview.currency)}
                    {dueOf(preview) > 0 && (
                      <>
                        {' · '}
                        <span className="rd-due">
                          {tl('due')}: {formatCurrency(dueOf(preview), locale, preview.currency)}
                        </span>
                      </>
                    )}
                  </span>
                </div>
              ) : undefined
            }
          />
          <Facts
            items={[
              { label: ts('customer'), value: preview.counterparty?.name ?? '—' },
              { label: tl('warehouse'), value: nameOf(preview.warehouse?.name) },
              { label: tl('date'), value: formatDate(preview.invoiceDate || preview.createdAt) },
              { label: td('contract'), value: preview.contractNumber, hidden: !preview.contractNumber },
              { label: td('createdBy'), value: [preview.createdBy?.firstName, preview.createdBy?.lastName].filter(Boolean).join(' '), hidden: !preview.createdBy },
              { label: td('postedAt'), value: formatDateTime(preview.postedAt), hidden: !preview.postedAt },
              { label: ts('dispatchedAt'), value: formatDateTime(preview.dispatchedAt), hidden: !preview.dispatchedAt },
              { label: ts('dispatchedBy'), value: [preview.dispatchedBy?.firstName, preview.dispatchedBy?.lastName].filter(Boolean).join(' '), hidden: !preview.dispatchedBy },
              { label: tl('comment'), value: preview.comment, hidden: !preview.comment },
            ]}
          />
          <SectionTitle>
            {tl('lines')} ({preview.items?.length ?? 0})
          </SectionTitle>
          {preview.items && preview.items.length > 0 ? (
            <table className="rd-mini-table">
              <thead>
                <tr>
                  <th scope="col">{td('product')}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{td('qty')}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{td('price')}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{td('sum')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((it) => (
                  <tr key={it.id}>
                    <td>{nameOf(it.product?.name)}</td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>{Number(it.quantity)}</td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatCurrency(Number(it.unitPrice), locale, preview.currency)}</td>
                    <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 'var(--font-semibold)' }}>{formatCurrency(Number(it.totalPrice), locale, preview.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-tertiary)' }}>{td('noLines')}</p>
          )}
          <SectionTitle>{td('history')}</SectionTitle>
          <ol className="rd-timeline">
            <li>
              <span>
                {td('created')} · {formatDateTime(preview.createdAt)}
              </span>
            </li>
            {preview.postedAt && (
              <li style={{ ['--rd-dot' as string]: 'var(--color-success-600)' }}>
                <span>
                  {td('postedEvent')} · {formatDateTime(preview.postedAt)}
                </span>
              </li>
            )}
            {preview.dispatchedAt && (
              <li style={{ ['--rd-dot' as string]: 'var(--color-success-600)' }}>
                <span>
                  {ts('dispatched')} · {formatDateTime(preview.dispatchedAt)}
                </span>
              </li>
            )}
            {Number(preview.paidAmount || 0) > 0 && (
              <li style={{ ['--rd-dot' as string]: 'var(--color-primary-600)' }}>
                <span>{td('paidEvent', { amount: formatCurrency(Number(preview.paidAmount), locale, preview.currency) })}</span>
              </li>
            )}
          </ol>
        </Drawer>
      )}

      {payInvoice && <PaySalesInvoiceModal isOpen onClose={() => setPayInvoice(null)} invoice={payInvoice} onSuccess={refresh} />}
      {returnInvoice && <CreateSalesReturnModal isOpen onClose={() => setReturnInvoice(null)} invoice={returnInvoice} onSuccess={refresh} />}

      {/* Delete confirmation (posted documents are unposted first) */}
      {deletingInvoice && (
        <Modal icon={<Trash2 size={20} />} tone="error"
          isOpen={true}
          onClose={() => setDeletingInvoice(null)}
          title={
            deletingInvoice.status === 'POSTED'
              ? tx('tasdiqlanganHujjatniOchirish')
              : deletingInvoice.status === 'CANCELLED'
                ? tx('bekorQilinganHujjatniOchirish')
                : ts('deleteTitleDraft')
          }
          footer={
            <>
              <Button data-dialog-cancel variant="secondary" onClick={() => setDeletingInvoice(null)} disabled={deleteLoading}>
                {tx('bekorQilish')}
              </Button>
              <Button variant="danger" onClick={handleDeleteInvoice} loading={deleteLoading} loadingText={tx('ochirilmoqda')}>
                {tx('ochirish')}
              </Button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              {deletingInvoice.status === 'POSTED'
                ? tIn('p0_raqamli_sotuv_hujjati_tasdiql', { p0: numberOf(deletingInvoice) })
                : tIn('haqiqatan_ham_p0_raqamli_sotuv_h', { p0: numberOf(deletingInvoice) })}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
