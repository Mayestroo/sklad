'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale } from 'next-intl';
import { apiFetch } from '@/lib/api';
import { CURRENCY_OPTIONS, formatCurrency } from '@/lib/utils';
import { CASH_ACCOUNT_TYPE_LABELS } from '@/lib/constants/statuses';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { toast } from '@/context/ToastContext';
import { ArrowDownLeft, ArrowUpRight, Wallet } from 'lucide-react';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';

type Choice = 'CUSTOMER' | 'SUPPLIER' | 'ADVANCE_IN' | 'ADVANCE_OUT' | '';

interface CashAccount {
  id: string;
  name: { uz: string; ru: string } | string;
  accountType: 'UZS_CASH' | 'USD_CASH' | 'BANK';
  currency: string;
  balance: number;
}

interface Counterparty {
  id: string;
  name: string;
  type: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  balancesByCurrency?: Array<{
    currency: string;
    customerDebt: number;
    supplierDebt: number;
    netBalance: number;
  }>;
}

interface QuickPaymentModalProps {
  isOpen: boolean;
  counterparty: Counterparty | null;
  initialSide?: 'CUSTOMER' | 'SUPPLIER';
  initialCurrency?: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function QuickPaymentModal({
  isOpen,
  counterparty,
  initialSide,
  initialCurrency,
  onClose,
  onSuccess,
}: QuickPaymentModalProps) {
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';
  const isRu = locale === 'ru';
  const initialBalance = counterparty?.balancesByCurrency?.find((balance) => balance.currency === initialCurrency);
  const initialSideBalance = initialSide === 'CUSTOMER'
    ? Number(initialBalance?.customerDebt ?? 0)
    : initialSide === 'SUPPLIER'
      ? Number(initialBalance?.supplierDebt ?? 0)
      : 0;

  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  /**
   * What the money settles: a debt on one side, or an advance (oldindan to'lov) taken from a
   * customer (ADVANCE_IN) or given to a supplier (ADVANCE_OUT), which stays on the counterparty
   * instead of closing open documents.
   */
  const [choice, setChoice] = useState<Choice>(initialSide ?? '');
  const isAdvance = choice === 'ADVANCE_IN' || choice === 'ADVANCE_OUT';
  const settlementSide: 'CUSTOMER' | 'SUPPLIER' | '' = choice === 'ADVANCE_IN' ? 'CUSTOMER' : choice === 'ADVANCE_OUT' ? 'SUPPLIER' : choice;
  const [currency, setCurrency] = useState(initialCurrency ?? '');
  const [exchangeRate, setExchangeRate] = useState('');
  const [amount, setAmount] = useState(initialSideBalance === 0 ? '' : String(Math.abs(initialSideBalance)));
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [accountsLoaded, setAccountsLoaded] = useState(false);

  const availableChoices: Choice[] = ['CUSTOMER', 'SUPPLIER', 'ADVANCE_IN', 'ADVANCE_OUT'];
  const currencyBalance = counterparty?.balancesByCurrency?.find((balance) => balance.currency === currency);
  const selectedBalance = settlementSide === 'CUSTOMER'
    ? Number(currencyBalance?.customerDebt ?? 0)
    : settlementSide === 'SUPPLIER'
      ? Number(currencyBalance?.supplierDebt ?? 0)
      : 0;
  const isIncome = isAdvance
    ? choice === 'ADVANCE_IN'
    : settlementSide === 'SUPPLIER'
      ? selectedBalance < 0
      : selectedBalance >= 0;
  const matchingAccounts = accounts.filter(
    (account) => account.currency === currency && isCashAccountCurrencyValid(account),
  );
  const selectedAccount = matchingAccounts.find((account) => account.id === selectedAccountId)
    ?? matchingAccounts[0];

  useEffect(() => {
    if (!isOpen || !token || !company) return;

    apiFetch<CashAccount[]>('/finance/accounts', {
      token: token || undefined,
      tenantId: company.id,
      locale,
    })
      .then((res) => {
        setAccounts(Array.isArray(res) ? res : []);
      })
      .catch((err) => {
        console.error('Failed to load cash accounts:', err);
      })
      .finally(() => setAccountsLoaded(true));

  }, [isOpen, token, company, locale]);

  const updateSuggestedPayment = (next: Choice, selectedCurrency: string) => {
    if (!counterparty || !next || !selectedCurrency) {
      setAmount('');
      setComment('');
      return;
    }
    if (next === 'ADVANCE_IN' || next === 'ADVANCE_OUT') {
      // An advance is not tied to a balance: the user types the amount.
      setAmount('');
      setComment(
        next === 'ADVANCE_IN'
          ? isRu ? `Аванс от ${counterparty.name}` : `${counterparty.name} dan oldindan to'lov`
          : isRu ? `Аванс для ${counterparty.name}` : `${counterparty.name} ga oldindan to'lov`,
      );
      return;
    }
    const side = next;

    const balance = counterparty.balancesByCurrency?.find((item) => item.currency === selectedCurrency);
    const amountForSide = Number(side === 'CUSTOMER' ? balance?.customerDebt ?? 0 : balance?.supplierDebt ?? 0);
    const isSelectedSideIncome = side === 'SUPPLIER' ? amountForSide < 0 : amountForSide >= 0;
    setAmount(amountForSide === 0 ? '' : String(Math.abs(amountForSide)));
    setComment(
      isSelectedSideIncome
        ? isRu
          ? `Погашение задолженности от ${counterparty.name}`
          : `${counterparty.name} dan qarz so'ndirish to'lovi`
        : isRu
          ? `Оплата задолженности перед ${counterparty.name}`
          : `${counterparty.name} oldidagi qarzni so'ndirish to'lovi`,
    );
  };

  const handleSettlementSideChange = (value: string) => {
    const next = value as Choice;
    setChoice(next);
    updateSuggestedPayment(next, currency);
  };

  const handleCurrencyChange = (value: string) => {
    setCurrency(value);
    setSelectedAccountId('');
    setExchangeRate('');
    updateSuggestedPayment(choice, value);
  };

  if (!isOpen || !counterparty) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company) return;

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      toast.error(isRu ? 'Введите корректную сумму' : "To'g'ri summani kiriting");
      return;
    }

    if (!settlementSide || !currency) {
      toast.error(
        isRu
          ? 'Выберите сторону взаиморасчёта и валюту'
          : 'Hisob-kitob tomonini va valyutani tanlang',
      );
      return;
    }

    if (currency === 'USD' && (!Number.isFinite(Number(exchangeRate)) || Number(exchangeRate) <= 0)) {
      toast.error(isRu ? 'Укажите курс UZS за 1 USD' : '1 USD uchun UZS kursini kiriting');
      return;
    }

    if (!selectedAccount?.id) {
      toast.error(isRu ? 'Выберите кассу или счет' : 'Kassa yoki hisob raqamni tanlang');
      return;
    }

    setLoading(true);
    try {
      await apiFetch(isIncome ? '/finance/income' : '/finance/expense', {
        method: 'POST',
        token: token || undefined,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          accountId: selectedAccount.id,
          amount: numAmount,
          currency,
          ...(currency === 'USD' ? { exchangeRate: Number(exchangeRate) } : {}),
          counterpartyId: counterparty.id,
          settlementSide,
          ...(isAdvance ? { isAdvance: true } : {}),
          comment: comment.trim() || undefined,
        }),
      });

      toast.success(
        isIncome
          ? isRu
            ? 'Оплата успешно принята!'
            : "To'lov muvaffaqiyatli qabul qilindi!"
          : isRu
            ? 'Выплата успешно проведена!'
            : "To'lov muvaffaqiyatli amalga oshirildi!",
      );
      onSuccess();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error && err.message
          ? err.message
          : isRu
            ? 'Ошибка проведения оплаты'
            : "To'lovni amalga oshirishda xatolik yuz berdi",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal icon={<Wallet size={20} />} description={isAdvance ? (isIncome ? (isRu ? 'Деньги поступят в кассу и останутся авансом клиента' : 'Pul kassaga tushadi va mijozning avansi bo‘lib qoladi') : isRu ? 'Деньги уйдут из кассы и останутся авансом у поставщика' : 'Pul kassadan chiqadi va ta’minotchida avans bo‘lib qoladi') : isIncome ? (isRu ? 'Деньги поступят в кассу, долг контрагента уменьшится' : 'Pul kassaga tushadi, kontragent qarzi kamayadi') : isRu ? 'Деньги уйдут из кассы, наш долг контрагенту уменьшится' : 'Pul kassadan chiqadi, kontragentga qarzimiz kamayadi'}
      isOpen={isOpen}
      onClose={onClose}
      title={
        isAdvance
          ? isIncome
            ? isRu ? 'Принять аванс' : 'Avans qabul qilish'
            : isRu ? 'Выдать аванс' : 'Avans berish'
          : isIncome
          ? isRu
            ? 'Принять оплату'
            : 'To‘lov qabul qilish'
          : isRu
            ? 'Выплатить долг'
            : 'Qarzni to‘lash'
      }
      size="md"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={onClose} disabled={loading}>
            {isRu ? 'Отмена' : 'Bekor qilish'}
          </Button>
          <Button
            type="submit" form="quick-payment-modal-form"
            disabled={loading || !settlementSide || !currency || !selectedAccount?.id}
          >
            {loading
              ? isRu
                ? 'Проведение...'
                : "O'tkazilmoqda..."
              : isIncome
                ? isRu
                  ? 'Принять оплату'
                  : "To'lovni qabul qilish"
                : isRu
                  ? 'Выплатить'
                  : "To'lov qilish"}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('quick-payment-modal-form') as HTMLFormElement | null)?.requestSubmit()}
    >
      <form id="quick-payment-modal-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <Select
          label={isRu ? 'Сторона взаиморасчёта *' : 'Hisob-kitob tomoni *'}
          value={choice}
          onChange={handleSettlementSideChange}
          options={availableChoices.map((option) => ({
            value: option,
            label: option === 'CUSTOMER'
              ? isRu ? 'Клиентская задолженность' : 'Mijoz qarzdorligi'
              : option === 'SUPPLIER'
                ? isRu ? 'Задолженность поставщику' : 'Ta’minotchi qarzdorligi'
                : option === 'ADVANCE_IN'
                  ? isRu ? 'Предоплата (аванс от клиента)' : 'Oldindan to‘lov (mijozdan avans)'
                  : isRu ? 'Предоплата (аванс поставщику)' : 'Oldindan to‘lov (ta’minotchiga avans)',
          }))}
        />

        <Select
          label={isRu ? 'Валюта *' : 'Valyuta *'}
          value={currency}
          onChange={handleCurrencyChange}
          options={CURRENCY_OPTIONS}
        />

        {/* Counterparty & selected currency/side balance */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: !settlementSide || !currency
              ? 'var(--color-bg-subtle)'
              : isIncome ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
            border: `1px solid ${!settlementSide || !currency ? 'var(--color-border)' : isIncome ? '#10b98140' : '#ef444440'}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                backgroundColor: !settlementSide || !currency ? 'var(--color-text-tertiary)' : isIncome ? 'var(--color-success-500)' : 'var(--color-error-500)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              {isIncome ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>{counterparty.name}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {!settlementSide
                    ? isRu ? 'Выберите сторону взаиморасчёта' : 'Hisob-kitob tomonini tanlang'
                    : settlementSide === 'CUSTOMER'
                      ? isRu ? 'Клиентский баланс' : 'Mijoz balansi'
                      : isRu ? 'Баланс поставщика' : 'Ta’minotchi balansi'}
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {isRu ? 'Текущий баланс' : 'Joriy balans'}
            </div>
            <div
              style={{
                fontSize: 'var(--text-base)',
                fontWeight: 700,
                color: !settlementSide || !currency ? 'var(--color-text-primary)' : isIncome ? 'var(--color-success-700)' : 'var(--color-error-700)',
              }}
            >
              {settlementSide && currency ? formatCurrency(selectedBalance, locale, currency) : '—'}
            </div>
          </div>
        </div>

        {/* Amount Input */}
        <div>
          <MoneyInput
            label={isRu ? 'Сумма оплаты *' : "To'lov summasi *"}
            value={amount}
            onValueChange={setAmount}
          />
        </div>

        {/* Cash Account Select */}
        <div>
          <Select
            label={isRu ? 'Касса / Расчетный счет *' : 'Kassa / Hisob raqam *'}
            value={selectedAccount?.id || ''}
            onChange={(val) => setSelectedAccountId(val)}
            disabled={!accountsLoaded || !currency || matchingAccounts.length === 0}
            options={matchingAccounts.map((acc) => ({
              value: acc.id,
              label: `${typeof acc.name === 'object' ? acc.name[locale] || acc.name.uz : acc.name} (${CASH_ACCOUNT_TYPE_LABELS[acc.accountType]?.[locale === 'ru' ? 'ru' : 'uz'] ?? acc.accountType}) — ${formatCurrency(acc.balance, locale, acc.currency)}`,
            }))}
          />
          {currency && accountsLoaded && matchingAccounts.length === 0 && (
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error-700)', marginTop: 4 }}>
              {isRu
                ? `Нет кассы или счёта в валюте ${currency}`
                : `${currency} valyutasida kassa yoki hisob mavjud emas`}
            </div>
          )}
          {selectedAccount && !isIncome && Number(selectedAccount.balance) < Number(amount || 0) && (
            <div style={{ fontSize: '11px', color: 'var(--color-error-700)', marginTop: 4 }}>
              {isRu
                ? `Внимание: остаток на счете (${formatCurrency(selectedAccount.balance, locale, selectedAccount.currency)}) меньше суммы выплаты!`
                : `Diqqat: kassadagi qoldiq (${formatCurrency(selectedAccount.balance, locale, selectedAccount.currency)}) to'lov summasidan kam!`}
            </div>
          )}
        </div>

        {currency === 'USD' && (
          <MoneyInput
            label={isRu ? 'Курс (1 USD = UZS) *' : 'Kurs (1 USD = UZS) *'}
            value={exchangeRate}
            onValueChange={setExchangeRate}
            decimals={4}
            placeholder="12,800"
          />
        )}

        {/* Comment Input */}
        <div>
          <Input
            label={isRu ? 'Комментарий к платежу' : "To'lov izohi"}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={isRu ? 'Например: Закрытие долга по счету...' : "Mas: Qarz so'ndirish..."}
          />
        </div>

        {/* Actions */}
      </form>
    </Modal>
  );
}
