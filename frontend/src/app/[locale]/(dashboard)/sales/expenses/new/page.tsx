'use client';

import { useMemo, useState, FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { ArrowLeft, CheckCircle2, Save, AlertCircle } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { Checkbox } from '@/components/ui/Checkbox';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/context/ToastContext';
import { apiFetch, listOf, type ListResponse } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { CURRENCY_OPTIONS, errorMessage, formatCurrency, getLocalizedName, LEDGER_CURRENCY } from '@/lib/utils';
import { localIsoDate } from '@/lib/date-range';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import type { CashAccount, SalesExpense, SalesExpenseType, SalesInvoice } from '@shared/types';

interface CounterpartyItem {
  id: string;
  name: string;
}

const EXPENSE_TYPES: SalesExpenseType[] = [
  'DELIVERY',
  'LOADING',
  'COMMISSION',
  'MARKETING',
  'PACKAGING',
  'OTHER',
];

export default function NewSalesExpensePage() {
  const t = useTranslations('rd.salesExpenses');
  const locale = useLocale() as 'uz' | 'ru';
  const router = useRouter();
  const { token, company } = useAuth();
  const salesDefault = useSalesDefaultCurrency();

  const [docDate, setDocDate] = useState(localIsoDate(new Date()));
  const [expenseType, setExpenseType] = useState<SalesExpenseType>('DELIVERY');
  const [counterpartyId, setCounterpartyId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [pickedCurrency, setPickedCurrency] = useState<'UZS' | 'USD' | ''>('');
  const currency = pickedCurrency || (salesDefault === 'USD' ? 'USD' : 'UZS');
  const [exchangeRate, setExchangeRate] = useState('');
  const [vatRate, setVatRate] = useState('0');
  const [isPaid, setIsPaid] = useState(false);
  const [cashAccountId, setCashAccountId] = useState('');
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const counterpartiesQuery = useApiQuery<ListResponse<CounterpartyItem>>('/sales/counterparties');
  const invoicesQuery = useApiQuery<ListResponse<SalesInvoice>>('/sales/invoices?status=POSTED&limit=100');
  const accountsQuery = useApiQuery<CashAccount[]>('/finance/accounts');

  const counterparties = useMemo(() => (counterpartiesQuery.data ? listOf(counterpartiesQuery.data) : []), [counterpartiesQuery.data]);
  const invoices = useMemo(() => (invoicesQuery.data ? listOf(invoicesQuery.data) : []), [invoicesQuery.data]);
  const accounts = useMemo(
    () => (Array.isArray(accountsQuery.data) ? accountsQuery.data.filter((a) => a.currency === currency) : []),
    [accountsQuery.data, currency],
  );

  const numericAmount = Number(amount) || 0;
  const numericVatRate = Number(vatRate) || 0;
  const vatAmount = Math.round(((numericAmount * numericVatRate) / 100) * 100) / 100;
  const totalAmount = numericAmount + vatAmount;

  const save = async (postAfter: boolean) => {
    if (!token || !company) return;
    setError(null);
    if (!(numericAmount > 0)) {
      setError(t('errAmount'));
      return;
    }
    if (currency === 'USD' && !(Number(exchangeRate) > 0)) {
      setError(t('errRate'));
      return;
    }
    if (isPaid && !cashAccountId) {
      setError(t('errCashAccount'));
      return;
    }

    setLoading(true);
    try {
      const created = await apiFetch<SalesExpense>('/sales/expenses', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          docDate,
          expenseType,
          counterpartyId: counterpartyId || undefined,
          invoiceId: invoiceId || undefined,
          amount: numericAmount,
          currency,
          exchangeRate: currency === 'USD' ? Number(exchangeRate) : 1,
          vatRate: numericVatRate,
          isPaid,
          cashAccountId: isPaid ? cashAccountId : undefined,
          comment: comment.trim() || undefined,
        }),
      });
      if (postAfter) {
        await apiFetch(`/sales/expenses/${created.id}/post`, {
          method: 'POST',
          token,
          tenantId: company.id,
          locale,
        });
        toast.success(t('postedSuccess'));
      } else {
        toast.success(t('createdSuccess'));
      }
      router.push(`/sales/expenses/${created.id}`);
    } catch (err) {
      setError(errorMessage(err) || t('actionError'));
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(true);
  };

  return (
    <div className="rd-page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <Link href="/sales/expenses" style={buttonStyle('ghost')}>
          <ArrowLeft size={16} aria-hidden /> {t('backToList')}
        </Link>
        <div>
          <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', margin: 0 }}>{t('newTitle')}</h1>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>{t('subtitle')}</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="doc-banner is-error">
          <AlertCircle size={18} aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={onSubmit} className="doc-layout">
        <div className="doc-main">
          <Card title={t('sectionMain')}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--space-4)' }}>
              <Select
                label={`${t('colType')} *`}
                options={EXPENSE_TYPES.map((type) => ({ value: type, label: t(`type_${type}`) }))}
                value={expenseType}
                onChange={(val) => setExpenseType(val as SalesExpenseType)}
              />
              <DatePicker label={`${t('date')} *`} value={docDate} onChange={setDocDate} />
              <Select
                label={t('invoiceLabel')}
                searchable
                options={[
                  { value: '', label: t('noneOption') },
                  ...invoices.map((inv) => ({
                    value: inv.id,
                    label: `${inv.invoiceNumber} · ${formatCurrency(Number(inv.totalAmount), locale, inv.currency)}`,
                  })),
                ]}
                value={invoiceId}
                onChange={setInvoiceId}
              />
              <Select
                label={t('counterpartyLabel')}
                searchable
                options={[
                  { value: '', label: t('noneOption') },
                  ...counterparties.map((c) => ({ value: c.id, label: c.name })),
                ]}
                value={counterpartyId}
                onChange={setCounterpartyId}
              />
            </div>
          </Card>

          <Card title={t('sectionAmount')}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 'var(--space-4)' }}>
              <MoneyInput label={`${t('amountLabel')} *`} value={amount} onValueChange={setAmount} />
              <Select
                label={`${t('currencyLabel')} *`}
                options={CURRENCY_OPTIONS}
                value={currency}
                onChange={(val) => {
                  setPickedCurrency(val as 'UZS' | 'USD');
                  setCashAccountId('');
                  if (val === LEDGER_CURRENCY) setExchangeRate('1');
                }}
              />
              {currency === 'USD' && (
                <MoneyInput
                  label={`${t('rateLabel')} *`}
                  value={exchangeRate}
                  onValueChange={setExchangeRate}
                  decimals={4}
                  placeholder="12,800"
                />
              )}
              <Input
                label={t('vatRateLabel')}
                type="number"
                min={0}
                max={100}
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
              />
            </div>

            <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <Checkbox
                label={t('isPaidLabel')}
                description={t('isPaidHint')}
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
              />
              {isPaid && (
                <Select
                  label={`${t('cashAccountLabel')} *`}
                  options={accounts.map((a) => ({
                    value: a.id,
                    label: `${getLocalizedName(a.name, locale)} — ${formatCurrency(Number(a.balance), locale, a.currency)}`,
                  }))}
                  value={cashAccountId}
                  onChange={setCashAccountId}
                  placeholder={t('selectCashAccount')}
                />
              )}
              <div>
                <label htmlFor="se-comment" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
                  {t('commentLabel')}
                </label>
                <textarea
                  id="se-comment"
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)', fontSize: 'var(--text-sm)' }}
                />
              </div>
            </div>
          </Card>
        </div>

        <aside className="doc-aside">
          <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('amountLabel')}</span>
              <span className="tabular-nums">{formatCurrency(numericAmount, locale, currency)}</span>
            </div>
            {vatAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
                <span style={{ color: 'var(--color-text-secondary)' }}>{t('vatLabel')}</span>
                <span className="tabular-nums">{formatCurrency(vatAmount, locale, currency)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)', borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)' }}>
              <span>{t('totalLabel')}</span>
              <span className="tabular-nums" style={{ color: 'var(--color-primary-600)' }}>
                {formatCurrency(totalAmount, locale, currency)}
              </span>
            </div>
            <Button type="submit" loading={loading} style={{ width: '100%' }}>
              <CheckCircle2 size={16} aria-hidden /> {t('postAction')}
            </Button>
            <Button type="button" variant="secondary" disabled={loading} onClick={() => void save(false)} style={{ width: '100%' }}>
              <Save size={16} aria-hidden /> {t('saveDraft')}
            </Button>
          </Card>
        </aside>
      </form>
    </div>
  );
}
