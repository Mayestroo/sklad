'use client';

import { useState, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useLocale, useTranslations } from 'next-intl';
import { quickPeriodRange } from '@/lib/date-range';
import { usePersistentState } from '@/lib/usePersistentState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Link } from '@/i18n/navigation';
import { toast } from '@/context/ToastContext';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { formatDate, formatCompactNumber, formatQuantity } from '@/lib/utils';
import { unitLabel } from '@/lib/units';
import {
  computeDelta,
  defaultDynamicsCurrency,
  fillDynamicsSeries,
  formatCompactDashboardMoney,
  formatDashboardMoney,
  formatHeaderDate,
  formatUpdatedTime,
} from '@/lib/dashboard-format';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Select } from '@/components/ui/Select';
import { DateRangePicker, SegmentedFilter } from '@/components/ui/filters';
import { customPeriod, periodRange as parseFilterPeriodRange } from '@/lib/list-filters';
import { SALES_EXPENSE_HREF } from '@/lib/finance-quick-action';
import type {
  DashboardAttentionItem,
  DashboardDynamicsPoint,
  DashboardPeriod,
  DashboardSummaryAccount,
  DashboardSummaryResponse,
  DashboardWidgetResult,
} from '@shared/types';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CreditCard,
  Factory,
  FileSpreadsheet,
  HelpCircle,
  Minus,
  Package,
  PackagePlus,
  PackageX,
  Receipt,
  RefreshCw,
  ShoppingCart,
  Tag,
  Wallet,
} from 'lucide-react';

// ─── Reduced motion helper ───────────────────────────────────────

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const mq = window.matchMedia(REDUCED_MOTION);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

function dayTick(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  return iso;
}

// ─── Shared Widget Error ─────────────────────────────────────────

function WidgetError({ onRetry, label, retryLabel }: { onRetry: () => void; label: string; retryLabel: string }) {
  return (
    <div className="dash-widget-error" role="alert">
      <span>{label}</span>
      <Button variant="ghost" size="sm" onClick={onRetry}>{retryLabel}</Button>
    </div>
  );
}

// ─── KPI Card Wrapper (equal-height, clickable, ? tooltip) ───────

function KpiCard({
  kpiKey,
  title,
  timeBadge,
  href,
  ariaLabel,
  tooltipText,
  loading,
  error,
  pulse,
  onRetry,
  errorLabel,
  retryLabel,
  children,
}: {
  kpiKey: 'money' | 'sales' | 'profit' | 'debts';
  title: string;
  timeBadge: string;
  href: string;
  ariaLabel: string;
  tooltipText: string;
  loading: boolean;
  error: boolean;
  pulse?: boolean;
  onRetry: () => void;
  errorLabel: string;
  retryLabel: string;
  children: React.ReactNode;
}) {
  const [tipOpen, setTipOpen] = useState(false);

  return (
    <article className="dash-kpi-card" data-kpi={kpiKey} data-pulse={pulse || undefined}>
      {error ? (
        <WidgetError onRetry={onRetry} label={errorLabel} retryLabel={retryLabel} />
      ) : (
        <Link href={href} className="dash-kpi-link" aria-label={ariaLabel}>
          <div className="dash-kpi-head">
            <span className="dash-kpi-title">{title}</span>
            <span className="dash-kpi-badge">{timeBadge}</span>
          </div>
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
              <Skeleton height={24} width="72%" />
              <Skeleton height={16} width="52%" />
            </div>
          ) : (
            children
          )}
        </Link>
      )}
      <button
        type="button"
        className="dash-kpi-tip-btn"
        aria-label={tooltipText}
        aria-expanded={tipOpen}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTipOpen((v) => !v);
        }}
        onBlur={() => setTipOpen(false)}
      >
        <HelpCircle size={15} aria-hidden />
      </button>
      {tipOpen && (
        <div role="tooltip" className="dash-kpi-tip-pop">
          {tooltipText}
        </div>
      )}
    </article>
  );
}

// ─── Delta indicator (icon + color together) ─────────────────────

function DeltaChip({ current, previous, label }: { current: number; previous: number; label: string }) {
  const { direction, percent } = computeDelta(current, previous);
  const tone = direction === 'up' ? 'positive' : direction === 'down' ? 'negative' : 'flat';
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const text = percent === null ? (direction === 'up' ? '↑' : '↓') : `${percent > 0 ? '+' : ''}${percent}%`;
  return (
    <span className="dash-kpi-delta" data-tone={tone} title={label}>
      <Icon size={13} aria-hidden />
      <span>{text}</span>
    </span>
  );
}

// ─── Dynamics Line Chart (Recharts, single currency per view) ────

