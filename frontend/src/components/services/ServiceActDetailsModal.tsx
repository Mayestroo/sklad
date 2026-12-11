'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import React, { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { formatCurrency, formatDate, errorMessage } from '@/lib/utils';
import { CASH_ACCOUNT_TYPE_LABELS } from '@/lib/constants/statuses';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';
import {
  Printer,
  CheckCircle2,
  XCircle,
  Edit,
  Trash2,
  ArrowLeft,
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Wallet, FileText } from 'lucide-react';
import type { ServiceActDetail } from '@/lib/service-act';
import type { CashAccount } from '@shared/types';
import { unitLabel } from '@/lib/units';

interface ServiceActDetailsModalProps {
  act: ServiceActDetail;
  isOpen: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onEdit: (act: ServiceActDetail) => void;
  onPrint: (act: ServiceActDetail) => void;
}

export function ServiceActDetailsModal({
  act,
  isOpen,
  onClose,
  onRefresh,
  onEdit,
  onPrint,
}: ServiceActDetailsModalProps) {
  const tx = useTranslations('screens.ServiceActDetailsModal');
  const locale = useLocale() as 'uz' | 'ru';
  const confirm = useConfirm();
  const { token, company } = useAuth();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick Finance Payment Modal state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentComment, setPaymentComment] = useState('');
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const matchingPaymentAccounts = accounts.filter(
    (account) => account.currency === act?.currency && isCashAccountCurrencyValid(account),
  );

  if (!act) return null;

  const total = Number(act.totalAmount) || 0;
  const paid = Number(act.paidAmount) || 0;
  const remaining = Math.max(0, total - paid);
  const progressPercent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  const isDraft = act.status === 'DRAFT';
  const isPosted = act.status === 'POSTED';
  const isProvided = act.type === 'PROVIDED';

  // Handle Post
  const handlePost = async () => {
    const confirmed = await confirm({
      title: tx('aktniTasdiqlash'),
      description: tx('aktTasdiqlanadiKontragentQarziVa', { actNumber: String(act.actNumber) }),
      variant: 'info',
      confirmText: tx('tasdiqlash'),
      cancelText: tx('bekorQilish'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      await apiFetch(`/services/${act.id}/post`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(tx('aktTasdiqlandi', { actNumber: String(act.actNumber) }));
      onRefresh();
      onClose();
    } catch (err) {
      const msg = errorMessage(err) || (tx('tasdiqlashdaXatolikYuzBerdi'));
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Handle Cancel
  const handleCancel = async () => {
    const confirmed = await confirm({
      title: tx('aktniBekorQilish'),
      description: tx('ushbuAktniBekorQilmoqchimisizKontragent'),
      variant: 'warning',
      confirmText: tx('aktniBekorQilish2'),
      cancelText: tx('bekorQilmaslik'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      await apiFetch(`/services/${act.id}/cancel`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(tx('aktBekorQilindi', { actNumber: String(act.actNumber) }));
      onRefresh();
      onClose();
    } catch (err) {
      const msg = errorMessage(err) || (tx('bekorQilishdaXatolikYuzBerdi'));
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Handle Unpost and Edit
  const handleUnpostAndEdit = async () => {
    const confirmed = await confirm({
      title: tx('otkazmaniBekorQilish'),
      description: tx('tahrirlashUchunAktOtkazmasiBekor'),
      variant: 'warning',
      confirmText: tx('davomEtish'),
      cancelText: tx('bekorQilish'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ServiceActDetail>(`/services/${act.id}/unpost`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(tx('aktOtkazmasiBekorQilindi'));
      onRefresh();
      onClose();
      onEdit(res || { ...act, status: 'DRAFT' });
    } catch (err) {
      const msg = errorMessage(err) || (tx('otkazmaniBekorQilishdaXatolikYuz'));
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Handle Delete from Modal
  const handleDeleteFromModal = async () => {
    const isPosted = act.status === 'POSTED';
    const confirmed = await confirm({
      title: tx('aktniOchirish'),
      description: isPosted
        ? (tx('ushbuAktTasdiqlanganOchirishJarayonida'))
        : (tx('aktQoralamasiOchiriladi', { actNumber: String(act.actNumber) })),
      variant: 'danger',
      confirmText: tx('ochirish'),
      cancelText: tx('bekorQilish'),
    });

    if (!confirmed) return;

    setLoading(true);
    setError(null);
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
      toast.success(tx('aktOchirildi', { actNumber: String(act.actNumber) }));
      onRefresh();
      onClose();
    } catch (err) {
      const msg = errorMessage(err) || (tx('ochirishdaXatolikYuzBerdi'));
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Payment form opens inside the same dialog (no dialog on top of a dialog).
  const handleOpenPayment = async () => {
    setPaymentAmount(remaining);
    setPaymentComment(tx('aktBoyichaTolov', { actNumber: String(act.actNumber) }));
    setPaymentError(null);
    setIsPaymentModalOpen(true);
    setAccountsError(null);
    try {
      const res = await apiFetch<CashAccount[]>('/finance/accounts', { token: token || undefined, tenantId: company?.id, locale });
      if (res && Array.isArray(res)) {
        setAccounts(res);
        const matchingAccounts = res.filter((account) => account.currency === act.currency && isCashAccountCurrencyValid(account));
        setSelectedAccountId(matchingAccounts[0]?.id || '');
      }
    } catch (err) {
      setAccountsError(errorMessage(err) || (tx('kassalarniYuklabBolmadi')));
    }
  };

  const handleSubmitPayment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedAccountId) {
      setPaymentError(tx('kassaYokiHisobniTanlang'));
      return;
    }
    if (!act.currency) {
      setPaymentError(tx('hujjatValyutasiKorsatilmagan'));
      return;
    }
    if (act.currency === 'USD' && (!Number.isFinite(Number(act.exchangeRate)) || Number(act.exchangeRate) <= 0)) {
      setPaymentError(tx('aktda1UsdUchunUzs'));
      return;
    }
    if (paymentAmount <= 0) {
      setPaymentError(tx('summa0DanKattaBolishi'));
      return;
    }

    setPaymentLoading(true);
    setPaymentError(null);
    try {
      const endpoint = isProvided ? '/finance/income' : '/finance/expense';
      await apiFetch(endpoint, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          accountId: selectedAccountId,
          counterpartyId: act.counterpartyId,
          amount: paymentAmount,
          currency: act.currency,
          ...(act.currency === 'USD' ? { exchangeRate: Number(act.exchangeRate) } : {}),
          sourceDocType: 'ServiceAct',
          sourceDocId: act.id,
          comment: paymentComment,
        }),
      });
      toast.success(
        isProvided
          ? tx('tolovQabulQilindi', { value: String(formatCurrency(paymentAmount, locale, act.currency)) })
          : tx('tolovAmalgaOshirildi', { value: String(formatCurrency(paymentAmount, locale, act.currency)) }),
      );
      setIsPaymentModalOpen(false);
      onRefresh();
      onClose();
    } catch (err) {
      setPaymentError(errorMessage(err) || (tx('tolovniAmalgaOshiribBolmadi')));
    } finally {
      setPaymentLoading(false);
    }
  };

  const status =
    act.status === 'POSTED'
      ? { variant: 'success' as const, text: tx('tasdiqlangan') }
      : act.status === 'DRAFT'
        ? { variant: 'warning' as const, text: tx('qoralama') }
        : { variant: 'error' as const, text: tx('bekorQilingan') };
  const pay =
    act.paymentStatus === 'PAID'
      ? { variant: 'success' as const, text: tx('tolangan') }
      : act.paymentStatus === 'PARTIALLY_PAID'
        ? { variant: 'warning' as const, text: tx('qismanTolangan') }
        : { variant: 'neutral' as const, text: tx('tolanmagan') };
  const cell: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--color-border-light)' };
  const head: React.CSSProperties = { padding: '8px 10px', fontWeight: 'var(--font-medium)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', borderBottom: '1px solid var(--color-border)' };
  const quietDanger: React.CSSProperties = { color: 'var(--color-error-700)', borderColor: 'var(--color-error-200)' };
  const money = (n: number | string | null | undefined) => formatCurrency(Number(n) || 0, locale, act.currency);

  const detailsFooter = (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', width: '100%' }}>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Button variant="danger-ghost" size="sm" onClick={() => void handleDeleteFromModal()} disabled={loading}>
          <Trash2 size={14} aria-hidden /> {tx('ochirish')}
        </Button>
        {isPosted && paid === 0 && (
          <Button variant="outline" size="sm" onClick={() => void handleCancel()} disabled={loading} style={quietDanger}>
            <XCircle size={14} aria-hidden /> {tx('aktniBekorQilish2')}
          </Button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Button variant="outline" size="sm" onClick={() => onPrint(act)}>
          <Printer size={14} aria-hidden /> {tx('chopEtish')}
        </Button>
        {isDraft && (
          <Button variant="outline" size="sm" onClick={() => { onClose(); onEdit(act); }}>
            <Edit size={14} aria-hidden /> {tx('tahrirlash')}
          </Button>
        )}
        {isPosted && paid === 0 && (
          <Button variant="outline" size="sm" onClick={() => void handleUnpostAndEdit()} disabled={loading}>
            <Edit size={14} aria-hidden /> {tx('tasdiqniBekorQilibTahrirlash')}
          </Button>
        )}
        {isDraft && (
          <Button variant="primary" size="sm" onClick={() => void handlePost()} loading={loading} loadingText={tx('tasdiqlanmoqda')}>
            <CheckCircle2 size={14} aria-hidden /> {tx('tasdiqlash')}
          </Button>
        )}
        {isPosted && remaining > 0 && (
          <Button variant="primary" size="sm" onClick={() => void handleOpenPayment()}>
            <Wallet size={14} aria-hidden /> {isProvided ? (tx('tolovQabulQilish')) : tx('yetkazibBeruvchigaTolash')}
          </Button>
        )}
      </div>
    </div>
  );

  const paymentFooter = (
    <>
      <Button type="button" variant="outline" onClick={() => setIsPaymentModalOpen(false)} disabled={paymentLoading}>
        <ArrowLeft size={14} aria-hidden /> {tx('aktgaQaytish')}
      </Button>
      <Button type="submit" form="service-act-payment" variant="primary" loading={paymentLoading} loadingText={tx('bajarilmoqda')} disabled={matchingPaymentAccounts.length === 0}>
        {isProvided ? (tx('tolovniQabulQilish')) : tx('tolash')}
      </Button>
    </>
  );

  return (
    <Modal icon={<FileText size={20} />}
      isOpen={isOpen}
      onClose={onClose}
      title={
        isPaymentModalOpen
          ? isProvided ? (tx('aktBoyichaTolov2', { actNumber: String(act.actNumber) })) : tx('aktBoyichaTolov3', { actNumber: String(act.actNumber) })
          : tx('xizmatAkti', { actNumber: String(act.actNumber) })
      }
      size="lg"
      footer={isPaymentModalOpen ? paymentFooter : detailsFooter}
      onSubmitShortcut={isPaymentModalOpen ? () => void handleSubmitPayment() : undefined}
    >
      {isPaymentModalOpen ? (
        <form id="service-act-payment" onSubmit={handleSubmitPayment} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {(paymentError || accountsError) && (
            <div role="alert" className="doc-banner is-error" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} aria-hidden style={{ flexShrink: 0 }} />
              <span>{paymentError || accountsError}</span>
            </div>
          )}
          <dl style={{ padding: 12, borderRadius: 'var(--radius-md)', background: 'var(--color-bg-tertiary)', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: 'var(--text-sm)' }}>
            <dt style={{ color: 'var(--color-text-secondary)' }}>{isProvided ? (tx('mijoz')) : tx('yetkazibBeruvchi')}</dt>
            <dd style={{ fontWeight: 'var(--font-medium)' }}>{act.counterparty?.name || '—'}</dd>
            <dt style={{ color: 'var(--color-text-secondary)' }}>{tx('tolanmaganQoldiq')}</dt>
            <dd style={{ fontWeight: 'var(--font-semibold)' }} className="tabular-nums">{money(remaining)}</dd>
            {act.currency === 'USD' && (
              <>
                <dt style={{ color: 'var(--color-text-secondary)' }}>{tx('aktKursi')}</dt>
                <dd className="tabular-nums">1 USD = {Number(act.exchangeRate)} UZS</dd>
              </>
            )}
          </dl>
          {accounts.length > 0 && matchingPaymentAccounts.length === 0 ? (
            <p className="doc-banner is-warning" role="note">
              {tx('dagiKassaYokiHisobYoq', { currency: String(act.currency) })}
            </p>
          ) : (
            <Select
              label={tx('kassaYokiHisob')}
              options={matchingPaymentAccounts.map((a) => ({
                value: a.id,
                label: `${typeof a.name === 'object' ? a.name[locale] || a.name.uz : a.name} (${CASH_ACCOUNT_TYPE_LABELS[a.accountType]?.[locale] ?? a.accountType}) — ${formatCurrency(Number(a.balance), locale, a.currency)}`,
              }))}
              value={selectedAccountId}
              onChange={(val) => setSelectedAccountId(val)}
              placeholder={tx('kassaniTanlang')}
            />
          )}
          <div>
            <label htmlFor="service-act-pay-amount" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', color: 'var(--color-text-secondary)', marginBottom: 4 }}>
              {tx('summa', { currency: String(act.currency) })}
            </label>
            <MoneyInput id="service-act-pay-amount" value={paymentAmount || ''} max={remaining} onValueChange={(value) => setPaymentAmount(Number(value) || 0)} />
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 4 }}>
              {tx('qismanTolashMumkin')}
            </p>
          </div>
          <Input label={tx('izoh')} type="text" value={paymentComment} onChange={(e) => setPaymentComment(e.target.value)} />
        </form>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          {error && (
            <div role="alert" className="doc-banner is-error" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} aria-hidden style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 'var(--space-3)' }}>
            {[
              {
                label: tx('turi'),
                value: (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {isProvided ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
                    {isProvided ? (tx('korsatilganXizmat')) : tx('olinganXizmat')}
                  </span>
                ),
              },
              { label: isProvided ? (tx('mijoz')) : tx('yetkazibBeruvchi'), value: act.counterparty?.name || '—' },
              { label: tx('sana'), value: formatDate(act.actDate, locale) },
              { label: tx('holati'), value: <Badge variant={status.variant}>{status.text}</Badge> },
            ].map((m) => (
              <div key={m.label} style={{ padding: 12, borderRadius: 'var(--radius-md)', background: 'var(--color-bg-tertiary)' }}>
                <dt style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{m.label}</dt>
                <dd style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)', marginTop: 2, overflowWrap: 'anywhere' }}>{m.value}</dd>
              </div>
            ))}
          </dl>

          {act.status !== 'DRAFT' && (
            <div style={{ padding: 'var(--space-4)', borderRadius: 'var(--radius-lg)', background: 'var(--color-bg-tertiary)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--text-sm)' }}>
                <span style={{ fontWeight: 'var(--font-medium)', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {tx('tolov')} <Badge variant={pay.variant}>{pay.text}</Badge>
                </span>
                <span className="tabular-nums" style={{ fontWeight: 'var(--font-semibold)' }}>{progressPercent}%</span>
              </div>
              <div role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label={tx('tolangan2')} style={{ height: 8, borderRadius: 'var(--radius-full)', background: 'var(--color-border)', overflow: 'hidden' }}>
                <div style={{ width: `${progressPercent}%`, height: '100%', borderRadius: 'var(--radius-full)', background: progressPercent >= 100 ? 'var(--color-success-600)' : 'var(--color-warning-500)' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                <span>{tx('tolangan3')}<strong className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{money(paid)}</strong></span>
                <span>{tx('qoldiq')}<strong className="tabular-nums" style={{ color: remaining > 0 ? 'var(--color-error-700)' : 'var(--color-text-primary)' }}>{money(remaining)}</strong></span>
              </div>
            </div>
          )}

          <section aria-labelledby="service-act-items">
            <h3 id="service-act-items" style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', marginBottom: 8 }}>
              {tx('xizmatlar')} ({act.items?.length || 0})
            </h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="app-table-stack" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)', textAlign: 'left' }}>
                <thead>
                  <tr>
                    <th scope="col" style={head}>{tx('xizmat')}</th>
                    <th scope="col" style={{ ...head, textAlign: 'right' }}>{tx('miqdor')}</th>
                    <th scope="col" style={{ ...head, textAlign: 'right' }}>{tx('narx')}</th>
                    <th scope="col" style={{ ...head, textAlign: 'right' }}>{tx('qqs')}</th>
                    <th scope="col" style={{ ...head, textAlign: 'right' }}>{tx('summa2')}</th>
                  </tr>
                </thead>
                <tbody>
                  {act.items?.map((item, idx: number) => (
                    <tr key={item.id || idx}>
                      <td data-primary style={cell}>
                        <span style={{ fontWeight: 'var(--font-medium)' }}>{idx + 1}. {item.serviceName}</span>
                        {item.description && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 2, fontWeight: 'var(--font-normal)' }}>{item.description}</span>}
                      </td>
                      <td data-label={tx('miqdor')} style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }} className="tabular-nums">{Number(item.quantity)} {unitLabel(item.unit, locale)}</td>
                      <td data-label={tx('narx')} style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }} className="tabular-nums">{money(item.unitPrice)}</td>
                      <td data-label={tx('qqs')} style={{ ...cell, textAlign: 'right' }} className="tabular-nums">{Number(item.vatRate) ? `${Number(item.vatRate)}%` : tx('qqssiz')}</td>
                      <td data-label={tx('summa2')} style={{ ...cell, textAlign: 'right', fontWeight: 'var(--font-semibold)', whiteSpace: 'nowrap' }} className="tabular-nums">{money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl style={{ marginTop: 'var(--space-3)', marginLeft: 'auto', maxWidth: 320, display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px', fontSize: 'var(--text-sm)' }}>
              <dt style={{ color: 'var(--color-text-secondary)' }}>{tx('qqssiz2')}</dt>
              <dd className="tabular-nums" style={{ textAlign: 'right' }}>{money(act.subtotal)}</dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>{tx('qqs')}</dt>
              <dd className="tabular-nums" style={{ textAlign: 'right' }}>{money(act.vatAmount)}</dd>
              <dt style={{ fontWeight: 'var(--font-semibold)', borderTop: '1px solid var(--color-border)', paddingTop: 4 }}>{tx('jami')}</dt>
              <dd className="tabular-nums" style={{ textAlign: 'right', fontWeight: 'var(--font-bold)', borderTop: '1px solid var(--color-border)', paddingTop: 4 }}>{money(act.totalAmount)}</dd>
            </dl>
          </section>

          {act.payments && act.payments.length > 0 && (
            <section aria-labelledby="service-act-payments">
              <h3 id="service-act-payments" style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={14} aria-hidden /> {tx('tolovlar')}
              </h3>
              <div style={{ overflowX: 'auto' }}>
                <table className="app-table-stack" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)', textAlign: 'left' }}>
                  <thead>
                    <tr>
                      <th scope="col" style={head}>{tx('sana')}</th>
                      <th scope="col" style={head}>{tx('kassa')}</th>
                      <th scope="col" style={head}>{tx('izoh')}</th>
                      <th scope="col" style={{ ...head, textAlign: 'right' }}>{tx('summa2')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {act.payments.map((p) => (
                      <tr key={p.id}>
                        <td data-primary style={cell}>{formatDate(p.transactionDate, locale)}</td>
                        <td data-label={tx('kassa')} style={cell}>{typeof p.account?.name === 'object' ? p.account.name[locale] || p.account.name.uz : p.account?.name || '—'}</td>
                        <td data-label={tx('izoh')} style={{ ...cell, color: 'var(--color-text-secondary)' }}>{p.comment || '—'}</td>
                        <td data-label={tx('summa2')} style={{ ...cell, textAlign: 'right', fontWeight: 'var(--font-semibold)' }} className="tabular-nums">{formatCurrency(Number(p.amount), locale, p.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {act.notes && (
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', background: 'var(--color-bg-tertiary)', fontSize: 'var(--text-sm)' }}>
              <span style={{ fontWeight: 'var(--font-medium)', display: 'block', marginBottom: 2 }}>{tx('izoh')}</span>
              <p style={{ color: 'var(--color-text-secondary)' }}>{act.notes}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
