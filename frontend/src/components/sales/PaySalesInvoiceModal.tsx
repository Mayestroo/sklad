'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { apiFetch } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { formatCurrency } from '@/lib/utils';
import {
  SalesInvoice,
  CashAccount,
} from '@shared/types';
import {
  isCashAccountCompatibleWithSalesPayment,
  isCashAccountCurrencyValid,
} from '@shared/types/cash-account-policy';
import { CreditCard, AlertCircle, Wallet } from 'lucide-react';

type CashAccountListResponse = CashAccount[] | { data?: CashAccount[] };

interface AmountOverride {
  version: string;
  value: number;
}

interface PaySalesInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: SalesInvoice | null;
  onSuccess: () => void;
}

export function PaySalesInvoiceModal({
  isOpen,
  onClose,
  invoice,
  onSuccess,
}: PaySalesInvoiceModalProps) {
  const tr = useTranslations('screens.PaySalesInvoiceModal');
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const [cashAccountId, setCashAccountId] = useState<string>('');
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([]);
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'CARD' | 'CLICK' | 'PAYME'>('CASH');
  const [exchangeRate, setExchangeRate] = useState('');
  const [amountOverride, setAmountOverride] = useState<AmountOverride | null>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const invoiceId = invoice?.id;
  const invoiceCurrency = invoice?.currency;
  const amountVersion = `${invoiceId ?? ''}:${invoice?.paidAmount ?? ''}`;
  const remaining = invoice
    ? Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0))
    : 0;
  const amount = amountOverride?.version === amountVersion ? amountOverride.value : remaining;

  const setPaymentAmount = (value: number) => {
    setAmountOverride({ version: amountVersion, value });
  };

  const handleClose = () => {
    setAmountOverride(null);
    setCashAccountId('');
    setExchangeRate('');
    setNote('');
    setError('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !token || !company || !invoiceId || !invoiceCurrency) return;

    let isActive = true;
    apiFetch<CashAccountListResponse>('/finance/accounts', {
      token: token || undefined,
      tenantId: company.id,
      locale,
    })
      .then((res) => {
        const list = Array.isArray(res) ? res : res.data || [];
        const compatibleAccounts = list.filter(isCashAccountCurrencyValid);
        if (!isActive) return;
        setCashAccounts(compatibleAccounts);
        setCashAccountId('');
      })
      .catch((err) => console.error('Failed to load cash accounts:', err));
    return () => {
      isActive = false;
    };
  }, [isOpen, token, company, locale, invoiceId, invoiceCurrency]);

  if (!invoice) return null;

  const cashAccountOptions: SelectOption[] = cashAccounts
    .filter((account) => isCashAccountCompatibleWithSalesPayment(account, method, invoice.currency))
    .map((ca) => ({
    value: ca.id,
      label: `${ca.name[locale] || ca.name.uz || ca.name.ru} (${formatCurrency(Number(ca.balance), locale, ca.currency)})`,
    }));
  const selectedCashAccountId = cashAccountOptions.some((account) => account.value === cashAccountId)
    ? cashAccountId
    : cashAccountOptions[0]?.value || '';

  const methodOptions: SelectOption[] = [
    { value: 'CASH', label: tr('naqdPulKassa') },
    { value: 'BANK_TRANSFER', label: tr('bankOtkazmasiHR') },
    { value: 'CARD', label: tr('bankKartasiTerminal') },
    { value: 'CLICK', label: 'Click' },
    { value: 'PAYME', label: 'Payme' },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || amount <= 0) {
      setError(tr('tolovSummasiniKiriting'));
      return;
    }
    if (!selectedCashAccountId) {
      setError(tr('fakturaValyutasidagiHisobniTanlang'));
      return;
    }
    if (invoice.currency === 'USD' && (!Number.isFinite(Number(exchangeRate)) || Number(exchangeRate) <= 0)) {
      setError(tr('tolovKursiniKiriting1Usd'));
      return;
    }

    setLoading(true);
    setError('');

    try {
      await apiFetch('/sales/payments', {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          counterpartyId: invoice.counterpartyId,
          invoiceId: invoice.id,
          currency: invoice.currency,
          ...(invoice.currency === 'USD' ? { exchangeRate: Number(exchangeRate) } : {}),
          cashAccountId: selectedCashAccountId,
          method,
          amount: Number(amount),
          comment: note.trim() || undefined,
        }),
      });

      onSuccess();
      handleClose();
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error && err.message
        ? err.message
        : tr('tolovniAmalgaOshirishdaXatolikYuz'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal icon={<Wallet size={20} />}
      isOpen={isOpen}
      onClose={handleClose}
      title={tr('tolovQabulQilish', { invoiceNumber: String(invoice.invoiceNumber) })}
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={handleClose} disabled={loading}>
            {tr('bekorQilish')}
          </Button>
          <Button type="submit" form="pay-sales-invoice-modal-form" disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CreditCard size={16} />
            {loading ? (tr('bajarilmoqda')) : (tr('tolovniQabulQilish'))}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('pay-sales-invoice-modal-form') as HTMLFormElement | null)?.requestSubmit()}
    >
      <form id="pay-sales-invoice-modal-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error && (
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-error-700)',
              fontSize: 'var(--text-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Invoice Summary Card */}
        <div
          style={{
            padding: 'var(--space-4)',
            backgroundColor: 'var(--color-bg-subtle)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 'var(--space-2)',
            textAlign: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('jamiSumma')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginTop: 2 }} className="tabular-nums">
              {formatCurrency(Number(invoice.totalAmount || 0), locale, invoice.currency)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('tolangan')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-success-700)', marginTop: 2 }} className="tabular-nums">
              {formatCurrency(Number(invoice.paidAmount || 0), locale, invoice.currency)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('qoldiqQarz')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-error-700)', marginTop: 2 }} className="tabular-nums">
              {formatCurrency(remaining, locale, invoice.currency)}
            </div>
          </div>
        </div>

        {/* Cash account selector */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {method === 'CASH'
              ? tr('kirimKassasi')
              : tr('kirimBankHisobi')}
          </label>
          <Select
            options={cashAccountOptions}
            value={selectedCashAccountId}
            onChange={(val) => setCashAccountId(val)}
            placeholder={tr('kassaniTanlang')}
          />
          {cashAccountOptions.length === 0 && (
            <div style={{ marginTop: 4, color: 'var(--color-error-700)', fontSize: 'var(--text-xs)' }}>
              {tr('fakturaValyutasidaMosKassaYoki')}
            </div>
          )}
        </div>

        {invoice.currency === 'USD' && (
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
              {tr('tolovKursi1UsdUzs')}
            </label>
            <MoneyInput
              aria-label={tr('tolovKursi')}
              value={exchangeRate}
              onValueChange={setExchangeRate}
              decimals={4}
              placeholder="12,800"
            />
          </div>
        )}

        {/* Payment Method */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {tr('tolovUsuli')}
          </label>
          <Select
            options={methodOptions}
            value={method}
            onChange={(val) => setMethod(val as typeof method)}
          />
        </div>

        {/* Amount */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
              {tr('tolovSummasi')}
            </label>
            {remaining > 0 && (
              <button
                type="button"
                  onClick={() => setPaymentAmount(remaining)}
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-primary-600)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                {tr('barchaQoldiq')} ({formatCurrency(remaining, locale, invoice.currency)})
              </button>
            )}
          </div>
          <MoneyInput
            aria-label={tr('tolovSummasi2')}
            value={amount || ''}
            onValueChange={(value) => setPaymentAmount(Number(value) || 0)}
          />
        </div>

        {/* Note */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {tr('izohQayd')}
          </label>
          <Input
            placeholder={tr('masalanKassaOrqaliTolandiYoki')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {/* Required fields indicator */}
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', paddingTop: '4px' }}>
          <span>* {tr('bilanBelgilanganMaydonlarToldirilishiMaj')}</span>
        </div>
      </form>
    </Modal>
  );
}