function DynamicsTooltip({
  active,
  payload,
  label,
  currency,
  salesLabel,
  purchasesLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ dataKey?: unknown; value?: unknown }>;
  label?: unknown;
  currency: string;
  salesLabel: string;
  purchasesLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const val = (key: string) => Number(payload.find((p) => p.dataKey === key)?.value ?? 0);
  return (
    <div className="dash-chart-tip">
      <div className="dash-chart-tip-date">{dayTick(String(label ?? ''))}</div>
      <div className="dash-chart-tip-row">
        <span className="dash-swatch is-income" aria-hidden />
        {salesLabel}
        <b className="tabular-nums">{formatDashboardMoney(val('sales'), currency)}</b>
      </div>
      {payload.some((p) => p.dataKey === 'purchases') && (
        <div className="dash-chart-tip-row">
          <span className="dash-swatch is-purchases" aria-hidden />
          {purchasesLabel}
          <b className="tabular-nums">{formatDashboardMoney(val('purchases'), currency)}</b>
        </div>
      )}
    </div>
  );
}

function DynamicsChart({
  widget,
  from,
  to,
  onRetry,
}: {
  widget: DashboardWidgetResult<{
    byCurrency: Array<{ currency: string; points: DashboardDynamicsPoint[]; totalSales: number; totalPurchases: number }>;
    includePurchases: boolean;
  }>;
  from: string;
  to: string;
  onRetry: () => void;
}) {
  const td = useTranslations('rd.dash');
  const [pickedCurrency, setPickedCurrency] = useState<string | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  if (widget.status === 'error') {
    return <WidgetError onRetry={onRetry} label={td('widgetError')} retryLabel={td('retry')} />;
  }

  const seriesList = widget.data.byCurrency;
  const defaultCurr = defaultDynamicsCurrency(seriesList);
  const activeCurrency =
    seriesList.find((s) => s.currency === pickedCurrency)?.currency ?? defaultCurr;
  const currentSeries = seriesList.find((s) => s.currency === activeCurrency);
  const filledPoints = currentSeries ? fillDynamicsSeries(currentSeries.points, from, to) : [];

  return (
    <div>
      <div className="dash-flow-head">
        <dl className="dash-flow-totals">
          {currentSeries && (
            <>
              <div>
                <dt><span className="dash-swatch is-income" aria-hidden />{td('salesCard')}</dt>
                <dd className="tabular-nums">{formatDashboardMoney(currentSeries.totalSales, currentSeries.currency)}</dd>
              </div>
              {widget.data.includePurchases && (
                <div>
                  <dt><span className="dash-swatch is-purchases" aria-hidden />{td('dynamicsPurchases')}</dt>
                  <dd className="tabular-nums">{formatDashboardMoney(currentSeries.totalPurchases, currentSeries.currency)}</dd>
                </div>
              )}
            </>
          )}
        </dl>
        {seriesList.length > 1 && activeCurrency && (
          <SegmentedFilter
            name="dynamics-currency"
            label={td('moneyCard')}
            value={activeCurrency}
            onChange={(v) => v && setPickedCurrency(v)}
            options={seriesList.map((s) => ({ value: s.currency, label: s.currency }))}
          />
        )}
      </div>

      {!currentSeries || filledPoints.length === 0 ? (
        <div className="dash-chart-empty">{td('dynamicsEmpty')}</div>
      ) : (
        <div
          role="img"
          aria-label={`${td('dynamicsTitle')} (${currentSeries.currency}): ${td('salesCard')} ${formatDashboardMoney(currentSeries.totalSales, currentSeries.currency)}`}
        >
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={filledPoints} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--color-border-light)" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: 'var(--color-text-tertiary)' }}
                tickLine={false}
                axisLine={{ stroke: 'var(--color-border)' }}
                tickFormatter={dayTick}
                minTickGap={16}
              />
              <YAxis
                tickFormatter={formatCompactNumber}
                tick={{ fontSize: 11, fill: 'var(--color-text-tertiary)' }}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              <Tooltip
                content={(props) => (
                  <DynamicsTooltip
                    {...props}
                    currency={currentSeries.currency}
                    salesLabel={td('salesCard')}
                    purchasesLabel={td('dynamicsPurchases')}
                  />
                )}
              />
              <Line
                type="monotone"
                dataKey="sales"
                name={td('salesCard')}
                stroke="var(--color-chart-income)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
                isAnimationActive={!reducedMotion}
              />
              {widget.data.includePurchases && (
                <Line
                  type="monotone"
                  dataKey="purchases"
                  name={td('dynamicsPurchases')}
                  stroke="var(--color-chart-expense)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={!reducedMotion}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ─── Attention row (TZ 5) ────────────────────────────────────────

function attentionMeta(item: DashboardAttentionItem, td: ReturnType<typeof useTranslations<'rd.dash'>>) {
  switch (item.rule) {
    case 'low_stock':
      return { Icon: PackageX, text: td('ruleLowStock', { count: item.count }) };
    case 'overdue_customer':
      return { Icon: AlertCircle, text: td('ruleOverdueCustomer', { count: item.count }) };
    case 'upcoming_supplier':
      return { Icon: AlertTriangle, text: td('ruleUpcomingSupplier', { count: item.count }) };
    case 'raw_material_no_price':
      return { Icon: Tag, text: td('ruleRawMaterialNoPrice', { count: item.count }) };
    case 'production_shortage':
      return { Icon: Factory, text: td('ruleProductionShortage', { count: item.count }) };
    case 'accounting_mismatch':
    default:
      return { Icon: AlertCircle, text: td('ruleAccountingMismatch', { count: item.count }) };
  }
}

// ─── Account row inside «Pul qayerda» (TZ 6) ────────────────────

function AccountRow({
  account,
  locale,
  inLabel,
  outLabel,
}: {
  account: DashboardSummaryAccount;
  locale: 'uz' | 'ru';
  inLabel: string;
  outLabel: string;
}) {
  const Icon = account.type === 'bank' ? Building2 : Wallet;
  const label = account.name[locale] || account.name.uz;
  return (
    <li>
      <Link href={`/finance?account=${account.accountId}`} className="dash-money-row-link">
        <span className="dash-todo-icon" aria-hidden><Icon size={16} /></span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)', fontWeight: 'var(--font-medium)', overflowWrap: 'anywhere' }}>
            {label}
          </div>
          {(account.periodIn > 0 || account.periodOut > 0) && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 2 }}>
              {account.periodIn > 0 && (
                <span className="dash-money-flow" data-dir="in" title={inLabel}>
                  <ArrowUpRight size={12} aria-hidden />
                  +{formatDashboardMoney(account.periodIn, account.currency)}
                </span>
              )}
              {account.periodOut > 0 && (
                <span className="dash-money-flow" data-dir="out" title={outLabel}>
                  <ArrowDownRight size={12} aria-hidden />
                  −{formatDashboardMoney(account.periodOut, account.currency)}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="tabular-nums" style={{ fontWeight: 'var(--font-bold)', textAlign: 'right', whiteSpace: 'nowrap', color: 'var(--color-text-primary)' }}>
          {formatDashboardMoney(account.balance, account.currency)}
        </div>
      </Link>
    </li>
  );
}

// ─── Dashboard Page (TZ v1.2) ────────────────────────────────────

const PERIODS: DashboardPeriod[] = ['today', 'yesterday', 'this_week', 'this_month', 'last_month', 'custom'];

export default function DashboardPage() {
  const tMsg = useTranslations('screens.page');
  const locale = useLocale() as 'uz' | 'ru';
  const t = useTranslations('dashboard');
  const td = useTranslations('rd.dash');

  const [period, setPeriod] = usePersistentState<DashboardPeriod>('dashboard.period', 'this_month');
  const [customFrom, setCustomFrom] = usePersistentState<string>('dashboard.customFrom', '');
  const [customTo, setCustomTo] = usePersistentState<string>('dashboard.customTo', '');
  const [showEmptyAccounts, setShowEmptyAccounts] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [liveMsg, setLiveMsg] = useState('');
  const prevGeneratedAt = useRef<string | null>(null);
  const prevSnapshot = useRef<Record<string, string> | null>(null);
  const [pulsedKpis, setPulsedKpis] = useState<Set<string>>(new Set());

  const periodRange = useMemo(() => {
    if (period === 'custom' && customFrom && customTo) {
      return customFrom <= customTo
        ? { from: customFrom, to: customTo }
        : { from: customTo, to: customFrom };
    }
    const { date_from, date_to } = quickPeriodRange(period === 'custom' ? 'this_month' : period);
    return { from: date_from, to: date_to };
  }, [period, customFrom, customTo]);

  const summaryUrl = useMemo(() => {
    const qs = new URLSearchParams({ from: periodRange.from, to: periodRange.to });
    if (refreshTick > 0) qs.set('fresh', String(refreshTick));
    return `/dashboard/summary?${qs.toString()}`;
  }, [periodRange, refreshTick]);

  const query = useApiQuery<DashboardSummaryResponse>(summaryUrl, {
    keepPrevious: true,
    refetchInterval: 60_000,
  });

  const data = query.data ?? null;
  const loading = query.isFetching;
  const initialPending = !data && query.isPending;

  useEffect(() => {
    if (!data?.generatedAt) return;
    const snap: Record<string, string> = {
      money: JSON.stringify(data.widgets.money?.status === 'ok' ? data.widgets.money.data.totalsByCurrency : null),
      sales: JSON.stringify(data.widgets.sales?.status === 'ok' ? data.widgets.sales.data.byCurrency : null),
      profit: JSON.stringify(data.widgets.profit?.status === 'ok' ? data.widgets.profit.data.byCurrency : null),
      debts: JSON.stringify(data.widgets.debts?.status === 'ok' ? data.widgets.debts.data : null),
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (prevGeneratedAt.current && data.generatedAt !== prevGeneratedAt.current) {
      setLiveMsg(td('refreshedLive'));
      if (prevSnapshot.current) {
        const changed = (['money', 'sales', 'profit', 'debts'] as const).filter(
          (k) => prevSnapshot.current?.[k] !== snap[k],
        );
        if (changed.length > 0) {
          setPulsedKpis(new Set(changed));
          const names = changed
            .map((k) =>
              k === 'money' ? td('moneyCard') : k === 'sales' ? td('salesCard') : k === 'profit' ? td('profitCard') : td('debtsCard'),
            )
            .join(', ');
          toast.info(`${td('refreshedLive')}: ${names}`);
          timer = setTimeout(() => setPulsedKpis(new Set()), 2000);
        }
      }
    }
    prevGeneratedAt.current = data.generatedAt;
    prevSnapshot.current = snap;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [data, td]);

  const handleRefresh = () => {
    setRefreshTick((n) => n + 1);
  };

  const periodLabels: Record<DashboardPeriod, string> = {
    today: tMsg('bugun'),
    yesterday: tMsg('kecha'),
    this_week: tMsg('buHafta'),
    last_week: tMsg('otganHafta'),
    this_month: tMsg('buOy'),
    last_month: tMsg('otganOy'),
    this_quarter: tMsg('buKvartal'),
    this_year: tMsg('buYil'),
    custom: td('customPeriod'),
  };

  const activePeriodLabel =
    period === 'custom' && customFrom && customTo
      ? `${dayTick(periodRange.from)} – ${dayTick(periodRange.to)}`
      : periodLabels[period];

  const widgets = data?.widgets;
  const qa = data?.permissions.quickActions;

  const kpiCount = initialPending
    ? 4
    : [widgets?.money, widgets?.sales, widgets?.profit, widgets?.debts].filter((w) => w !== null && w !== undefined).length;

  const quickActions = [
    qa?.newSale && { href: '/sales/new', label: t('qaNewSale'), Icon: ShoppingCart, primary: true },
    qa?.newReceipt && { href: '/purchases/new', label: t('qaNewReceipt'), Icon: PackagePlus, primary: false },
    qa?.newReceipt && { href: '/purchases/import', label: t('qaImportReceipt'), Icon: FileSpreadsheet, primary: false },
    qa?.moneyInOut && { href: '/finance', label: t('qaPayment'), Icon: CreditCard, primary: false },
    qa?.newExpense && { href: SALES_EXPENSE_HREF, label: t('qaNewExpense'), Icon: Receipt, primary: false },
  ].filter(Boolean) as Array<{ href: string; label: string; Icon: React.ElementType; primary: boolean }>;

  // Group accounts for «Pul qayerda»
  const moneyData = widgets?.money?.status === 'ok' ? widgets.money.data : null;
  const { accountGroups, emptyAccounts } = useMemo(() => {
    const accounts = moneyData?.accounts ?? [];
    const groups = new Map<string, DashboardSummaryAccount[]>();
    const empty: DashboardSummaryAccount[] = [];
    for (const acc of accounts) {
      if (acc.balance === 0 && acc.periodIn === 0 && acc.periodOut === 0) {
        empty.push(acc);
        continue;
      }
      const list = groups.get(acc.currency) ?? [];
      list.push(acc);
      groups.set(acc.currency, list);
    }
    return { accountGroups: Array.from(groups.entries()), emptyAccounts: empty };
  }, [moneyData]);

  const attentionData = widgets?.attention?.status === 'ok' ? widgets.attention.data : null;
  const attentionClear = Boolean(attentionData && attentionData.items.length === 0);
  const hasAttention = widgets?.attention !== null && widgets?.attention !== undefined;
  const hasMoneyPanel = widgets?.money !== null && widgets?.money !== undefined;
  const hasDynamics = widgets?.dynamics !== null && widgets?.dynamics !== undefined;
  const hasTopProducts = widgets?.topProducts !== null && widgets?.topProducts !== undefined;
  const topProducts = widgets?.topProducts?.status === 'ok' ? widgets.topProducts.data : [];
  const topProductMaxRevenue = topProducts[0]?.totalRevenue ?? 0;
  const hasRecent = widgets?.recentActivity !== null && widgets?.recentActivity !== undefined;

  const updatedLabel = data?.generatedAt ? formatUpdatedTime(data.generatedAt) : '';
  const headerDate = formatHeaderDate(new Date(), locale);

  const approxUzsTitle = (amount: number, currency: string): string => {
    const exact = formatDashboardMoney(amount, currency);
    if (
      currency !== 'USD' ||
      !data?.showUzsEquivalentTooltip ||
      !data?.latestUsdRate ||
      data.latestUsdRate <= 0
    ) {
      return exact;
    }
    const approx = formatDashboardMoney(amount * data.latestUsdRate, 'UZS');
    const rateInfo = data.rateDate ? ` (${data.rateDate})` : '';
    return `${exact} · ≈ ${approx}${rateInfo}`;
  };

  return (
    <div className="rd-page animate-fade-in">
      <div className="sr-only" aria-live="polite">{liveMsg}</div>

      {/* 4.1 Header */}
      <PageHeader
        title={tMsg('boshSahifa')}
        subtitle={td('headerSubtitle', { date: headerDate })}
        actions={
          <div className="dash-header-tools">
            <div className="dash-period-select">
              <Select
                size="sm"
                placeholder={td('period')}
                options={PERIODS.map((p) => ({
                  value: p,
                  label: periodLabels[p],
                  icon: <Calendar size={14} aria-hidden />,
                }))}
                value={period}
                onChange={(v) => setPeriod(v as DashboardPeriod)}
              />
            </div>
            {period === 'custom' && (
              <DateRangePicker
                label={td('period')}
                value={customPeriod(customFrom || periodRange.from, customTo || periodRange.to)}
                onChange={(val) => {
                  const r = parseFilterPeriodRange(val);
                  setCustomFrom(r.from);
                  setCustomTo(r.to);
                }}
              />
            )}
            <Button variant="ghost" size="sm" onClick={handleRefresh} disabled={loading} aria-label={tMsg('yangilash')}>
              <RefreshCw size={16} aria-hidden className={loading ? 'app-spinner' : undefined} />
              <span className="app-header-hide-sm">{tMsg('yangilash')}</span>
            </Button>
            {updatedLabel && (
              <span className="dash-updated">{td('updatedAt', { time: updatedLabel })}</span>
            )}
          </div>
        }
      />

      {/* Full query failure banner */}
      {query.isError && !data && (
        <section className="rd-table-card dash-panel">
          <WidgetError onRetry={handleRefresh} label={td('widgetError')} retryLabel={td('retry')} />
        </section>
      )}

      {/* 4.2 Top 4 KPI Cards (equal-height, clickable, currency segregated) */}
      {kpiCount > 0 && (
        <section className="dash-kpi-grid" data-cols={Math.max(1, kpiCount)} aria-label={td('resultsTitle')}>
          {/* 1. Pul */}
          {(initialPending || widgets?.money) && (
            <KpiCard
              kpiKey="money"
              title={td('moneyCard')}
              timeBadge={td('todayState')}
              href="/finance"
              ariaLabel={`${td('moneyCard')}, ${td('todayState')}`}
              tooltipText={td('tipMoney')}
              loading={initialPending}
              error={widgets?.money?.status === 'error'}
              pulse={pulsedKpis.has('money')}
              onRetry={handleRefresh}
              errorLabel={td('widgetError')}
              retryLabel={td('retry')}
            >
              {moneyData && moneyData.totalsByCurrency.length > 0 ? (
                <>
                  <div className="dash-kpi-values">
                    {moneyData.totalsByCurrency.map((row) => (
                      <div key={row.currency} className="dash-kpi-row">
                        <span className="dash-kpi-amount" title={approxUzsTitle(row.amount, row.currency)}>
                          {formatCompactDashboardMoney(row.amount, row.currency, locale)}
                        </span>
                        {(row.periodIn > 0 || row.periodOut > 0) && (
                          <span className="dash-kpi-sub">
                            {row.periodIn > 0 && (
                              <span className="dash-money-flow" data-dir="in">
                                +{formatCompactDashboardMoney(row.periodIn, row.currency, locale)}
                              </span>
                            )}
                            {row.periodOut > 0 && (
                              <span className="dash-money-flow" data-dir="out">
                                −{formatCompactDashboardMoney(row.periodOut, row.currency, locale)}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="dash-kpi-foot">
                    <span>
                      {td('cashLabel')}: {moneyData.accounts.filter((a) => a.type === 'cash').length} · {td('bankLabel')}: {moneyData.accounts.filter((a) => a.type === 'bank').length}
                    </span>
                  </div>
                </>
              ) : (
                <span className="dash-kpi-empty">{td('noAccounts')}</span>
              )}
            </KpiCard>
          )}

          {/* 2. Sotuv */}
          {(initialPending || widgets?.sales) && (
            <KpiCard
              kpiKey="sales"
              title={td('salesCard')}
              timeBadge={activePeriodLabel}
              href={`/sales?period=${periodRange.from}_${periodRange.to}`}
              ariaLabel={`${td('salesCard')}, ${activePeriodLabel}`}
              tooltipText={td('tipSales')}
              loading={initialPending}
              error={widgets?.sales?.status === 'error'}
              pulse={pulsedKpis.has('sales')}
              onRetry={handleRefresh}
              errorLabel={td('widgetError')}
              retryLabel={td('retry')}
            >
              {widgets?.sales?.status === 'ok' && widgets.sales.data.byCurrency.length > 0 ? (
                <div className="dash-kpi-values">
                  {widgets.sales.data.byCurrency.map((row) => (
                    <div key={row.currency} className="dash-kpi-row">
                      <span className="dash-kpi-amount" title={formatDashboardMoney(row.amount, row.currency)}>
                        {formatCompactDashboardMoney(row.amount, row.currency, locale)}
                      </span>
                      <span className="dash-kpi-sub">
                        <DeltaChip current={row.amount} previous={row.prevAmount} label={td('vsPrevPeriod')} />
                        <span>{td('salesDocs', { count: row.docCount })}</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="dash-kpi-empty">{td('noSalesInPeriod')}</span>
              )}
            </KpiCard>
          )}

          {/* 3. Foyda */}
          {(initialPending || widgets?.profit) && (
            <KpiCard
              kpiKey="profit"
              title={td('profitCard')}
              timeBadge={activePeriodLabel}
              href="/accounting/reports"
              ariaLabel={`${td('profitCard')}, ${activePeriodLabel}`}
              tooltipText={td('tipProfit')}
              loading={initialPending}
              error={widgets?.profit?.status === 'error'}
              pulse={pulsedKpis.has('profit')}
              onRetry={handleRefresh}
              errorLabel={td('widgetError')}
              retryLabel={td('retry')}
            >
              {widgets?.profit?.status === 'ok' && widgets.profit.data.byCurrency.length > 0 ? (
                <div className="dash-kpi-values">
                  {widgets.profit.data.byCurrency.map((row) => (
                    <div key={row.currency} className="dash-kpi-row">
                      <span
                        className="dash-kpi-amount"
                        data-negative={row.netProfit < 0 || undefined}
                        title={formatDashboardMoney(row.netProfit, row.currency)}
                      >
                        {formatCompactDashboardMoney(row.netProfit, row.currency, locale)}
                      </span>
                      <span className="dash-kpi-sub">
                        <DeltaChip current={row.netProfit} previous={row.prevNetProfit} label={td('vsPrevPeriod')} />
                        <span>{td('grossProfit')}: {formatCompactDashboardMoney(row.grossProfit, row.currency, locale)}</span>
                      </span>
                      {row.operatingExpense > 0 && (
                        <span className="dash-kpi-sub">
                          {td('expenseLabel')}: {formatCompactDashboardMoney(row.operatingExpense, row.currency, locale)}
                        </span>
                      )}
                      {row.costFxConverted && (
                        <span className="dash-kpi-fx">{td('fxConverted')}</span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="dash-kpi-empty">{td('noProfitInPeriod')}</span>
              )}
            </KpiCard>
          )}

          {/* 4. Qarzlar */}
          {(initialPending || widgets?.debts) && (
            <KpiCard
              kpiKey="debts"
              title={td('debtsCard')}
              timeBadge={td('todayState')}
              href="/counterparties"
              ariaLabel={`${td('debtsCard')}, ${td('todayState')}`}
              tooltipText={td('tipDebts')}
              loading={initialPending}
              error={widgets?.debts?.status === 'error'}
              pulse={pulsedKpis.has('debts')}
              onRetry={handleRefresh}
              errorLabel={td('widgetError')}
              retryLabel={td('retry')}
            >
              {widgets?.debts?.status === 'ok' && (
                <div className="dash-debts-split">
                  {widgets.debts.data.receivable.allowed && (
                    <div className="dash-debt-block">
                      <span className="dash-debt-block-label">
                        {td('owedToMe')} ({td('debtorsCount', { count: widgets.debts.data.receivable.count })})
                      </span>
                      {widgets.debts.data.receivable.byCurrency.length === 0 ? (
                        <span className="dash-kpi-sub">{td('noDebts')}</span>
                      ) : (
                        widgets.debts.data.receivable.byCurrency.map((row) => (
                          <span key={row.currency} className="dash-debt-amount" data-side="in" title={formatDashboardMoney(row.amount, row.currency)}>
                            {formatCompactDashboardMoney(row.amount, row.currency, locale)}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                  {widgets.debts.data.payable.allowed && (
                    <div className="dash-debt-block">
                      <span className="dash-debt-block-label">
                        {td('iOwe')} ({td('debtorsCount', { count: widgets.debts.data.payable.count })})
                      </span>
                      {widgets.debts.data.payable.byCurrency.length === 0 ? (
                        <span className="dash-kpi-sub">{td('noDebts')}</span>
                      ) : (
                        widgets.debts.data.payable.byCurrency.map((row) => (
                          <span key={row.currency} className="dash-debt-amount" data-side="out" title={formatDashboardMoney(row.amount, row.currency)}>
                            {formatCompactDashboardMoney(row.amount, row.currency, locale)}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </KpiCard>
          )}
        </section>
      )}

      {/* 8.5 Onboarding checklist for empty workspace */}
      {widgets?.onboarding?.status === 'ok' && widgets.onboarding.data.show && (
        <section className="dash-onboarding" aria-labelledby="dash-onboarding-title">
          <h2 id="dash-onboarding-title" className="dash-onboarding-title">{td('onboardingTitle')}</h2>
          <ol className="dash-onboarding-steps">
            {[
              { done: widgets.onboarding.data.steps.openingBalances, href: '/opening-balances', label: td('onboardingStep1') },
              { done: widgets.onboarding.data.steps.products, href: '/products', label: td('onboardingStep2') },
              { done: widgets.onboarding.data.steps.firstSale, href: '/sales/new', label: td('onboardingStep3') },
            ].map((step) => (
              <li key={step.href}>
                <Link href={step.href} className="dash-onboarding-step" data-done={step.done || undefined}>
                  {step.done ? <CheckCircle2 size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
                  <span>{step.label}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 4.3 Quick Actions */}
      {quickActions.length > 0 && (
        <nav aria-label={t('quickActions')} className="dash-quick-actions">
          {quickActions.map(({ href, label, Icon, primary }) => (
            <Link key={href} href={href} className={`dash-quick-action${primary ? ' is-primary' : ''}`}>
              <Icon size={18} aria-hidden />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      )}

      {/* 4.4 Two Equal-Height Columns: E'tibor talab qiladi + Pul qayerda */}
      {(initialPending || hasAttention || hasMoneyPanel) && (
        <div
          className="dash-split-grid"
          data-compact-left={attentionClear || undefined}
          data-single={!initialPending && (hasAttention !== hasMoneyPanel) ? 'true' : undefined}
        >
          {(initialPending || hasAttention) && (
            <section className="rd-table-card dash-panel" aria-labelledby="dash-attention">
              <div className="dash-panel-head">
                <h2 id="dash-attention" className="dash-panel-title">{td('attentionTitle')}</h2>
                {attentionData && attentionData.totalCount > attentionData.items.length && (
                  <Link href="/accounting" className="dash-card-link">
                    {td('showAllCount', { count: attentionData.totalCount })} <ArrowRight size={14} aria-hidden />
                  </Link>
                )}
              </div>
              {initialPending ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
                  {[0, 1, 2].map((i) => <Skeleton key={i} height={44} />)}
                </div>
              ) : widgets?.attention?.status === 'error' ? (
                <WidgetError onRetry={handleRefresh} label={td('widgetError')} retryLabel={td('retry')} />
              ) : attentionClear ? (
                <div className="dash-all-clear-compact" role="status">
                  <CheckCircle2 size={18} aria-hidden />
                  <span>{td('allClear')}</span>
                </div>
              ) : (
                <ul className="dash-todo-list">
                  {(attentionData?.items ?? []).map((item) => {
                    const { Icon, text } = attentionMeta(item, td);
                    return (
                      <li key={item.id} className={`dash-todo rd-tone-${item.severity}`}>
                        <span className="dash-todo-icon" aria-hidden><Icon size={18} /></span>
                        <div className="dash-todo-text">
                          <div className="dash-todo-title">{text}</div>
                          {item.amountsByCurrency && item.amountsByCurrency.length > 0 && (
                            <div className="dash-todo-hint tabular-nums">
                              {item.amountsByCurrency.map((a) => formatDashboardMoney(a.amount, a.currency)).join(' · ')}
                            </div>
                          )}
                        </div>
                        <Link href={item.href} className="rd-next-btn">
                          {td('actView')} <ArrowRight size={14} aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {(initialPending || hasMoneyPanel) && (
            <section className="rd-table-card dash-panel" aria-labelledby="dash-money">
              <div className="dash-panel-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <h2 id="dash-money" className="dash-panel-title">{td('moneyTitle')}</h2>
                  <span className="dash-kpi-badge">{td('todayState')}</span>
                </div>
                <Link href="/finance" className="dash-card-link">{tMsg('barchasi')} <ArrowRight size={14} aria-hidden /></Link>
              </div>
              {moneyData && moneyData.totalsByCurrency.length > 0 && (
                <div className="dash-panel-totals">
                  {moneyData.totalsByCurrency.map((tRow) => formatDashboardMoney(tRow.amount, tRow.currency)).join(' · ')}
                </div>
              )}
              {initialPending ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
                  {[0, 1].map((i) => <Skeleton key={i} height={44} />)}
                </div>
              ) : widgets?.money?.status === 'error' ? (
                <WidgetError onRetry={handleRefresh} label={td('widgetError')} retryLabel={td('retry')} />
              ) : !moneyData || moneyData.accounts.length === 0 ? (
                <span className="dash-kpi-empty">{td('noAccounts')}</span>
              ) : (
                <>
                  {accountGroups.map(([currency, list]) => (
                    <div key={currency} className="dash-money-group">
                      <div className="dash-money-group-label">
                        {currency === 'USD' ? td('groupUsd') : currency === 'UZS' ? td('groupUzs') : currency}
                      </div>
                      <ul className="dash-money-list" style={{ marginTop: 0 }}>
                        {list.map((acc) => (
                          <AccountRow
                            key={acc.accountId}
                            account={acc}
                            locale={locale}
                            inLabel={td('periodIn')}
                            outLabel={td('periodOut')}
                          />
                        ))}
                      </ul>
                    </div>
                  ))}
                  {emptyAccounts.length > 0 && (
                    <div>
                      <button
                        type="button"
                        className="dash-empty-toggle"
                        aria-expanded={showEmptyAccounts}
                        onClick={() => setShowEmptyAccounts((v) => !v)}
                      >
                        {showEmptyAccounts ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                        {td('emptyAccountsToggle', { count: emptyAccounts.length })}
                      </button>
                      {showEmptyAccounts && (
                        <ul className="dash-money-list" style={{ marginTop: 0 }}>
                          {emptyAccounts.map((acc) => (
                            <AccountRow
                              key={acc.accountId}
                              account={acc}
                              locale={locale}
                              inLabel={td('periodIn')}
                              outLabel={td('periodOut')}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </>
              )}
              {(qa?.currencyExchange || qa?.transfer) && (
                <div className="dash-money-actions">
                  {qa.currencyExchange && (
                    <Link href="/finance?new=exchange" className="dash-money-btn">
                      <ArrowLeftRight size={14} aria-hidden />
                      {td('currencyExchange')}
                    </Link>
                  )}
                  {qa.transfer && (
                    <Link href="/finance?new=transfer" className="dash-money-btn">
                      <ArrowDownLeft size={14} aria-hidden />
                      {td('transferBtn')}
                    </Link>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Best-selling products of the chosen period (native sale currencies) */}
      {(initialPending || hasTopProducts) && (
        <section className="rd-table-card dash-panel" aria-labelledby="dash-top-products">
          <div className="dash-panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <h2 id="dash-top-products" className="dash-panel-title">{td('topProductsTitle')}</h2>
              <span className="dash-kpi-badge">{activePeriodLabel}</span>
            </div>
            <Link href="/analytics" className="dash-card-link">
              {td('allAnalytics')} <ArrowRight size={14} aria-hidden />
            </Link>
          </div>
          <p className="dash-panel-hint">{td('topProductsHint')}</p>
          {initialPending ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
              {[0, 1, 2].map((i) => <Skeleton key={i} height={40} />)}
            </div>
          ) : widgets?.topProducts?.status === 'error' ? (
            <WidgetError onRetry={handleRefresh} label={td('widgetError')} retryLabel={td('retry')} />
          ) : topProducts.length === 0 ? (
            <div className="dash-kpi-empty" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <Package size={16} aria-hidden />
              <span>{td('noTopProducts')}</span>
            </div>
          ) : (
            <ol className="dash-top-list">
              {topProducts.map((p, idx) => {
                const revenueRows =
                  p.revenueByCurrency && p.revenueByCurrency.length > 0
                    ? p.revenueByCurrency
                    : [{ currency: p.currency, amount: p.totalRevenue }];
                const hasForeign = revenueRows.some((r) => r.currency !== 'UZS');
                const title =
                  hasForeign && data?.showUzsEquivalentTooltip
                    ? `≈ ${formatDashboardMoney(p.totalRevenue, 'UZS')}`
                    : undefined;
                return (
                  <li key={p.productId}>
                    <span className="dash-top-rank tabular-nums" aria-hidden>{idx + 1}</span>
                    <div className="dash-top-main">
                      <div className="dash-top-name">{p.productName[locale] || p.productName.uz || p.productName.ru}</div>
                      <div className="rd-sub tabular-nums">
                        {p.sku ? `${p.sku} · ` : ''}{formatQuantity(p.totalQuantity)} {unitLabel(p.unitOfMeasure, locale)}
                      </div>
                      <div className="dash-top-bar" aria-hidden>
                        <span style={{ width: `${topProductMaxRevenue > 0 ? Math.max(2, (p.totalRevenue / topProductMaxRevenue) * 100) : 0}%` }} />
                      </div>
                    </div>
                    <div className="tabular-nums dash-top-amount" title={title}>
                      {revenueRows.map((row) => (
                        <div key={row.currency}>{formatDashboardMoney(row.amount, row.currency)}</div>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {/* 4.5 Bottom Row: Dynamics + Recent Activity */}
      {(initialPending || hasDynamics || hasRecent) && (
        <div
          className="dash-bottom-v2"
          data-single={!initialPending && (hasDynamics !== hasRecent) ? 'true' : undefined}
        >
          {(initialPending || hasDynamics) && (
            <section className="rd-table-card dash-panel" aria-labelledby="dash-dynamics">
              <div className="dash-panel-head" style={{ marginBottom: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <h2 id="dash-dynamics" className="dash-panel-title">{td('dynamicsTitle')}</h2>
                  <span className="dash-kpi-badge">{activePeriodLabel}</span>
                </div>
              </div>
              {initialPending ? (
                <Skeleton height={230} />
              ) : widgets?.dynamics ? (
                <DynamicsChart
                  widget={widgets.dynamics}
                  from={periodRange.from}
                  to={periodRange.to}
                  onRetry={handleRefresh}
                />
              ) : null}
            </section>
          )}

          {(initialPending || hasRecent) && (
            <section className="rd-table-card dash-panel" aria-labelledby="dash-recent">
              <div className="dash-panel-head">
                <h2 id="dash-recent" className="dash-panel-title">{td('recentTitle')}</h2>
                <Link href="/accounting/journal" className="dash-card-link">
                  {td('seeAll')} <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
              {initialPending ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
                  {[0, 1, 2].map((i) => <Skeleton key={i} height={40} />)}
                </div>
              ) : widgets?.recentActivity?.status === 'error' ? (
                <WidgetError onRetry={handleRefresh} label={td('widgetError')} retryLabel={td('retry')} />
              ) : (widgets?.recentActivity?.data.length ?? 0) === 0 ? (
                <span className="dash-kpi-empty">{td('noRecentActivity')}</span>
              ) : (
                <ul className="dash-activity-list">
                  {widgets?.recentActivity?.data.map((item) => (
                    <li key={item.id} className="dash-activity-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="dash-activity-desc">{item.description}</div>
                        <div className="dash-activity-meta">{formatDate(item.entryDate, locale)} · {item.entryNumber}</div>
                      </div>
                      <span className="dash-activity-amount">
                        {formatDashboardMoney(item.amount, item.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
