'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeftRight, Download, Plus, Printer, RefreshCw, Undo2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { formatDate, errorMessage, getLocalizedName } from '@/lib/utils';
import { formatDashboardMoney } from '@/lib/dashboard-format';
import { buildPrintHtml, buildXlsx, safeFileName, type ReportDoc } from '@/lib/accounting-export';
import { periodRange } from '@/lib/list-filters';
import { DateRangePicker } from '@/components/ui/filters';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/context/ToastContext';
import type {
  CashAccount,
  CurrencyExchangeRecord,
  ExchangeRateRecord,
  ExchangeRateSource,
} from '@shared/types';

export function CurrencyExchangeTab({ accounts }: { accounts: CashAccount[] }) {
  const tf = useTranslations('rd.finance');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();
  const invalidateApi = useInvalidateApi();

  const [period, setPeriod] = useState('this_month');
  const { from, to } = periodRange(period);
  const listEndpoint = useMemo(() => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const q = qs.toString();
    return q ? `/finance/exchanges?${q}` : '/finance/exchanges';
  }, [from, to]);

  const exchangesQuery = useApiQuery<CurrencyExchangeRecord[]>(listEndpoint);
  const ratesQuery = useApiQuery<ExchangeRateRecord[]>('/finance/exchange-rates?currency=USD');
  const exchanges = exchangesQuery.data ?? [];
  const latestCbuRate = (ratesQuery.data ?? []).find((r) => r.source === 'CBU') ?? ratesQuery.data?.[0];

  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncingCbu, setSyncingCbu] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [fromAmount, setFromAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  const [rate, setRate] = useState('');
  const [rateSource, setRateSource] = useState<ExchangeRateSource>('CBU');
  const [feeAmount, setFeeAmount] = useState('');
  const [comment, setComment] = useState('');

  // Pre-fill rate with latest stored CBU rate when the modal opens (TZ 14.3).
  useEffect(() => {
    if (open && !rate && latestCbuRate) {
      setRate(String(latestCbuRate.rate));
      setRateSource(latestCbuRate.source);
    }
  }, [open, rate, latestCbuRate]);

  const fromAccount = accounts.find((a) => a.id === fromAccountId);
  const targetOptions = useMemo(
    () =>
      accounts.filter((a) =>
        fromAccount ? a.currency !== fromAccount.currency && a.id !== fromAccount.id : true,
      ),
    [accounts, fromAccount],
  );
  const toAccount = accounts.find((a) => a.id === toAccountId);

  const recalcFromRate = (srcAmtStr: string, rateStr: string, srcCurr?: string, dstCurr?: string) => {
    const src = Number(srcAmtStr);
    const r = Number(rateStr);
    if (!Number.isFinite(src) || src <= 0 || !Number.isFinite(r) || r <= 0 || !srcCurr || !dstCurr) return '';
    const computed = dstCurr === 'UZS' ? src * r : srcCurr === 'UZS' ? src / r : src * r;
    return String(Math.round(computed * 100) / 100);
  };

  const recalcRateFromAmounts = (srcAmtStr: string, dstAmtStr: string, srcCurr?: string, dstCurr?: string) => {
    const src = Number(srcAmtStr);
    const dst = Number(dstAmtStr);
    if (!Number.isFinite(src) || src <= 0 || !Number.isFinite(dst) || dst <= 0 || !srcCurr || !dstCurr) return '';
    const r = dstCurr === 'UZS' ? dst / src : srcCurr === 'UZS' ? src / dst : dst / src;
    return String(Math.round(r * 10000) / 10000);
  };

  const resetForm = () => {
    setFromAccountId('');
    setToAccountId('');
    setFromAmount('');
    setToAmount('');
    setRate('');
    setRateSource('CBU');
    setFeeAmount('');
    setComment('');
  };

  const handleSyncCbu = async () => {
    setSyncingCbu(true);
    try {
      const synced = await apiFetch<ExchangeRateRecord>('/finance/exchange-rates/sync-cbu?currency=USD', {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
      });
      await invalidateApi('/finance/exchange-rates');
      if (open) {
        setRate(String(synced.rate));
        setRateSource('CBU');
        if (fromAmount) {
          setToAmount(recalcFromRate(fromAmount, String(synced.rate), fromAccount?.currency, toAccount?.currency));
        }
      }
      toast.success(`1 USD = ${synced.rate} UZS (${synced.date})`);
    } catch (err) {
      toast.error(errorMessage(err) ?? (err instanceof Error ? err.message : tf('exchangeTitle')));
    } finally {
      setSyncingCbu(false);
    }
  };

  const buildReportDoc = (): ReportDoc => ({
    title: tf('exchangeTitle'),
    company: company?.name ? getLocalizedName(company.name, locale) : undefined,
    meta: [from && to ? `${from} – ${to}` : from || to || ''].filter(Boolean),
    landscape: true,
    columns: [
      { label: tf('exchangeDate'), width: 14 },
      { label: tf('exchangeDoc'), width: 16 },
      { label: tf('exchangeDirection'), width: 28 },
      { label: tf('exchangeFromAmount'), numeric: true, width: 16 },
      { label: tf('exchangeToAmount'), numeric: true, width: 16 },
      { label: tf('exchangeRate'), numeric: true, width: 14 },
      { label: tf('exchangeFee'), numeric: true, width: 14 },
      { label: tf('exchangeResponsible'), width: 20 },
      { label: tf('exchangeStatus'), width: 14 },
    ],
    rows: exchanges.map((ex) => {
      const fromName = ex.fromAccount?.name?.[locale] ?? ex.fromAccountId;
      const toName = ex.toAccount?.name?.[locale] ?? ex.toAccountId;
      return {
        cells: [
          formatDate(ex.date, locale),
          ex.docNumber,
          `${fromName} → ${toName}`,
          ex.fromAmount,
          ex.toAmount,
          ex.rate,
          ex.feeAmount ?? 0,
          ex.responsibleName ?? '—',
          ex.status === 'CANCELLED' ? tf('statusCancelled') : tf('statusPosted'),
        ],
      };
    }),
  });

  const handleExportExcel = async () => {
    const buffer = await buildXlsx(buildReportDoc());
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFileName(`konvertatsiya-${from || 'all'}-${to || 'all'}`)}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const html = buildPrintHtml(buildReportDoc(), locale);
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromAccountId || !toAccountId || !fromAmount) return;
    setSubmitting(true);
    try {
      await apiFetch('/finance/exchanges', {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        body: JSON.stringify({
          fromAccountId,
          toAccountId,
          fromAmount: Number(fromAmount),
          ...(toAmount ? { toAmount: Number(toAmount) } : {}),
          ...(rate ? { rate: Number(rate) } : {}),
          rateSource,
          ...(feeAmount && Number(feeAmount) > 0 ? { feeAmount: Number(feeAmount), feeCurrency: fromAccount?.currency } : {}),
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        }),
      });
      toast.success(tf('exchangeCreated'));
      setOpen(false);
      resetForm();
      await Promise.all([
        invalidateApi('/finance'),
        invalidateApi('/dashboard'),
      ]);
    } catch (err) {
      toast.error(errorMessage(err) ?? (err instanceof Error ? err.message : tf('exchangeTitle')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    try {
      await apiFetch(`/finance/exchanges/${id}/cancel`, {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
      });
      toast.success(tf('exchangeCancelled'));
      await Promise.all([
        invalidateApi('/finance'),
        invalidateApi('/dashboard'),
      ]);
    } catch (err) {
      toast.error(errorMessage(err) ?? (err instanceof Error ? err.message : tf('exchangeTitle')));
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <Card style={{ padding: 'var(--space-5)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <h2 className="dash-panel-title">{tf('exchangeTitle')}</h2>
          <DateRangePicker value={period} onChange={setPeriod} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button variant="ghost" size="sm" onClick={() => void handleSyncCbu()} disabled={syncingCbu}>
            <RefreshCw size={14} aria-hidden className={syncingCbu ? 'app-spinner' : undefined} />
            {tf('syncCbu')}
          </Button>
          {exchanges.length > 0 && (
            <>
              <Button variant="ghost" size="sm" onClick={() => void handleExportExcel()}>
                <Download size={14} aria-hidden />
                Excel
              </Button>
              <Button variant="ghost" size="sm" onClick={handleExportPdf}>
                <Printer size={14} aria-hidden />
                PDF
              </Button>
            </>
          )}
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden />
            {tf('exchangeNew')}
          </Button>
        </div>
      </div>

      {exchanges.length === 0 ? (
        <EmptyState compact icon={ArrowLeftRight} title={tf('exchangeEmpty')} />
      ) : (
        <div style={{ overflowX: 'auto' }} role="region" tabIndex={0} aria-label={tf('exchangeTitle')}>
          <table className="rd-mini-table">
            <thead>
              <tr>
                <th scope="col">{tf('exchangeDate')}</th>
                <th scope="col">{tf('exchangeDoc')}</th>
                <th scope="col">{tf('exchangeDirection')}</th>
                <th scope="col" style={{ textAlign: 'right' }}>{tf('exchangeRate')}</th>
                <th scope="col" style={{ textAlign: 'right' }}>{tf('exchangeFee')}</th>
                <th scope="col">{tf('exchangeResponsible')}</th>
                <th scope="col">{tf('exchangeStatus')}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {exchanges.map((ex) => {
                const fromName = ex.fromAccount?.name?.[locale] ?? ex.fromAccountId;
                const toName = ex.toAccount?.name?.[locale] ?? ex.toAccountId;
                const fromCurr = ex.fromAccount?.currency ?? '';
                const toCurr = ex.toAccount?.currency ?? '';
                const isCancelled = ex.status === 'CANCELLED';
                return (
                  <tr key={ex.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(ex.date, locale)}</td>
                    <td className="tabular-nums" style={{ fontWeight: 'var(--font-medium)' }}>{ex.docNumber}</td>
                    <td>
                      <div style={{ fontWeight: 'var(--font-medium)' }}>{fromName} → {toName}</div>
                      <div className="rd-sub tabular-nums">
                        {fromCurr ? formatDashboardMoney(ex.fromAmount, fromCurr) : ex.fromAmount}
                        {' → '}
                        {toCurr ? formatDashboardMoney(ex.toAmount, toCurr) : ex.toAmount}
                      </div>
                    </td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>
                      {ex.rate} <span className="rd-sub">({ex.rateSource})</span>
                    </td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>
                      {ex.feeAmount && ex.feeCurrency ? formatDashboardMoney(ex.feeAmount, ex.feeCurrency) : '—'}
                    </td>
                    <td>{ex.responsibleName ?? '—'}</td>
                    <td>
                      <Badge variant={isCancelled ? 'error' : 'success'}>
                        {isCancelled ? tf('statusCancelled') : tf('statusPosted')}
                      </Badge>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {!isCancelled && !ex.reversedOfId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={cancellingId === ex.id}
                          onClick={() => void handleCancel(ex.id)}
                          aria-label={tf('exchangeCancel')}
                        >
                          <Undo2 size={14} aria-hidden />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={open} onClose={() => setOpen(false)} title={tf('exchangeNew')}>
        <form onSubmit={(e) => void handleCreate(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Select
            label={tf('exchangeFromAccount')}
            value={fromAccountId}
            onChange={(val) => {
              setFromAccountId(val);
              const nextFrom = accounts.find((a) => a.id === val);
              if (nextFrom && toAccount && toAccount.currency === nextFrom.currency) {
                setToAccountId('');
              }
            }}
            options={accounts.map((a) => ({
              value: a.id,
              label: `${a.name[locale]} (${formatDashboardMoney(Number(a.balance), a.currency)})`,
            }))}
          />
          <Select
            label={tf('exchangeToAccount')}
            value={toAccountId}
            onChange={setToAccountId}
            options={targetOptions.map((a) => ({
              value: a.id,
              label: `${a.name[locale]} (${a.currency})`,
            }))}
          />
          <Input
            label={fromAccount ? `${tf('exchangeFromAmount')} (${fromAccount.currency})` : tf('exchangeFromAmount')}
            type="number"
            step="0.01"
            min="0.01"
            required
            value={fromAmount}
            onChange={(e) => {
              const v = e.target.value;
              setFromAmount(v);
              if (rate) {
                setToAmount(recalcFromRate(v, rate, fromAccount?.currency, toAccount?.currency));
              }
            }}
          />
          <Input
            label={latestCbuRate ? `${tf('exchangeRate')} (${latestCbuRate.source}: ${latestCbuRate.date})` : tf('exchangeRate')}
            type="number"
            step="0.0001"
            min="0.0001"
            value={rate}
            onChange={(e) => {
              const v = e.target.value;
              setRate(v);
              if (fromAmount) {
                setToAmount(recalcFromRate(fromAmount, v, fromAccount?.currency, toAccount?.currency));
              }
            }}
          />
          <Input
            label={toAccount ? `${tf('exchangeToAmount')} (${toAccount.currency})` : tf('exchangeToAmount')}
            type="number"
            step="0.01"
            min="0.01"
            value={toAmount}
            onChange={(e) => {
              const v = e.target.value;
              setToAmount(v);
              if (fromAmount) {
                setRate(recalcRateFromAmounts(fromAmount, v, fromAccount?.currency, toAccount?.currency));
              }
            }}
          />
          <Select
            label={tf('exchangeRateSource')}
            value={rateSource}
            onChange={(v) => setRateSource(v as ExchangeRateSource)}
            options={[
              { value: 'CBU', label: 'Markaziy bank (CBU)' },
              { value: 'BANK', label: 'Bank' },
              { value: 'MANUAL', label: 'Qo‘lda' },
            ]}
          />
          <Input
            label={fromAccount ? `${tf('exchangeFee')} (${fromAccount.currency})` : tf('exchangeFee')}
            type="number"
            step="0.01"
            min="0"
            value={feeAmount}
            onChange={(e) => setFeeAmount(e.target.value)}
          />
          <Input
            label={tf('exchangeComment')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{tf('exchangeClose')}</Button>
            <Button type="submit" disabled={submitting || !fromAccountId || !toAccountId || !fromAmount}>
              {tf('exchangeSave')}
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
