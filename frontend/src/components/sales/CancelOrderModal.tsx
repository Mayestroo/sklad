'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale } from 'next-intl';
import { apiFetch } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, type SelectOption } from '@/components/ui/Select';
import { formatCurrency, errorMessage } from '@/lib/utils';
import { XCircle, AlertCircle } from 'lucide-react';
import type { CashAccount } from '@shared/types';

interface CancelOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: {
    id: string;
    orderNumber: string;
    currency: string;
    paidAmount: number | string;
  } | null;
  onSuccess: () => void;
}

export function CancelOrderModal({
  isOpen,
  onClose,
  order,
  onSuccess,
}: CancelOrderModalProps) {
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const [reason, setReason] = useState('');
  const [paymentAction, setPaymentAction] = useState<'KEEP_ADVANCE' | 'REFUND'>('KEEP_ADVANCE');
  const [refundCashAccountId, setRefundCashAccountId] = useState('');
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const paidAmount = Number(order?.paidAmount ?? 0);
  const hasPayment = paidAmount > 0;

  useEffect(() => {
    if (!isOpen || !token || !company || !order || !hasPayment) return;
    let active = true;
    apiFetch<CashAccount[] | { data?: CashAccount[] }>('/finance/accounts', {
      token,
      tenantId: company.id,
      locale,
    })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res.data || [];
        const compatible = list.filter(
          (acc) => acc.isActive !== false && acc.currency === order.currency,
        );
        setCashAccounts(compatible);
        if (compatible.length > 0) setRefundCashAccountId(compatible[0].id);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOpen, token, company, locale, order, hasPayment]);

  if (!order) return null;

  const accountOptions: SelectOption[] = cashAccounts.map((acc) => ({
    value: acc.id,
    label: `${acc.name[locale] || acc.name.uz || acc.name.ru} (${formatCurrency(Number(acc.balance), locale, acc.currency)})`,
  }));

  const handleClose = () => {
    setReason('');
    setPaymentAction('KEEP_ADVANCE');
    setRefundCashAccountId('');
    setError('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError(
        locale === 'ru'
          ? 'Укажите причину отмены заказа.'
          : 'Buyurtmani bekor qilish sababini kiriting.',
      );
      return;
    }
    if (hasPayment && paymentAction === 'REFUND' && !refundCashAccountId) {
      setError(
        locale === 'ru'
          ? 'Выберите счёт для возврата оплаты.'
          : 'Pulni qaytarish uchun kassa yoki bank hisobini tanlang.',
      );
      return;
    }

    setLoading(true);
    setError('');
    try {
      await apiFetch(`/sales/orders/${order.id}/cancel`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          reason: reason.trim(),
          ...(hasPayment ? { paymentAction } : {}),
          ...(hasPayment && paymentAction === 'REFUND'
            ? { refundCashAccountId }
            : {}),
        }),
      });
      handleClose();
      onSuccess();
    } catch (err) {
      setError(
        errorMessage(err) ||
          (locale === 'ru'
            ? 'Ошибка при отмене заказа'
            : 'Buyurtmani bekor qilishda xatolik'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      icon={<XCircle size={20} />}
      tone="error"
      isOpen={isOpen}
      onClose={handleClose}
      title={
        locale === 'ru'
          ? `Отмена заказа ${order.orderNumber}`
          : `Buyurtmani bekor qilish: ${order.orderNumber}`
      }
      size="md"
      footer={
        <>
          <Button
            data-dialog-cancel
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={loading}
          >
            {locale === 'ru' ? 'Назад' : 'Orqaga'}
          </Button>
          <Button
            type="submit"
            form="cancel-order-modal-form"
            variant="danger"
            loading={loading}
          >
            {locale === 'ru' ? 'Отменить заказ' : 'Bekor qilishni tasdiqlash'}
          </Button>
        </>
      }
    >
      <form
        id="cancel-order-modal-form"
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
      >
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {locale === 'ru'
              ? 'Резерв товара на складе будет освобождён. Все записи сохраняются в истории (без скрытого удаления).'
              : 'Ombordagi zaxira bo‘shatiladi. Barcha yozuvlar tarixda saqlanadi (hech narsa jimgina o‘chirilmaydi).'}
          </span>
        </div>

        {error && (
          <div role="alert" className="doc-banner is-error">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="cancel-order-reason"
            style={{
              display: 'block',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              color: 'var(--color-text-secondary)',
              marginBottom: 4,
            }}
          >
            {locale === 'ru' ? 'Причина отмены *' : 'Bekor qilish sababi *'}
          </label>
          <textarea
            id="cancel-order-reason"
            required
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              locale === 'ru'
                ? 'Например: клиент отказался от заказа'
                : 'Masalan: mijoz buyurtmadan voz kechdi'
            }
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-primary)',
              color: 'var(--color-text-primary)',
              fontSize: 'var(--text-sm)',
              resize: 'vertical',
            }}
          />
        </div>

        {hasPayment && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
              padding: 'var(--space-3)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-subtle)',
            }}
          >
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
              {locale === 'ru'
                ? `По заказу получена оплата: ${formatCurrency(paidAmount, locale, order.currency)}`
                : `Buyurtma bo‘yicha to‘lov olingan: ${formatCurrency(paidAmount, locale, order.currency)}`}
            </div>

            <label
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
                cursor: 'pointer',
                fontSize: 'var(--text-sm)',
              }}
            >
              <input
                type="radio"
                name="cancel-payment-action"
                checked={paymentAction === 'KEEP_ADVANCE'}
                onChange={() => setPaymentAction('KEEP_ADVANCE')}
                style={{ marginTop: 3 }}
              />
              <span>
                <strong>
                  {locale === 'ru'
                    ? 'Оставить как аванс клиента'
                    : 'Avansni mijoz hisobida qoldirish'}
                </strong>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {locale === 'ru'
                    ? 'Деньги останутся на балансе клиента для следующих заказов.'
                    : 'Pul mijoz hisobida avans bo‘lib turadi va keyingi buyurtmalarga ishlatiladi.'}
                </div>
              </span>
            </label>

            <label
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
                cursor: 'pointer',
                fontSize: 'var(--text-sm)',
              }}
            >
              <input
                type="radio"
                name="cancel-payment-action"
                checked={paymentAction === 'REFUND'}
                onChange={() => setPaymentAction('REFUND')}
                style={{ marginTop: 3 }}
              />
              <span>
                <strong>
                  {locale === 'ru' ? 'Вернуть деньги' : 'Pulni qaytarish'}
                </strong>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {locale === 'ru'
                    ? 'В Финансах будет создан расход возврата (сторно).'
                    : 'Moliyada qaytarish chiqimi yaratiladi (storno).'}
                </div>
              </span>
            </label>

            {paymentAction === 'REFUND' && (
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    color: 'var(--color-text-secondary)',
                    marginBottom: 4,
                  }}
                >
                  {locale === 'ru' ? 'Касса / счёт возврата *' : 'Qaytarish kassasi / hisobi *'}
                </label>
                <Select
                  options={accountOptions}
                  value={refundCashAccountId}
                  onChange={setRefundCashAccountId}
                  placeholder={locale === 'ru' ? 'Выберите счёт' : 'Hisobni tanlang'}
                />
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
