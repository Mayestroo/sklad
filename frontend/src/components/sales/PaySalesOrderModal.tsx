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
import {
  formatCurrency,
  CURRENCY_OPTIONS,
} from '@/lib/utils';
import { computePaymentAppliedAmount, roundMoney2 } from '@shared/sales/order-status';
import {
  CashAccount,
} from '@shared/types';
import {
  isCashAccountCompatibleWithSalesPayment,
  isCashAccountCurrencyValid,
} from '@shared/types/cash-account-policy';
import { CreditCard, AlertCircle, Percent, Wallet } from 'lucide-react';

type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'CLICK' | 'PAYME';
type CashAccountListResponse = CashAccount[] | { data?: CashAccount[] };

interface SalesOrderPaymentData {
  id: string;
  counterpartyId: string;
  orderNumber: string;
  currency: string;
  totalAmount: number;
  paidAmount: number;
  paymentCondition?: 'PREPAID_100' | 'PARTIAL' | 'CREDIT' | null;
  requiredPaymentPercent?: number | string | null;
}

interface AmountOverride {
  version: string;
  value: number;
}

interface PaySalesOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: SalesOrderPaymentData | null;
  onSuccess: () => void;
}

export function PaySalesOrderModal({
  isOpen,
  onClose,
  order,
  onSuccess,
}: PaySalesOrderModalProps) {
  const tr = useTranslations('screens.PaySalesOrderModal');
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const [cashAccountId, setCashAccountId] = useState<string>('');
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [paymentCurrency, setPaymentCurrency] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState('');
  const [paymentDate, setPaymentDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [amountOverride, setAmountOverride] = useState<AmountOverride | null>(null);
  const [allowOverpayment, setAllowOverpayment] = useState(false);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const orderCurrency = order?.currency || '';
  const activeCurrency = paymentCurrency || orderCurrency;
  const isCrossCurrency = Boolean(orderCurrency && activeCurrency && activeCurrency !== orderCurrency);

  const total = Number(order?.totalAmount ?? 0);
  const paid = Number(order?.paidAmount ?? 0);
  const remaining = Math.max(0, total - paid);

  // Required min amount for partial
  const minRequired = order?.paymentCondition === 'PARTIAL' && order?.requiredPaymentPercent
    ? (total * Number(order.requiredPaymentPercent)) / 100
    : order?.paymentCondition === 'PREPAID_100'
    ? total
    : 0;

  const minNeededForDispatch = Math.max(0, minRequired - paid);
  const orderId = order?.id;
  const amountVersion = `${orderId ?? ''}:${order?.paidAmount ?? ''}:${activeCurrency}`;
  const defaultAmount = !isCrossCurrency ? (minNeededForDispatch > 0 ? minNeededForDispatch : remaining) : 0;
  const amount = amountOverride?.version === amountVersion ? amountOverride.value : defaultAmount;
  const equivalentInOrderCurrency = isCrossCurrency
    ? computePaymentAppliedAmount({
        amount,
        paymentCurrency: activeCurrency,
        documentCurrency: orderCurrency,
        exchangeRate: Number(exchangeRate),
      })
    : amount;
  const isOverpaying =
    equivalentInOrderCurrency !== null &&
    equivalentInOrderCurrency > remaining + 0.01 &&
    amount > 0;
  const excessAmount =
    equivalentInOrderCurrency !== null && isOverpaying
      ? roundMoney2(equivalentInOrderCurrency - remaining)
      : 0;

  const setPaymentAmount = (value: number) => {
    setAmountOverride({ version: amountVersion, value });
  };

  const handleClose = () => {
    setAmountOverride(null);
    setCashAccountId('');
    setPaymentCurrency('');
    setExchangeRate('');
    setAllowOverpayment(false);
    setNote('');
    setError('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !token || !company || !orderId || !orderCurrency) return;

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
  }, [isOpen, token, company, locale, orderId, orderCurrency]);

  if (!order) return null;

  const cashAccountOptions: SelectOption[] = cashAccounts
    .filter((account) => isCashAccountCompatibleWithSalesPayment(account, method, activeCurrency))
    .map((account) => ({
      value: account.id,
      label: `${account.name[locale] || account.name.uz || account.name.ru} (${formatCurrency(Number(account.balance), locale, account.currency)})`,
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
      setError(tr('buyurtmaValyutasidagiHisobniTanlang'));
      return;
    }
    if ((isCrossCurrency || activeCurrency === 'USD') && (!Number.isFinite(Number(exchangeRate)) || Number(exchangeRate) <= 0)) {
      setError(tr('tolovKursiniKiriting1Usd'));
      return;
    }
    if (isOverpaying && !allowOverpayment) {
      setError(
        locale === 'ru'
          ? 'Сумма превышает остаток заказа. Подтвердите сохранение переплаты как аванса.'
          : 'To‘lov summasi qoldiqdan katta. Ortiqcha summani avans sifatida qoldirishni tasdiqlang.',
      );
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
          counterpartyId: order.counterpartyId,
          orderId: order.id,
          currency: activeCurrency,
          ...(isCrossCurrency || activeCurrency === 'USD' ? { exchangeRate: Number(exchangeRate) } : {}),
          ...(isOverpaying && allowOverpayment ? { allowOverpayment: true } : {}),
          cashAccountId: selectedCashAccountId,
          method,
          amount: Number(amount),
          ...(paymentDate ? { paymentDate } : {}),
          comment: note.trim() || undefined,
        }),
      });

      onSuccess();
      onClose();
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
      title={tr('buyurtmaTolovi', { orderNumber: String(order.orderNumber) })}
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={onClose} disabled={loading}>
            {tr('bekorQilish')}
          </Button>
          <Button type="submit" form="pay-sales-order-modal-form" disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CreditCard size={16} />
            {loading ? (tr('bajarilmoqda')) : (tr('tolovniQabulQilish'))}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('pay-sales-order-modal-form') as HTMLFormElement | null)?.requestSubmit()}
    >
      <form id="pay-sales-order-modal-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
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

        {/* Order Summary Card */}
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
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('buyurtmaSummasi')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginTop: 2 }} className="tabular-nums">
              {formatCurrency(total, locale, order.currency)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('tolangan')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-success-700)', marginTop: 2 }} className="tabular-nums">
              {formatCurrency(paid, locale, order.currency)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{tr('qoldiq')}</div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-error-700)', marginTop: 2 }} className="tabular-nums">
              {formatCurrency(remaining, locale, order.currency)}
            </div>
          </div>
        </div>

        {/* Condition Alert */}
        {order.paymentCondition === 'PARTIAL' && (
          <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(245, 158, 11, 0.1)', color: 'var(--color-warning-700)', fontSize: 'var(--text-xs)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Percent size={14} />
            <span>
              {tr('shartOldindanTolovJonatishUchun', { requiredPaymentPercent: String(order.requiredPaymentPercent), value: String(formatCurrency(minNeededForDispatch, locale, order.currency)) })}
            </span>
          </div>
        )}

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
              {tr('buyurtmaValyutasidaMosKassaYoki')}
            </div>
          )}
        </div>

        {/* Payment Currency */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {locale === 'ru' ? 'Валюта оплаты' : 'To‘lov valyutasi'}
          </label>
          <Select
            options={CURRENCY_OPTIONS}
            value={activeCurrency}
            onChange={(val) => {
              setPaymentCurrency(val);
              setCashAccountId('');
              setAllowOverpayment(false);
            }}
          />
        </div>

        {(isCrossCurrency || activeCurrency === 'USD') && (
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
            {isCrossCurrency && equivalentInOrderCurrency !== null && amount > 0 && (
              <div style={{ marginTop: 4, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }} className="tabular-nums">
                {locale === 'ru' ? 'Эквивалент в валюте заказа' : 'Buyurtma valyutasidagi ekvivalent'}:{' '}
                <strong>{formatCurrency(roundMoney2(equivalentInOrderCurrency), locale, order.currency)}</strong>
              </div>
            )}
          </div>
        )}

        {isOverpaying && (
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(59, 130, 246, 0.08)',
              border: '1px solid rgba(59, 130, 246, 0.3)',
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={allowOverpayment}
              onChange={(e) => setAllowOverpayment(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              {locale === 'ru'
                ? `Переплата ${formatCurrency(excessAmount, locale, order.currency)} — сохранить как аванс клиента.`
                : `Ortiqcha to‘lov ${formatCurrency(excessAmount, locale, order.currency)} — mijoz avansi sifatida qoldirish.`}
            </span>
          </label>
        )}

        {/* Payment Method */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {tr('tolovUsuli')}
          </label>
          <Select
            options={methodOptions}
            value={method}
            onChange={(val) => setMethod(val as PaymentMethod)}
          />
        </div>

        {/* Amount */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
              {tr('tolovSummasi')}
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              {minNeededForDispatch > 0 && minNeededForDispatch !== remaining && (
                <button
                  type="button"
                  onClick={() => setPaymentAmount(minNeededForDispatch)}
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-primary-600)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {tr('minimal')} ({formatCurrency(minNeededForDispatch, locale, order.currency)})
                </button>
              )}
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
                  {tr('barchaQoldiq')} ({formatCurrency(remaining, locale, order.currency)})
                </button>
              )}
            </div>
          </div>
          <MoneyInput
            aria-label={tr('tolovSummasi2')}
            value={amount || ''}
            onValueChange={(value) => setPaymentAmount(Number(value) || 0)}
          />
        </div>

        {/* Payment Date */}
        <div>
          <label htmlFor="pay-order-date" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {locale === 'ru' ? 'Дата оплаты' : 'To‘lov sanasi'}
          </label>
          <input
            id="pay-order-date"
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            style={{
              width: '100%',
              height: 38,
              padding: '0 10px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-primary)',
              color: 'var(--color-text-primary)',
              fontSize: 'var(--text-sm)',
            }}
          />
        </div>

        {/* Note */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {tr('izohQayd')}
          </label>
          <Input
            placeholder={tr('masalanBuyurtmaBoyichaAvansTolovi')}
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
