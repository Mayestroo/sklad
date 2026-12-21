'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Package,
  Upload,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Checkbox } from '@/components/ui/Checkbox';
import { CURRENCY_OPTIONS, formatCurrency, formatNumber, LEDGER_CURRENCY } from '@/lib/utils';
import { localIsoDate } from '@/lib/date-range';
import { useConfirm } from '@/context/ConfirmContext';
import type { ImportResultResponse, ImportSessionSummary } from '@shared/types';

interface StepConfirmResultProps {
  session: ImportSessionSummary;
  suppliers: Array<{ id: string; name: string }>;
  warehouses: Array<{ id: string; label: string }>;
  defaultSupplierId: string;
  defaultWarehouseId: string;
  confirming: boolean;
  result: ImportResultResponse | null;
  onConfirm: (payload: {
    supplierId: string;
    warehouseId: string;
    docDate: string;
    supplierDocNumber?: string;
    supplierDocDate?: string;
    currency: string;
    exchangeRate?: number;
    vatIncluded: boolean;
    vatRate?: number;
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
    paymentDueDate?: string;
    comment?: string;
    skipErrors: boolean;
    allowDuplicate: boolean;
    saveTemplate: boolean;
    templateName?: string;
  }) => Promise<void>;
  onBack: () => void;
  onStartAnother: () => void;
}

