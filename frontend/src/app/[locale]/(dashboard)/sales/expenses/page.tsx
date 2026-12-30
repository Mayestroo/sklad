'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { FilterBar, useFilterState, type FilterDef } from '@/components/ui/filters';
import { StatCard, StatCardGrid } from '@/components/ui/stats/StatCard';
import { DataTable, type Column } from '@/components/ui/list/DataTable';
import { Pager } from '@/components/ui/list/Pager';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { LoadError } from '@/components/ui/LoadError';
import { MultiCurrencyValue, type CurrencyAmountItem } from '@/components/ui/MultiCurrencyValue';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { errorMessage, formatCurrency, formatDate } from '@/lib/utils';
import { Plus, Receipt } from 'lucide-react';
import type { SalesDocStatus, SalesExpense, SalesExpenseType } from '@shared/types';

interface SalesExpensesResponse {
  items: SalesExpense[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: {
    delivery: CurrencyAmountItem[];
    commission: CurrencyAmountItem[];
    marketing: CurrencyAmountItem[];
    all: CurrencyAmountItem[];
  };
}

const EXPENSE_TYPES: SalesExpenseType[] = [
  'DELIVERY',
  'LOADING',
  'COMMISSION',
  'MARKETING',
  'PACKAGING',
  'OTHER',
];

const FILTER_DEFAULTS = { status: '', expenseType: '' };

export default function SalesExpensesPage() {
  const t = useTranslations('rd.salesExpenses');
  const td = useTranslations('rd.doc');
  const tl = useTranslations('rd.list');
  const locale = useLocale() as 'uz' | 'ru';
  const router = useRouter();
  const { token, company, hasPermission } = useAuth();
  const confirm = useConfirm();

  const lf = useFilterState('sales.expenses.list', FILTER_DEFAULTS);
  const search = lf.debouncedSearch;
  const statusFilter = lf.values.status;
  const typeFilter = lf.values.expenseType;
  const filterKey = `${search}|${statusFilter}|${typeFilter}`;
  const [pageAt, setPageAt] = useState({ key: '', page: 1 });
  const page = pageAt.key === filterKey ? pageAt.page : 1;

  const endpoint = useMemo(() => {
    const q = new URLSearchParams();
    if (search) q.set('search', search);
    if (statusFilter) q.set('status', statusFilter);
    if (typeFilter) q.set('expenseType', typeFilter);
    q.set('page', String(page));
    q.set('limit', '20');
    return `/sales/expenses?${q.toString()}`;
  }, [search, statusFilter, typeFilter, page]);

  const query = useApiQuery<SalesExpensesResponse>(endpoint);
  const data = query.data ?? null;
  const items = data?.items ?? [];
  const canCreate = hasPermission('sales:create');
  const canEdit = hasPermission('sales:edit');
  const canDelete = hasPermission('sales:delete');

  const refetch = () => void query.refetch();

  const statusBadge = (st: SalesDocStatus) =>
    st === 'DRAFT' ? (
      <Badge variant="warning">{td('draft')}</Badge>
    ) : st === 'POSTED' ? (
      <Badge variant="success">{td('posted')}</Badge>
    ) : (
      <Badge variant="error">{td('cancelled')}</Badge>
    );

  const handlePost = async (item: SalesExpense) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: t('postTitle'),
      description: t('postConfirm', { number: item.docNumber }),
      variant: 'info',
      confirmText: t('postAction'),
      cancelText: t('cancel'),
    });
    if (!ok) return;
    try {
      await apiFetch(`/sales/expenses/${item.id}/post`, {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
      });
      toast.success(t('postedSuccess'));
      refetch();
    } catch (err) {
      toast.error(errorMessage(err) || t('actionError'));
    }
  };

  const handleCancel = async (item: SalesExpense) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: t('cancelTitle'),
      description: t('cancelConfirm', { number: item.docNumber }),
      variant: 'warning',
      confirmText: t('cancelAction'),
      cancelText: t('cancel'),
    });
    if (!ok) return;
    try {
      await apiFetch(`/sales/expenses/${item.id}/cancel`, {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
      });
      toast.success(t('cancelledSuccess'));
      refetch();
    } catch (err) {
      toast.error(errorMessage(err) || t('actionError'));
    }
  };

  const handleDelete = async (item: SalesExpense) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: t('deleteTitle'),
      description: t('deleteConfirm', { number: item.docNumber }),
      variant: 'danger',
      confirmText: t('deleteAction'),
      cancelText: t('cancel'),
    });
    if (!ok) return;
    try {
      if (item.status === 'POSTED') {
        await apiFetch(`/sales/expenses/${item.id}/cancel`, {
          method: 'POST',
          token,
          tenantId: company.id,
          locale,
        });
      }
      await apiFetch(`/sales/expenses/${item.id}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      toast.success(t('deletedSuccess'));
      refetch();
    } catch (err) {
      toast.error(errorMessage(err) || t('actionError'));
    }
  };

  const columns: Column<SalesExpense>[] = [
    {
      key: 'number',
      label: t('colNumber'),
      primary: true,
      locked: true,
      render: (r) => (
        <div>
          <div className="rd-doc-no">{r.docNumber}</div>
          <div className="rd-sub">{formatDate(r.docDate)}</div>
        </div>
      ),
    },
    {
      key: 'type',
      label: t('colType'),
      render: (r) => <Badge variant="info">{t(`type_${r.expenseType}`)}</Badge>,
    },
    {
      key: 'ref',
      label: t('colReference'),
      render: (r) => (
        <div>
          <div style={{ fontWeight: 'var(--font-medium)' }}>{r.counterparty?.name || '—'}</div>
          {r.invoice && <div className="rd-sub">{r.invoice.invoiceNumber}</div>}
        </div>
      ),
    },
    {
      key: 'amount',
      label: tl('amount'),
      numeric: true,
      render: (r) => {
        const total = Number(r.amount) + Number(r.vatAmount || 0);
        return <strong className="tabular-nums">{formatCurrency(total, locale, r.currency)}</strong>;
      },
    },
    {
      key: 'payment',
      label: tl('payment'),
      render: (r) =>
        r.isPaid ? (
          <Badge variant="success">{t('paidBadge')}</Badge>
        ) : (
          <Badge variant="neutral">{t('unpaidBadge')}</Badge>
        ),
    },
    {
      key: 'status',
      label: tl('status'),
      render: (r) => statusBadge(r.status),
    },
    {
      key: 'actions',
      label: t('colActions'),
      locked: true,
      render: (r) => (
        <div className="rd-row-actions">
          <ActionsMenu
            label={tl('rowActions')}
            actions={[
              { label: tl('open'), onSelect: () => router.push(`/sales/expenses/${r.id}`) },
              {
                label: t('postAction'),
                onSelect: () => void handlePost(r),
                hidden: !canEdit || r.status !== 'DRAFT',
              },
              {
                label: t('cancelAction'),
                onSelect: () => void handleCancel(r),
                hidden: !canEdit || r.status !== 'POSTED',
              },
              {
                label: t('deleteAction'),
                onSelect: () => void handleDelete(r),
                danger: true,
                hidden: !canDelete,
              },
            ]}
          />
        </div>
      ),
    },
  ];

  const filterDefs: FilterDef[] = [
    {
      key: 'status',
      kind: 'segmented',
      label: tl('status'),
      options: [
        { value: 'DRAFT', label: td('draft') },
        { value: 'POSTED', label: td('posted') },
        { value: 'CANCELLED', label: td('cancelled') },
      ],
    },
    {
      key: 'expenseType',
      kind: 'select',
      label: t('colType'),
      options: EXPENSE_TYPES.map((type) => ({ value: type, label: t(`type_${type}`) })),
    },
  ];

  return (
    <div className="rd-page">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          canCreate ? (
            <Link href="/sales/expenses/new" style={buttonStyle('primary')}>
              <Plus size={18} aria-hidden /> {t('newButton')}
            </Link>
          ) : undefined
        }
      />

      <StatCardGrid label={tl('summary')} count={4}>
        <StatCard
          label={t('statDelivery')}
          loading={query.isPending}
          value={<MultiCurrencyValue inherit items={data?.stats.delivery ?? []} locale={locale} />}
        />
        <StatCard
          label={t('statCommission')}
          loading={query.isPending}
          value={<MultiCurrencyValue inherit items={data?.stats.commission ?? []} locale={locale} />}
        />
        <StatCard
          label={t('statMarketing')}
          loading={query.isPending}
          value={<MultiCurrencyValue inherit items={data?.stats.marketing ?? []} locale={locale} />}
        />
        <StatCard
          label={t('statAll')}
          loading={query.isPending}
          value={<MultiCurrencyValue inherit items={data?.stats.all ?? []} locale={locale} />}
        />
      </StatCardGrid>

      <FilterBar
        state={lf}
        defs={filterDefs}
        searchPlaceholder={t('searchPh')}
        resultCount={query.isPending ? null : data?.total ?? 0}
      />

      <div className="rd-table-card">
        {query.isError ? (
          <LoadError error={query.error} onRetry={refetch} retrying={query.isFetching} />
        ) : (
          <>
            <DataTable
              rows={items}
              columns={columns}
              rowKey={(r) => r.id}
              onRowClick={(r) => router.push(`/sales/expenses/${r.id}`)}
              loading={query.isPending}
              empty={
                <EmptyState
                  icon={Receipt}
                  title={t('emptyTitle')}
                  description={t('emptyDesc')}
                  action={
                    canCreate ? (
                      <Link href="/sales/expenses/new" style={buttonStyle('primary')}>
                        <Plus size={16} aria-hidden /> {t('newButton')}
                      </Link>
                    ) : undefined
                  }
                />
              }
            />
            {data && (
              <Pager
                total={data.total}
                page={page}
                limit={20}
                shown={items.length}
                loading={query.isFetching}
                onPage={(next) => setPageAt({ key: filterKey, page: next })}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
