'use client';

import { totalsByCurrency, type CurrencyTotal } from '@/lib/currency-totals';
import React, { useState, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { usePersistentState } from '@/lib/usePersistentState';
import { ColumnChooser, FilterBar, SegmentedFilter, useFilterState, type FilterDef } from '@/components/ui/filters';
import { StatCard, StatCardGrid } from '@/components/ui/stats/StatCard';
import { DataTable, type Column, type SortState } from '@/components/ui/list/DataTable';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { formatCurrency, formatDate, errorMessage, getLocalizedName } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ServiceActDrawer } from '@/components/services/ServiceActDrawer';
import { ServiceActDetailsModal } from '@/components/services/ServiceActDetailsModal';
import { ServiceActPrintView } from '@/components/services/ServiceActPrintView';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import {
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  Printer,
  ChevronLeft,
  ChevronRight,
  FileText,
} from 'lucide-react';
import type { ServiceActDetail } from '@/lib/service-act';

const FILTER_DEFAULTS = { status: '', paymentStatus: '' };

export default function ServicesPage() {
  const tr = useTranslations('screens.servicesPage');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const confirm = useConfirm();
  const { token, company } = useAuth();

  // Active Tab: PROVIDED vs RECEIVED
  const [activeType, setActiveType] = useState<'PROVIDED' | 'RECEIVED'>('PROVIDED');

  // Filters live in the URL and are remembered per user; a new filter or act type starts again from page 1.
  const lf = useFilterState('services.list', FILTER_DEFAULTS);
  const debouncedSearch = lf.debouncedSearch;
  const { status: statusFilter, paymentStatus: paymentStatusFilter } = lf.values;
  const filterKey = `${activeType}|${debouncedSearch}|${statusFilter}|${paymentStatusFilter}`;
  const [pageAt, setPageAt] = useState({ key: '', page: 1 });
  const page = pageAt.key === filterKey ? pageAt.page : 1;
  const setPage = (next: number | ((p: number) => number)) => setPageAt({ key: filterKey, page: typeof next === 'function' ? next(page) : next });
  const pageSize = 20;


  // Modal / Drawer states
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingAct, setEditingAct] = useState<ServiceActDetail | null>(null);

  const [selectedAct, setSelectedAct] = useState<ServiceActDetail | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const [printAct, setPrintAct] = useState<ServiceActDetail | null>(null);

  // Data: the filters and page are the endpoint (= query key).
  const actsEndpoint = useMemo(() => {
    const params = new URLSearchParams();
    params.append('type', activeType);
    params.append('page', String(page));
    params.append('limit', String(pageSize));
    if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
    if (statusFilter) params.append('status', statusFilter);
    if (paymentStatusFilter) params.append('paymentStatus', paymentStatusFilter);
    return `/services?${params.toString()}`;
  }, [activeType, page, debouncedSearch, statusFilter, paymentStatusFilter]);
  const actsQuery = useApiQuery<{ items: ServiceActDetail[]; total: number }>(actsEndpoint, { keepPrevious: true });
  const acts = useMemo(() => actsQuery.data?.items ?? [], [actsQuery.data]);
  const total = actsQuery.data?.total ?? 0;
  const loading = actsQuery.isPending;
  const fetchActs = async () => {
    await actsQuery.refetch();
  };

  // Aggregate Metrics for Active Tab
  // Per currency (ADR 0023): a USD act and a UZS act are never added together.
  const { amountByCurrency, paidByCurrency, debtByCurrency, totalPages } = useMemo(() => {
    const amounts = totalsByCurrency(acts, (a) => a.currency, (a) => a.totalAmount);
    const paid = totalsByCurrency(acts, (a) => a.currency, (a) => a.paidAmount);
    const debt = amounts
      .map((t) => ({
        currency: t.currency,
        amount: Math.max(0, t.amount - (paid.find((p) => p.currency === t.currency)?.amount ?? 0)),
      }))
      .filter((t) => t.amount > 0);
    return {
      amountByCurrency: amounts,
      paidByCurrency: paid,
      debtByCurrency: debt,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }, [acts, total, pageSize]);
  const moneyLines = (totals: CurrencyTotal[]) =>
    totals.length === 0
      ? '0'
      : totals.map((t) => (
          <span key={t.currency} style={{ display: 'block' }}>
            {formatCurrency(t.amount, locale, t.currency)}
          </span>
        ));
  // Share paid compares one currency with itself; with several currencies it is not shown.
  const paidShare =
    amountByCurrency.length === 1 && amountByCurrency[0].amount > 0
      ? `${Math.round(((paidByCurrency[0]?.amount ?? 0) / amountByCurrency[0].amount) * 100)}% ${tr('sondirilgan')}`
      : amountByCurrency.length > 1
      ? (tr('harBirValyutaAlohida'))
      : '0%';

  const handleOpenCreate = () => {
    setEditingAct(null);
    setIsDrawerOpen(true);
  };

  const handleOpenEdit = (act: ServiceActDetail) => {
    setEditingAct(act);
    setIsDrawerOpen(true);
  };

  const handleOpenDetails = async (act: ServiceActDetail) => {
    try {
      const detailed = await apiFetch<ServiceActDetail>(`/services/${act.id}`, {
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });
      setSelectedAct(detailed);
      setIsDetailsOpen(true);
    } catch {
      setSelectedAct(act);
      setIsDetailsOpen(true);
    }
  };

  const handleEditAct = async (act: ServiceActDetail, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (act.status === 'POSTED') {
      const confirmUnpost = await confirm({
        title: tr('otkazmaniBekorQilish'),
        description: tr('ushbuAktTasdiqlanganTahrirlashUchun'),
        variant: 'warning',
        confirmText: tr('davomEtish'),
        cancelText: tr('bekorQilish'),
      });
      if (!confirmUnpost) return;

      try {
        const unposted = await apiFetch<ServiceActDetail>(`/services/${act.id}/unpost`, {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
        });
        await fetchActs();
        toast.success(tr('aktOtkazmasiBekorQilindi'));
        setEditingAct(unposted || { ...act, status: 'DRAFT' });
        setIsDrawerOpen(true);
      } catch (err) {
        toast.error(errorMessage(err) || (tr('otkazmaniBekorQilishdaXatolik')));
      }
    } else {
      setEditingAct(act);
      setIsDrawerOpen(true);
    }
  };

  const handleDeleteAct = async (act: ServiceActDetail, e: React.MouseEvent) => {
    e.stopPropagation();
    const isPosted = act.status === 'POSTED';
    const confirmed = await confirm({
      title: tr('aktniOchirish'),
      description: isPosted
        ? tr('ushbuAktTasdiqlanganOchirishJarayonida')
        : tr('aktQoralamasiOchiriladi', { actNumber: String(act.actNumber) }),
      variant: 'danger',
      confirmText: tr('ochirish'),
      cancelText: tr('bekorQilish'),
    });

    if (!confirmed) {
      return;
    }

    try {
      if (isPosted) {
        await apiFetch(`/services/${act.id}/cancel`, {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
        });
      }
      await apiFetch(`/services/${act.id}`, {
        method: 'DELETE',
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(tr('aktiOchirildi', { actNumber: String(act.actNumber) }));
      fetchActs();
    } catch (err) {
      toast.error(errorMessage(err) || (tr('ochirishdaXatolikYuzBerdi')));
    }
  };

  const handleResetFilters = () => {
    lf.reset();
  };

  const isFiltered = Boolean(debouncedSearch || lf.activeCount > 0);
  const counterpartyLabel = activeType === 'PROVIDED' ? (tr('mijoz')) : tr('yetkazibBeruvchi');
  const statusMeta = (s: string) =>
    s === 'POSTED'
      ? { variant: 'success' as const, text: tr('tasdiqlangan') }
      : s === 'DRAFT'
        ? { variant: 'warning' as const, text: tr('qoralama') }
        : { variant: 'error' as const, text: tr('bekorQilingan') };
  const payMeta = (s: string) =>
    s === 'PAID'
      ? { variant: 'success' as const, text: tr('tolangan') }
      : s === 'PARTIALLY_PAID'
        ? { variant: 'warning' as const, text: tr('qisman') }
        : { variant: 'neutral' as const, text: tr('tolanmagan') };
  const pageNote = total > acts.length
    ? tr('shuSahifadagiTaAktBoyicha', { length: String(acts.length), total: String(total) })
    : tr('aktlar', { total: String(total) });

  const tl = useTranslations('rd.list');
  const tsv = useTranslations('rd.services');
  const [hiddenCols, setHiddenCols] = usePersistentState<string[]>('services.hidden', []);
  const [sort, setSort] = usePersistentState<SortState | null>('services.sort', null);
  /** Either kind of act can be started from the header, whatever list is shown. */
  const openCreate = (type: 'PROVIDED' | 'RECEIVED') => {
    if (type !== activeType) setActiveType(type);
    handleOpenCreate();
  };
  const columns: Column<ServiceActDetail>[] = [
    {
      key: 'number',
      label: tIn('sana'),
      primary: true,
      locked: true,
      sortValue: (a) => a.actDate,
      render: (a) => (
        <div>
          <div className="rd-doc-no">{a.actNumber}</div>
          <div className="rd-sub">
            {formatDate(a.actDate, locale)}
            {a.externalNumber ? ` · ${tIn('tashqi')} ${a.externalNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'counterparty',
      label: counterpartyLabel,
      sortValue: (a) => a.counterparty?.name ?? '',
      render: (a) => (
        <div>
          <div style={{ fontWeight: 'var(--font-medium)' }}>{a.counterparty?.name || '—'}</div>
          {a.counterparty?.inn && <div className="rd-sub">{tr('stir')} {a.counterparty.inn}</div>}
        </div>
      ),
    },
    { key: 'amount', label: tl('amount'), numeric: true, sortValue: (a) => Number(a.totalAmount), render: (a) => <strong>{formatCurrency(Number(a.totalAmount), locale, a.currency)}</strong> },
    { key: 'paid', label: tl('paid'), numeric: true, sortValue: (a) => Number(a.paidAmount), render: (a) => formatCurrency(Number(a.paidAmount), locale, a.currency) },
    {
      key: 'status',
      label: tl('status'),
      sortValue: (a) => `${a.status}-${a.paymentStatus}`,
      render: (a) => {
        const st = statusMeta(a.status);
        const pay = payMeta(a.paymentStatus);
        return a.status === 'POSTED' ? <Badge variant={pay.variant === 'neutral' ? 'error' : pay.variant}>{pay.text}</Badge> : <Badge variant={st.variant}>{st.text}</Badge>;
      },
    },
    {
      key: 'actions',
      label: tr('amallar'),
      locked: true,
      render: (a) => (
        <div className="rd-row-actions">
          {a.status === 'DRAFT' ? (
            <button type="button" className="rd-next-btn" onClick={(e) => void handleEditAct(a, e)}>
              {tIn('davom_ettirish')}
            </button>
          ) : (
            <button type="button" className="rd-next-btn" onClick={() => setPrintAct(a)}>
              <Printer size={14} aria-hidden /> {tr('chopEtish')}
            </button>
          )}
          <ActionsMenu
            label={tl('rowActions')}
            actions={[
              { label: tl('open'), onSelect: () => void handleOpenDetails(a) },
              { label: tr('chopEtish'), onSelect: () => setPrintAct(a), hidden: a.status !== 'DRAFT' },
              { label: tl('edit'), onSelect: () => void handleEditAct(a) },
              { label: tl('delete'), onSelect: () => void handleDeleteAct(a, { stopPropagation() {} } as React.MouseEvent), danger: true },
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
        { value: 'DRAFT', label: tr('qoralama') },
        { value: 'POSTED', label: tr('tasdiqlangan') },
        { value: 'CANCELLED', label: tr('bekorQilingan') },
      ],
    },
    {
      key: 'paymentStatus',
      kind: 'select',
      label: tl('payment'),
      options: [
        { value: 'UNPAID', label: tr('tolanmagan') },
        { value: 'PARTIALLY_PAID', label: tr('qisman') },
        { value: 'PAID', label: tr('tolangan') },
      ],
    },
  ];

  return (
    <div className="rd-page">
      <PageHeader
        title={tr('xizmatlar')}
        subtitle={tr('mijozlargaKorsatilganVaYetkazibBeruvchil')}
        actions={
          <>
            <Button variant={activeType === 'RECEIVED' ? 'primary' : 'secondary'} onClick={() => openCreate('RECEIVED')}>
              <ArrowDownRight size={16} aria-hidden /> {tsv('newReceived')}
            </Button>
            <Button variant={activeType === 'PROVIDED' ? 'primary' : 'secondary'} onClick={() => openCreate('PROVIDED')}>
              <ArrowUpRight size={16} aria-hidden /> {tsv('newProvided')}
            </Button>
          </>
        }
      />

      {/* Which acts (not a filter: it also decides the primary "new act" button) */}
      <div className="rd-toolbar-row">
        <SegmentedFilter
          name="type"
          label={tr('aktlarTuri')}
          options={[
            { value: 'PROVIDED', label: tr('korsatilganXizmatlar') },
            { value: 'RECEIVED', label: tr('olinganXizmatlar') },
          ]}
          value={activeType}
          onChange={(v) => v && setActiveType(v as 'PROVIDED' | 'RECEIVED')}
        />
      </div>

      <StatCardGrid label={tl('summary')} count={3}>
        <StatCard label={tr('aktlarSummasi')} loading={loading} value={moneyLines(amountByCurrency)} secondary={pageNote} />
        <StatCard label={tr('tolangan2')} loading={loading} value={moneyLines(paidByCurrency)} secondary={paidShare} />
        <StatCard
          label={activeType === 'PROVIDED' ? (tr('mijozlarQarzi')) : tr('yetkazibBeruvchilargaQarzimiz')}
          loading={loading}
          value={moneyLines(debtByCurrency)}
          secondary={tsv('debtHint')}
        />
      </StatCardGrid>

      <FilterBar
        state={lf}
        defs={filterDefs}
        searchPlaceholder={tr('aktNoKontragentYokiIzoh')}
        resultCount={loading ? null : total}
        columns={<ColumnChooser columns={columns.map((col) => ({ key: col.key, label: col.label, locked: col.locked }))} hidden={hiddenCols} onChange={setHiddenCols} />}
      />

      <div className="rd-table-card">
        {actsQuery.isError ? (
          <LoadError error={actsQuery.error} onRetry={() => void fetchActs()} retrying={actsQuery.isFetching} />
        ) : (
          <DataTable
            rows={acts}
            columns={columns}
            rowKey={(a) => a.id}
            hidden={hiddenCols}
            sort={sort}
            onSortChange={setSort}
            // A draft opens straight in the form (save and post there); other acts open their card.
            onRowClick={(a) => (a.status === 'DRAFT' ? handleOpenEdit(a) : void handleOpenDetails(a))}
            loading={loading}
            caption={tl('clickRowHint')}
            empty={
              isFiltered ? (
                <EmptyState compact title={tl('nothingFound')} description={tl('nothingFoundHint')} action={<Button variant="outline" size="sm" onClick={handleResetFilters}>{tl('clearFilters')}</Button>} />
              ) : (
                <EmptyState
                  icon={FileText}
                  title={activeType === 'PROVIDED' ? (tr('hozirchaKorsatilganXizmatAktlariYoq')) : tr('hozirchaOlinganXizmatAktlariYoq')}
                  description={activeType === 'PROVIDED' ? (tr('aktRasmiylashtiringTasdiqlangachMijozQar')) : tr('aktRasmiylashtiringTasdiqlangachYetkazib')}
                  action={<Button onClick={() => openCreate(activeType)}><Plus size={16} aria-hidden /> {activeType === 'PROVIDED' ? tsv('newProvided') : tsv('newReceived')}</Button>}
                />
              )
            }
          />
        )}

        {total > pageSize && (
          <nav aria-label={tr('sahifalar')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '12px 16px', borderTop: '1px solid var(--color-border-light)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span className="tabular-nums">
              {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} {tr('text')} {total}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Button aria-label={tr('oldingiSahifa')} title={tr('oldingiSahifa')} variant="secondary" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
                <ChevronLeft size={16} aria-hidden />
              </Button>
              <span className="tabular-nums">{page} / {totalPages}</span>
              <Button aria-label={tr('keyingiSahifa')} title={tr('keyingiSahifa')} variant="secondary" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
                <ChevronRight size={16} aria-hidden />
              </Button>
            </div>
          </nav>
        )}
      </div>

      <ServiceActDrawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)} onSuccess={fetchActs} initialData={editingAct} defaultType={activeType} />

      {selectedAct && (
        <ServiceActDetailsModal
          act={selectedAct}
          isOpen={isDetailsOpen}
          onClose={() => {
            setIsDetailsOpen(false);
            setSelectedAct(null);
          }}
          onRefresh={fetchActs}
          onEdit={(act) => handleOpenEdit(act)}
          onPrint={(act) => setPrintAct(act)}
        />
      )}

      {printAct && (
        <ServiceActPrintView act={printAct} companyName={company?.name ? getLocalizedName(company.name, locale) : 'KORXONA'} onClose={() => setPrintAct(null)} locale={locale} />
      )}
    </div>
  );
}