export function StepConfirmResult({
  session,
  suppliers,
  warehouses,
  defaultSupplierId,
  defaultWarehouseId,
  confirming,
  result,
  onConfirm,
  onBack,
  onStartAnother,
}: StepConfirmResultProps) {
  const t = useTranslations('purchaseImport');
  const locale = useLocale() as 'uz' | 'ru';
  const confirm = useConfirm();

  const initialCurrency =
    (session.detectedCurrencies.length === 1 && session.detectedCurrencies[0]) ||
    session.settings.currency ||
    '';

  const [supplierId, setSupplierId] = useState(defaultSupplierId || session.supplierId || '');
  const [warehouseId, setWarehouseId] = useState(defaultWarehouseId || session.warehouseId || '');
  const [docDate, setDocDate] = useState(localIsoDate(new Date()));
  const [supplierDocNumber, setSupplierDocNumber] = useState(session.supplierDocNumber ?? '');
  const [supplierDocDate, setSupplierDocDate] = useState(session.supplierDocDate ?? '');
  const [currency, setCurrency] = useState(initialCurrency);
  const [exchangeRate, setExchangeRate] = useState('');
  const [vatIncluded, setVatIncluded] = useState(Boolean(session.settings.vatIncluded));
  const [vatRate, setVatRate] = useState('12');
  const [paymentStatus, setPaymentStatus] = useState<'UNPAID' | 'PARTIALLY_PAID' | 'PAID'>('UNPAID');
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [comment, setComment] = useState('');
  const [saveTemplate, setSaveTemplate] = useState(!session.templateId);
  const [templateName, setTemplateName] = useState('');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = useCallback(async () => {
    setLocalError(null);
    if (!supplierId) {
      setLocalError(t('supplierRequired'));
      return;
    }
    if (!warehouseId) {
      setLocalError(t('warehouseRequired'));
      return;
    }
    if (!currency) {
      setLocalError(t('currencyRequired'));
      return;
    }
    if (currency !== LEDGER_CURRENCY) {
      const rateNum = Number(exchangeRate);
      if (!exchangeRate || !Number.isFinite(rateNum) || rateNum <= 0) {
        setLocalError(t('exchangeRateRequired'));
        return;
      }
    }
    if (session.duplicateWarning && !allowDuplicate) {
      setLocalError(t('confirmDuplicateFirst'));
      return;
    }

    let skipErrors = false;
    if (session.counts.error > 0) {
      const ok = await confirm({
        title: t('skipErrorsTitle'),
        description: t('skipErrorsConfirm', { count: session.counts.error }),
        variant: 'warning',
        confirmText: t('continue'),
        cancelText: t('cancel'),
      });
      if (!ok) return;
      skipErrors = true;
    }

    await onConfirm({
      supplierId,
      warehouseId,
      docDate,
      supplierDocNumber: supplierDocNumber.trim() || undefined,
      supplierDocDate: supplierDocDate || undefined,
      currency,
      exchangeRate: currency === LEDGER_CURRENCY ? 1 : Number(exchangeRate),
      vatIncluded,
      vatRate: vatIncluded ? Number(vatRate) || 12 : 0,
      paymentStatus,
      paymentDueDate: paymentDueDate || undefined,
      comment: comment.trim() || undefined,
      skipErrors,
      allowDuplicate,
      saveTemplate,
      templateName: templateName.trim() || undefined,
    });
  }, [
    allowDuplicate,
    comment,
    confirm,
    currency,
    docDate,
    exchangeRate,
    onConfirm,
    paymentDueDate,
    paymentStatus,
    saveTemplate,
    session.counts.error,
    session.duplicateWarning,
    supplierDocDate,
    supplierDocNumber,
    supplierId,
    t,
    templateName,
    vatIncluded,
    vatRate,
    warehouseId,
  ]);

  // Ctrl+Enter / Cmd+Enter confirms the import (TZ §13)
  useEffect(() => {
    if (result || confirming) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [result, confirming, handleSubmit]);

  if (result) {
    return (
      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', alignItems: 'center', textAlign: 'center', padding: '40px 24px' }}>
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: '9999px',
            background: 'var(--color-success-50)',
            color: 'var(--color-success-600)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CheckCircle2 size={36} aria-hidden />
        </div>

        <div>
          <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', marginBottom: 8 }}>
            {t('resultTitle', { docNumber: result.docNumber })}
          </h2>
          <p style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)' }}>
            {t('resultSummary', {
              saved: result.savedRows,
              matched: result.matchedCount,
              created: result.createdProductsCount,
              qty: formatNumber(result.totalQuantity),
              total: formatCurrency(result.totalAmount, locale, result.currency),
            })}
          </p>
          {result.skippedErrorRows > 0 && (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-warning-700)', marginTop: 6 }}>
              {t('resultSkippedErrors', { count: result.skippedErrorRows })}
            </p>
          )}
          {result.templateSaved && (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-success-700)', marginTop: 6 }}>
              {t('templateSavedNotice')}
            </p>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
          <Link href={`/purchases/${result.receiptId}`} style={buttonStyle('primary')}>
            <ExternalLink size={16} aria-hidden /> {t('openReceipt')}
          </Link>
          {result.createdProductsCount > 0 && (
            <Link href="/products" style={buttonStyle('secondary')}>
              <Package size={16} aria-hidden /> {t('viewCreatedProducts')} ({result.createdProductsCount})
            </Link>
          )}
          <Button variant="ghost" onClick={onStartAnother}>
            <Upload size={16} aria-hidden /> {t('importAnother')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {session.duplicateWarning && (
        <div className="pi-banner pi-banner-warning" role="alert">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} aria-hidden />
              <strong>
                {t('duplicateWarning', {
                  date: session.duplicateWarning.docDate.slice(0, 10),
                  docNumber: session.duplicateWarning.docNumber,
                })}
              </strong>
            </div>
            <Checkbox
              checked={allowDuplicate}
              onChange={(e) => setAllowDuplicate(e.target.checked)}
              label={t('allowDuplicateCheckbox')}
            />
          </div>
        </div>
      )}

      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)' }}>
          {t('step4Heading')}
        </h2>

        <div className="pi-grid-2">
          <Select
            label={`${t('supplierLabel')} *`}
            placeholder={t('selectSupplier')}
            value={supplierId}
            onChange={(v) => setSupplierId(v)}
            options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
            searchable
          />
          <Select
            label={`${t('warehouseLabel')} *`}
            placeholder={t('selectWarehouse')}
            value={warehouseId}
            onChange={(v) => setWarehouseId(v)}
            options={warehouses.map((w) => ({ value: w.id, label: w.label }))}
          />
          <DatePicker
            label={t('docDateLabel')}
            value={docDate}
            onChange={(v) => setDocDate(v)}
          />
          <Select
            label={`${t('currencyLabel')} *`}
            placeholder={t('selectCurrency')}
            value={currency}
            onChange={(v) => setCurrency(v)}
            options={CURRENCY_OPTIONS}
          />
          {currency && currency !== LEDGER_CURRENCY && (
            <Input
              label={`${t('exchangeRateLabel', { currency })} *`}
              type="number"
              step="any"
              placeholder="12500"
              value={exchangeRate}
              onChange={(e) => setExchangeRate(e.target.value)}
            />
          )}
          <Input
            label={t('supplierDocNumberLabel')}
            value={supplierDocNumber}
            onChange={(e) => setSupplierDocNumber(e.target.value)}
          />
          <DatePicker
            label={t('supplierDocDateLabel')}
            value={supplierDocDate}
            onChange={(v) => setSupplierDocDate(v)}
          />
          <Select
            label={t('paymentStatusLabel')}
            value={paymentStatus}
            onChange={(v) =>
              setPaymentStatus(v as 'UNPAID' | 'PARTIALLY_PAID' | 'PAID')
            }
            options={[
              { value: 'UNPAID', label: t('payUnpaid') },
              { value: 'PARTIALLY_PAID', label: t('payPartial') },
              { value: 'PAID', label: t('payPaid') },
            ]}
          />
          <DatePicker
            label={t('paymentDueDateLabel')}
            value={paymentDueDate}
            onChange={(v) => setPaymentDueDate(v)}
          />
        </div>

        <div className="pi-grid-2">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Checkbox
              checked={vatIncluded}
              onChange={(e) => setVatIncluded(e.target.checked)}
              label={t('vatIncludedCheckbox')}
            />
            {vatIncluded && (
              <Input
                label={t('vatRateLabel')}
                type="number"
                step="any"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
              />
            )}
          </div>
          <Input
            label={t('commentLabel')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>

        <div
          style={{
            padding: 14,
            background: 'var(--color-bg-tertiary)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <Checkbox
            checked={saveTemplate}
            onChange={(e) => setSaveTemplate(e.target.checked)}
            label={t('saveTemplateCheckbox')}
          />
          {saveTemplate && (
            <Input
              label={t('templateNameLabel')}
              placeholder={t('templateNamePlaceholder')}
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
            />
          )}
        </div>

        {localError && (
          <div className="pi-banner pi-banner-error" role="alert">
            {localError}
          </div>
        )}
      </div>

      {/* Totals summary box */}
      <div className="pi-card">
        <div className="pi-grid-3">
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {t('summaryRows')}
            </div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)' }}>
              {session.counts.active - session.counts.error}
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginLeft: 8 }}>
                ({t('status_MATCHED')}: {session.counts.matched}, {t('status_NEW')}: {session.counts.new})
              </span>
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {t('attachedFile')}
            </div>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)' }}>
              {session.fileName}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {t('totalSum')}
            </div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)' }} className="tabular-nums">
              {session.totalsByCurrency.map((tc) =>
                tc.currency !== '—'
                  ? formatCurrency(tc.amount, locale, tc.currency)
                  : formatNumber(tc.amount),
              ).join(' · ')}
            </div>
          </div>
        </div>
      </div>

      <div className="pi-footer-bar">
        <Button variant="secondary" onClick={onBack}>
          {t('back')}
        </Button>
        <Button
          loading={confirming}
          loadingText={t('savingReceipt')}
          title="Ctrl+Enter"
          aria-keyshortcuts="Control+Enter"
          onClick={() => void handleSubmit()}
        >
          <CheckCircle2 size={16} aria-hidden /> {t('saveReceipt')}
        </Button>
      </div>
    </div>
  );
}
