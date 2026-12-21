'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { formatDashboardMoney } from '@/lib/dashboard-format';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import type {
  DashboardDebtsSummary,
  DashboardMoneySummary,
  DashboardProfitSummary,
} from '@shared/types';

interface CurrencySummaryResponse {
  period: { from: string; to: string };
  money: DashboardMoneySummary;
  profit: DashboardProfitSummary;
  debts: DashboardDebtsSummary;
}

/**
 * «Valyuta bo'yicha» panel on Buxgalteriya overview (TZ v1.2 sections 3.1, 3.4, 15).
 * Reads `/accounting/reports/by-currency`, which uses the exact same shared
 * aggregates as Bosh sahifa so Pul, Foyda and Qarzlar always agree per currency.
 */
export function ByCurrencyPanel({ periodQuery }: { periodQuery: string }) {
  const locale = useLocale() as 'uz' | 'ru';
  const td = useTranslations('rd.dash');
  const tfin = useTranslations('rd.finance');
  const q = useApiQuery<CurrencySummaryResponse>(
    `/accounting/reports/by-currency?${periodQuery}`,
    { keepPrevious: true },
  );

  if (q.isError) return null;
  if (q.isPending || !q.data) {
    return (
      <Card>
        <Skeleton height={88} />
      </Card>
    );
  }

  const { money, profit, debts } = q.data;
  if (!money?.totalsByCurrency || !profit?.byCurrency || !debts?.receivable || !debts?.payable) {
    return null;
  }
  const hasAny =
    money.totalsByCurrency.length > 0 ||
    profit.byCurrency.length > 0 ||
    debts.receivable.byCurrency.length > 0 ||
    debts.payable.byCurrency.length > 0;
  if (!hasAny) return null;

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-3)' }}>
        <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>
          {tfin('byCurrencyTitle')}
        </h2>
        <span className="dash-kpi-badge">{locale === 'ru' ? 'по валютам' : 'valyuta bo‘yicha'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-3)' }}>
        <div className="stat-card">
          <span className="stat-label">{td('moneyCard')} · {td('todayState')}</span>
          {money.totalsByCurrency.length === 0 ? (
            <span className="dash-kpi-sub">0</span>
          ) : (
            money.totalsByCurrency.map((row) => (
              <span key={row.currency} className="stat-value" style={{ fontSize: 'var(--text-lg)' }}>
                {formatDashboardMoney(row.amount, row.currency)}
              </span>
            ))
          )}
        </div>

        <div className="stat-card">
          <span className="stat-label">{td('profitCard')}</span>
          {profit.byCurrency.length === 0 ? (
            <span className="dash-kpi-sub">{td('noProfitInPeriod')}</span>
          ) : (
            profit.byCurrency.map((row) => (
              <div key={row.currency} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span
                  className="stat-value"
                  data-negative={row.netProfit < 0 || undefined}
                  style={{ fontSize: 'var(--text-lg)' }}
                >
                  {formatDashboardMoney(row.netProfit, row.currency)}
                </span>
                {row.costFxConverted && <span className="dash-kpi-fx">{td('fxConverted')}</span>}
              </div>
            ))
          )}
        </div>

        <div className="stat-card">
          <span className="stat-label">{td('owedToMe')} · {td('todayState')}</span>
          {debts.receivable.byCurrency.length === 0 ? (
            <span className="dash-kpi-sub">{td('noDebts')}</span>
          ) : (
            debts.receivable.byCurrency.map((row) => (
              <span key={row.currency} className="stat-value" style={{ fontSize: 'var(--text-lg)', color: 'var(--color-success-700)' }}>
                {formatDashboardMoney(row.amount, row.currency)}
              </span>
            ))
          )}
        </div>

        <div className="stat-card">
          <span className="stat-label">{td('iOwe')} · {td('todayState')}</span>
          {debts.payable.byCurrency.length === 0 ? (
            <span className="dash-kpi-sub">{td('noDebts')}</span>
          ) : (
            debts.payable.byCurrency.map((row) => (
              <span key={row.currency} className="stat-value" style={{ fontSize: 'var(--text-lg)', color: 'var(--color-error-700)' }}>
                {formatDashboardMoney(row.amount, row.currency)}
              </span>
            ))
          )}
        </div>
      </div>
    </Card>
  );
}
