'use client';

import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { DOCUMENT_STATUS_LABELS, statusLabel } from '@/lib/constants/statuses';
import { FileText } from 'lucide-react';
import type { SalesOrderInvoiceRef } from './types';
import { useTranslations } from 'next-intl';

export interface OrderCalculations {
  subtotal: number;
  totalDiscount: number;
  totalVat: number;
  additionalCharge: number;
  additionalChargeVat: number;
  grandTotal: number;
  paid: number;
  remaining: number;
  minRequired: number;
  minNeededForDispatch: number;
}

export interface OrderTotalsSummaryProps {
  locale: 'uz' | 'ru';
  currency: string;
  calculations: OrderCalculations;
  paymentCondition: 'PREPAID_100' | 'PARTIAL' | 'CREDIT';
  requiredPaymentPercent: number;
  salesInvoices?: SalesOrderInvoiceRef[];
}

export function OrderTotalsSummary({
  locale,
  currency,
  calculations,
  paymentCondition,
  requiredPaymentPercent,
  salesInvoices,
}: OrderTotalsSummaryProps) {
  const tr = useTranslations('screens.OrderTotalsSummary');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <Card style={{ padding: 'var(--space-5)', width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }} aria-live="polite">
        <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)', borderBottom: '1px solid var(--color-border-light)', paddingBottom: 'var(--space-2)' }}>
          {tr('buyurtmaHisobi')}
        </h3>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
          <span>{tr('tovarlarSummasi')}</span>
          <span className="tabular-nums font-medium">{currency ? formatCurrency(calculations.subtotal, locale, currency) : '—'}</span>
        </div>

        {calculations.totalDiscount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span>{tr('chegirma')}</span>
            <span className="tabular-nums font-medium">− {currency ? formatCurrency(calculations.totalDiscount, locale, currency) : '—'}</span>
          </div>
        )}

        {calculations.additionalCharge > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span>{tr('qoshimchaSumma')}</span>
            <span className="tabular-nums font-medium">{currency ? formatCurrency(calculations.additionalCharge, locale, currency) : '—'}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
          <span>{tr('qqs')}</span>
          <span className="tabular-nums font-medium">{currency ? formatCurrency(calculations.totalVat, locale, currency) : '—'}</span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-primary)' }}>
          <span>{tr('buyurtmaSummasi')}</span>
          <span className="tabular-nums font-medium">{currency ? formatCurrency(calculations.grandTotal, locale, currency) : '—'}</span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-success-700)' }}>
          <span>{tr('tolanganAvans')}</span>
          <span className="tabular-nums font-medium">{currency ? formatCurrency(calculations.paid, locale, currency) : '—'}</span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)', borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
          <span>{tr('qoldiqTolov')}</span>
          <span className="tabular-nums" style={{ color: calculations.remaining > 0 ? 'var(--color-error-700)' : 'var(--color-success-700)' }}>
            {currency ? formatCurrency(calculations.remaining, locale, currency) : '—'}
          </span>
        </div>

        {/* Dispatch Gate Widget */}
        <div style={{ padding: '12px', backgroundColor: 'var(--color-bg-subtle)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', marginTop: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
            {tr('jonatishTalabiDispatchGate')}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>
            {paymentCondition === 'PREPAID_100' && (tr('n100TolovTalabQilinadi'))}
            {paymentCondition === 'PARTIAL' && (tr('minTolovTalabQilinadi', { requiredPaymentPercent: String(requiredPaymentPercent), value: String(formatCurrency(calculations.minRequired, locale, currency)) }))}
            {paymentCondition === 'CREDIT' && (tr('nasiyaKreditAvanssizJonatishRuxsat'))}
          </div>

          {calculations.minNeededForDispatch > 0 && paymentCondition !== 'CREDIT' ? (
            <div style={{ fontSize: '11px', color: 'var(--color-error-700)', marginTop: 4, fontWeight: 600 }}>
              {tr('jonatishUchunYanaTolanishiKerak', { value: String(formatCurrency(calculations.minNeededForDispatch, locale, currency)) })}
            </div>
          ) : (
            <div style={{ fontSize: '11px', color: 'var(--color-success-700)', marginTop: 4, fontWeight: 600 }}>
              {tr('jonatishShartiBajarilgan')}
            </div>
          )}
        </div>

        {/* Linked Dispatches / Sales Invoices */}
        {salesInvoices && salesInvoices.length > 0 && (
          <div style={{ padding: '12px', backgroundColor: 'var(--color-bg-subtle)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', marginTop: 'var(--space-3)' }}>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <FileText size={14} />
              {tr('chiqimFakturalari')} ({salesInvoices.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {salesInvoices.map((inv) => (
                <div
                  key={inv.id}
                  style={{
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-bg-primary)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border-light)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 'var(--text-xs)',
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>{inv.invoiceNumber}</span>
                    <div style={{ color: 'var(--color-text-secondary)', fontSize: '11px' }}>
                      {formatDate(inv.createdAt, locale)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 600 }} className="tabular-nums">
                      {formatCurrency(Number(inv.totalAmount), locale, currency)}
                    </div>
                    <Badge variant={statusLabel(DOCUMENT_STATUS_LABELS, inv.status, locale).variant}>
                      {statusLabel(DOCUMENT_STATUS_LABELS, inv.status, locale).text}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
