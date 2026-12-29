'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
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
import type { CounterpartyType } from '@shared/types';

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
  type: CounterpartyType;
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
  const tr = useTranslations('screens.QuickPaymentModal');
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';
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
          ? tr('danOldindanTolov', { name: String(counterparty.name) })
          : tr('gaOldindanTolov', { name: String(counterparty.name) }),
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
        ? tr('danQarzSondirishTolovi', { name: String(counterparty.name) })
        : tr('oldidagiQarzniSondirishTolovi', { name: String(counterparty.name) }),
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
      toast.error(tr('togriSummaniKiriting'));
      return;
    }

    if (!settlementSide || !currency) {
      toast.error(
        tr('hisobKitobTomoniniVaValyutani'),
      );
      return;
    }

    if (currency === 'USD' && (!Number.isFinite(Number(exchangeRate)) || Number(exchangeRate) <= 0)) {
      toast.error(tr('n1UsdUchunUzsKursini'));
      return;
    }

    if (!selectedAccount?.id) {
      toast.error(tr('kassaYokiHisobRaqamniTanlang'));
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
          ? tr('tolovMuvaffaqiyatliQabulQilindi')
          : tr('tolovMuvaffaqiyatliAmalgaOshirildi'),
      );
      onSuccess();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error && err.message
          ? err.message
          : tr('tolovniAmalgaOshirishdaXatolikYuz'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal icon={<Wallet size={20} />} description={isAdvance ? (isIncome ? (tr('pulKassagaTushadiVaMijozning')) : tr('pulKassadanChiqadiVaTaminotchida')) : isIncome ? (tr('pulKassagaTushadiKontragentQarzi')) : tr('pulKassadanChiqadiKontragentgaQarzimiz')}
      isOpen={isOpen}
      onClose={onClose}
      title={
        isAdvance
          ? isIncome
            ? tr('avansQabulQilish')
            : tr('avansBerish')
          : isIncome
          ? tr('tolovQabulQilish')
          : tr('qarzniTolash')
      }
      size="md"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={onClose} disabled={loading}>
            {tr('bekorQilish')}
          </Button>
          <Button
            type="submit" form="quick-payment-modal-form"
            disabled={loading || !settlementSide || !currency || !selectedAccount?.id}
          >
            {loading
              ? tr('otkazilmoqda')
              : isIncome
                ? tr('tolovniQabulQilish')
                : tr('tolovQilish')}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('quick-payment-modal-form') as HTMLFormElement | null)?.requestSubmit()}
    >
      <form id="quick-payment-modal-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <Select
          label={tr('hisobKitobTomoni')}
          value={choice}
          onChange={handleSettlementSideChange}
          options={availableChoices.map((option) => ({
            value: option,
            label: option === 'CUSTOMER'
              ? tr('mijozQarzdorligi')
              : option === 'SUPPLIER'
                ? tr('taminotchiQarzdorligi')
                : option === 'ADVANCE_IN'
                  ? tr('oldindanTolovMijozdanAvans')
                  : tr('oldindanTolovTaminotchigaAvans'),
          }))}
        />

        <Select
          label={tr('valyuta')}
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
                    ? tr('hisobKitobTomoniniTanlang')
                    : settlementSide === 'CUSTOMER'
                      ? tr('mijozBalansi')
                      : tr('taminotchiBalansi')}
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {tr('joriyBalans')}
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
            label={tr('tolovSummasi')}
            value={amount}
            onValueChange={setAmount}
          />
        </div>

        {/* Cash Account Select */}
        <div>
          <Select
            label={tr('kassaHisobRaqam')}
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
              {tr('valyutasidaKassaYokiHisobMavjud', { currency: String(currency) })}
            </div>
          )}
          {selectedAccount && !isIncome && Number(selectedAccount.balance) < Number(amount || 0) && (
            <div style={{ fontSize: '11px', color: 'var(--color-error-700)', marginTop: 4 }}>
              {tr('diqqatKassadagiQoldiqTolovSummasidan', { value: String(formatCurrency(selectedAccount.balance, locale, selectedAccount.currency)) })}
            </div>
          )}
        </div>

        {currency === 'USD' && (
          <MoneyInput
            label={tr('kurs1UsdUzs')}
            value={exchangeRate}
            onValueChange={setExchangeRate}
            decimals={4}
            placeholder="12,800"
          />
        )}

        {/* Comment Input */}
        <div>
          <Input
            label={tr('tolovIzohi')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={tr('masQarzSondirish')}
          />
        </div>

        {/* Actions */}
      </form>
    </Modal>
  );
}
