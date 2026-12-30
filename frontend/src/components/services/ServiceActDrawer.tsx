'use client';

import { QuantityInput } from '@/components/ui/QuantityInput';
import { MoneyInput } from '@/components/ui/MoneyInput';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { buildServiceActPayload } from '@/lib/service-act';
import { CURRENCY_OPTIONS, formatCurrency, errorMessage, LEDGER_CURRENCY } from '@/lib/utils';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Plus, Trash2, AlertCircle, FileText, CheckCircle2, UserPlus } from 'lucide-react';
import { CreateCounterpartyDrawer } from '@/components/counterparties/CreateCounterpartyDrawer';
import { toast } from '@/context/ToastContext';
import type { ServiceActDetail } from '@/lib/service-act';
import type { Counterparty, CounterpartyType, Product } from '@shared/types';
import { localIsoDate } from '@/lib/date-range';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { useSyncOnChange } from '@/lib/useSyncOnChange';

interface ServiceActDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialData?: ServiceActDetail | null;
  defaultType?: 'PROVIDED' | 'RECEIVED';
}

interface FormItem {
  id?: string;
  productId?: string;
  serviceName: string;
  description?: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
}

const UNIT_OPTIONS = [
  { value: 'piece', label: 'dona / шт' },
  { value: 'hour', label: 'soat / час' },
  { value: 'km', label: 'km / км' },
  { value: 'trip', label: 'reys / рейс' },
  { value: 'month', label: 'oy / месяц' },
  { value: 'sq_m', label: 'm² / кв.м' },
  { value: 'service', label: 'xizmat / услуга' },
];

const EMPTY_PRODUCTS: Product[] = [];

export function ServiceActDrawer({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  defaultType = 'PROVIDED',
}: ServiceActDrawerProps) {
  const tr = useTranslations('screens.ServiceActDrawer');
  const locale = useLocale() as 'uz' | 'ru';
  const isRu = locale === 'ru';
  const { token, company } = useAuth();

  const [type, setType] = useState<'PROVIDED' | 'RECEIVED'>(defaultType);
  const [counterpartyId, setCounterpartyId] = useState('');
  const [actDate, setActDate] = useState(localIsoDate(new Date()));
  const [currency, setCurrency] = useState(initialData?.currency || '');
  // Empty until the user enters a rate: a foreign-currency act must never default to 1
  const [exchangeRate, setExchangeRate] = useState<number | ''>('');
  const [externalNumber, setExternalNumber] = useState('');
  const [externalDate, setExternalDate] = useState('');
  const [notes, setNotes] = useState('');

  const [items, setItems] = useState<FormItem[]>([
    {
      serviceName: '',
      description: '',
      unit: 'piece',
      quantity: 1,
      unitPrice: 0,
      vatRate: 0,
    },
  ]);

  const counterpartiesQuery = useApiQuery<Counterparty[]>('/sales/counterparties', { enabled: isOpen });
  // Catalog services (products of type SERVICE)
  const servicesQuery = useApiQuery<Product[]>('/inventory/products?type=SERVICE', { enabled: isOpen });
  const servicesCatalog = servicesQuery.data ?? EMPTY_PRODUCTS;
  // A counterparty created from this drawer is shown before the list reloads.
  const [addedCounterparties, setAddedCounterparties] = useState<Counterparty[]>([]);
  const counterparties = useMemo(() => {
    const loaded = counterpartiesQuery.data ?? [];
    return [...addedCounterparties.filter((a) => !loaded.some((c) => c.id === a.id)), ...loaded];
  }, [addedCounterparties, counterpartiesQuery.data]);
  const invalidateApi = useInvalidateApi();
  const [loading, setLoading] = useState<false | 'draft' | 'post'>(false);
  const [error, setError] = useState<string | null>(null);
  const [createCounterpartyOpen, setCreateCounterpartyOpen] = useState(false);
  /** Set once the act exists: a post that fails after saving must not create it a second time. */
  const [savedId, setSavedId] = useState<string | null>(null);

  useSyncOnChange([isOpen, initialData, defaultType], () => {
    if (!isOpen) return;

    // Reset or populate initial data
    if (initialData) {
      setType(initialData.type || defaultType);
      setCounterpartyId(initialData.counterpartyId || '');
      setActDate(
        initialData.actDate
          ? new Date(initialData.actDate).toISOString().split('T')[0]
          : localIsoDate(new Date()),
      );
      setCurrency(initialData.currency || '');
      setExchangeRate(initialData.exchangeRate != null ? Number(initialData.exchangeRate) : '');
      setExternalNumber(initialData.externalNumber || '');
      setExternalDate(
        initialData.externalDate
          ? new Date(initialData.externalDate).toISOString().split('T')[0]
          : '',
      );
      setNotes(initialData.notes || '');

      if (initialData.items && initialData.items.length > 0) {
        setItems(
          initialData.items.map((i) => ({
            productId: i.productId || undefined,
            serviceName: i.serviceName || '',
            description: i.description || '',
            unit: i.unit || 'piece',
            quantity: Number(i.quantity) || 1,
            unitPrice: Number(i.unitPrice) || 0,
            vatRate: Number(i.vatRate) || 0,
          })),
        );
      }
    } else {
      setType(defaultType);
      setCounterpartyId('');
      setActDate(localIsoDate(new Date()));
      setCurrency('');
      setExchangeRate('');
      setExternalNumber('');
      setExternalDate('');
      setNotes('');
      setItems([
        {
          serviceName: '',
          description: '',
          unit: 'piece',
          quantity: 1,
          unitPrice: 0,
          vatRate: 0,
        },
      ]);
    }
    setError(null);
    setSavedId(initialData?.id ?? null);
  });
  const loadError = counterpartiesQuery.error ?? servicesQuery.error;
  const shownError = error ?? loadError?.message ?? null;

  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // The message is at the top of a long form: bring it into view.
  useEffect(() => {
    if (shownError) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [shownError]);

  const handleAddItem = () => {
    setItems([
      ...items,
      {
        serviceName: '',
        description: '',
        unit: 'piece',
        quantity: 1,
        unitPrice: 0,
        vatRate: 0,
      },
    ]);
  };

  const handleRemoveItem = (idx: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== idx));
  };

  const handleItemChange = (idx: number, field: keyof FormItem, value: FormItem[keyof FormItem]) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx], [field]: value };

    // If selecting a catalog service, auto-fill unitPrice and unit
    if (field === 'productId' && value) {
      const found = servicesCatalog.find((s) => s.id === value);
      if (found) {
        const nameUz = typeof found.name === 'object' ? found.name.uz || found.name.ru : found.name;
        updated[idx].serviceName = nameUz || updated[idx].serviceName;
        updated[idx].unitPrice = Number(found.salePrice) || Number(found.costPrice) || 0;
        updated[idx].vatRate = Number(found.vatRate) || 0;
        if (found.unitOfMeasure) {
          updated[idx].unit = found.unitOfMeasure;
        }
      }
    }

    setItems(updated);
  };

  // Calculations
  const calculatedRows = items.map((item) => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unitPrice) || 0;
    const subtotal = qty * price;
    const vatRate = Number(item.vatRate) || 0;
    const vatAmount = (subtotal * vatRate) / 100;
    const total = subtotal + vatAmount;
    return { subtotal, vatAmount, total };
  });

  const totalSubtotal = calculatedRows.reduce((s, r) => s + r.subtotal, 0);
  const totalVat = calculatedRows.reduce((s, r) => s + r.vatAmount, 0);
  const grandTotal = calculatedRows.reduce((s, r) => s + r.total, 0);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The footer button that submitted says what to do; Ctrl+Enter (no button) saves and posts.
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const mode: 'draft' | 'post' = submitter?.dataset.mode === 'draft' ? 'draft' : 'post';
    const built = buildServiceActPayload(
      { type, counterpartyId, actDate, currency, exchangeRate, externalNumber, externalDate, notes, items },
      locale,
    );
    if (!built.ok) {
      setError(built.error);
      return;
    }
    const payload = built.payload;

    setLoading(mode);
    setError(null);

    const request = { token: token || undefined, tenantId: company?.id, locale };
    let id = savedId;
    try {
      if (id) {
        await apiFetch(`/services/${id}`, { ...request, method: 'PUT', body: JSON.stringify(payload) });
      } else {
        const created = await apiFetch<{ id: string }>('/services', { ...request, method: 'POST', body: JSON.stringify(payload) });
        id = created.id;
        setSavedId(id);
      }
    } catch (err) {
      setError(errorMessage(err) || (tr('aktniSaqlabBolmadi')));
      setLoading(false);
      return;
    }

    if (mode === 'post') {
      try {
        await apiFetch(`/services/${id}/post`, { ...request, method: 'POST' });
      } catch (err) {
        // Saved as a draft but not posted: say so and keep the form open to fix it.
        onSuccess();
        setError(
          (tr('aktQoralamaSifatidaSaqlandiLekin')) +
            (errorMessage(err) || (tr('tasdiqlashdaXatolik'))),
        );
        setLoading(false);
        return;
      }
      toast.success(tr('aktTasdiqlandi'));
    } else {
      toast.success(tr('qoralamaSaqlandi'));
    }
    setLoading(false);
    onSuccess();
    onClose();
  };

  const handleCounterpartyCreated = (created: { id: string; name: string; type: CounterpartyType }) => {
    setAddedCounterparties((prev) => [created as Counterparty, ...prev.filter((c) => c.id !== created.id)]);
    void invalidateApi('/sales/counterparties');
    setCounterpartyId(created.id);
  };

  const addCounterpartyLabel = type === 'PROVIDED'
    ? tr('mijozQoshish')
    : tr('yetkazibBeruvchiQoshish');

  const counterpartyOptions = counterparties.map((c) => ({
    value: c.id,
    label: c.inn ? `${c.name} (${c.inn})` : c.name,
  }));

  const serviceCatalogOptions = [
    { value: '', label: tr('erkinXizmatNominiKiriting') },
    ...servicesCatalog.map((s) => ({
      value: s.id,
      label: typeof s.name === 'object' ? (isRu ? s.name.ru || s.name.uz : s.name.uz || s.name.ru) : s.name,
    })),
  ];

  const labelStyle: React.CSSProperties = { display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', color: 'var(--color-text-secondary)', marginBottom: 4 };
  const money = (n: number) => (currency ? formatCurrency(n, locale, currency) : '—');

  return (
    <>
    <Drawer icon={<FileText size={20} />}
      isOpen={isOpen}
      onClose={onClose}
      title={
        initialData?.id
          ? tr('akti', { actNumber: String(initialData.actNumber) })
          : type === 'PROVIDED'
            ? tr('yangiKorsatilganXizmatAkti')
            : tr('yangiOlinganXizmatAkti')
      }
      description={
        tr('saqlashVaTasdiqlashQarzVa')
      }
      size="lg"
      onSubmitShortcut={() => formRef.current?.requestSubmit()}
      footer={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', width: '100%', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {tr('jami')}
            <strong className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{money(grandTotal)}</strong>
          </span>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button data-dialog-cancel type="button" variant="outline" onClick={onClose} disabled={Boolean(loading)}>
              {tr('bekorQilish')}
            </Button>
            <Button
              type="submit"
              form="service-act-form"
              variant="secondary"
              data-mode="draft"
              disabled={loading === 'post'}
              loading={loading === 'draft'}
              loadingText={tr('saqlanmoqda')}
            >
              {tr('qoralamaSifatidaSaqlash')}
            </Button>
            <Button
              type="submit"
              form="service-act-form"
              variant="primary"
              data-mode="post"
              disabled={loading === 'draft'}
              loading={loading === 'post'}
              loadingText={tr('tasdiqlanmoqda')}
            >
              <CheckCircle2 size={16} aria-hidden /> {tr('saqlashVaTasdiqlash')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="service-act-form" ref={formRef} onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
        {shownError && (
          <div ref={errorRef} role="alert" className="doc-banner is-error" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} aria-hidden style={{ flexShrink: 0 }} />
            <span>{shownError}</span>
          </div>
        )}

        {!initialData?.id && (
          <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
            <legend style={labelStyle}>{tr('aktTuri')}</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--space-3)' }}>
              {([
                ['PROVIDED', tr('mijozgaXizmatKorsatdik')],
                ['RECEIVED', tr('yetkazibBeruvchidanXizmatOldik')],
              ] as const).map(([value, label]) => {
                const on = type === value;
                return (
                  <label
                    key={value}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 12px', cursor: 'pointer',
                      borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', fontWeight: on ? 600 : 500,
                      border: on ? '2px solid var(--color-primary-600)' : '1px solid var(--color-border)',
                      background: on ? 'var(--color-primary-50)' : 'var(--color-bg-secondary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <input type="radio" name="service-act-type" value={value} checked={on} onChange={() => setType(value)} />
                    {label}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Select
            label={type === 'PROVIDED' ? (tr('mijoz')) : tr('yetkazibBeruvchi')}
            options={counterpartyOptions}
            value={counterpartyId}
            searchable
            onChange={(val) => setCounterpartyId(val)}
            placeholder={type === 'PROVIDED' ? (tr('mijozniTanlang')) : tr('yetkazibBeruvchiniTanlang')}
            onCreateNew={() => setCreateCounterpartyOpen(true)}
            createNewLabel={addCounterpartyLabel}
          />
          <button
            type="button"
            onClick={() => setCreateCounterpartyOpen(true)}
            style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 28, padding: 0, border: 'none', background: 'transparent', color: 'var(--color-primary-600)', fontSize: 'var(--text-xs)', fontWeight: 600, cursor: 'pointer' }}
          >
            <UserPlus size={14} aria-hidden /> {addCounterpartyLabel}
          </button>
          </div>
          <DatePicker label={tr('aktSanasi')} value={actDate} onChange={setActDate} />
          <Select
            label={tr('valyuta')}
            options={CURRENCY_OPTIONS}
            value={currency}
            placeholder={tr('valyutaniTanlang')}
            onChange={(val) => setCurrency(val)}
          />
          {currency && currency !== LEDGER_CURRENCY && (
            <div>
              <label htmlFor="service-act-rate" style={labelStyle}>{tr('kurs1Uzs', { currency: String(currency) })}</label>
              <MoneyInput id="service-act-rate" value={exchangeRate} onValueChange={(value) => setExchangeRate(value === '' ? '' : Number(value))} decimals={4} placeholder="12 800" />
            </div>
          )}
          <Input
            label={tr('kontragentHujjatiRaqami')}
            type="text"
            placeholder={tr('masalan104Sf')}
            value={externalNumber}
            onChange={(e) => setExternalNumber(e.target.value)}
          />
          <DatePicker label={tr('kontragentHujjatiSanasi')} value={externalDate} onChange={setExternalDate} />
        </div>

        <section aria-labelledby="service-act-lines" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h3 id="service-act-lines" style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)' }}>
              {tr('xizmatlar')} ({items.length})
            </h3>
          </div>

          {items.map((item, idx) => {
            const n = idx + 1;
            return (
              <div key={idx} style={{ padding: 'var(--space-4)', borderRadius: 'var(--radius-lg)', background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border-light)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-secondary)' }}>{tr('qator', { n: String(n) })}</span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      aria-label={tr('qatorniOchirish', { n: String(n) })}
                      title={tr('qatorniOchirish2')}
                      style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: 'none', borderRadius: 'var(--radius-sm)', background: 'transparent', color: 'var(--color-error-700)', cursor: 'pointer' }}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 'var(--space-3)' }}>
                  {servicesCatalog.length > 0 && (
                    <Select
                      label={tr('katalogdan')}
                      options={serviceCatalogOptions}
                      value={item.productId || ''}
                      searchable={servicesCatalog.length > 8}
                      onChange={(val) => handleItemChange(idx, 'productId', val)}
                    />
                  )}
                  <Input
                    label={tr('xizmatNomi')}
                    type="text"
                    placeholder={tr('masalanYukTashish')}
                    value={item.serviceName}
                    onChange={(e) => handleItemChange(idx, 'serviceName', e.target.value)}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: 'var(--space-3)' }}>
                  <Select label={tr('birlik')} options={UNIT_OPTIONS} value={item.unit} onChange={(val) => handleItemChange(idx, 'unit', val)} />
                  <div>
                    <label htmlFor={`service-qty-${idx}`} style={labelStyle}>{tr('miqdori')}</label>
                    <QuantityInput id={`service-qty-${idx}`} unit={item.unit} value={item.quantity} onValueChange={(value) => handleItemChange(idx, 'quantity', Number(value) || 0)} />
                  </div>
                  <div>
                    <label htmlFor={`service-price-${idx}`} style={labelStyle}>{tr('birlikNarxi')}</label>
                    <MoneyInput id={`service-price-${idx}`} value={item.unitPrice || ''} onValueChange={(value) => handleItemChange(idx, 'unitPrice', Number(value) || 0)} />
                  </div>
                  <Select
                    label={tr('qqs')}
                    options={[
                      { value: '0', label: tr('qqssiz') },
                      { value: '12', label: tr('n12Qqs') },
                    ]}
                    value={String(item.vatRate)}
                    onChange={(val) => handleItemChange(idx, 'vatRate', Number(val))}
                  />
                </div>

                <Input
                  label={tr('tavsifIxtiyoriy')}
                  type="text"
                  placeholder={tr('yonalishDavrTafsilotlar')}
                  value={item.description || ''}
                  onChange={(e) => handleItemChange(idx, 'description', e.target.value)}
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                  {tr('qatorSummasi')}
                  <strong className="tabular-nums" style={{ color: 'var(--color-text-primary)', marginLeft: 4 }}>{money(calculatedRows[idx]?.total || 0)}</strong>
                </div>
              </div>
            );
          })}

          <Button type="button" variant="outline" size="sm" onClick={handleAddItem} style={{ alignSelf: 'flex-start' }}>
            <Plus size={14} aria-hidden /> {tr('xizmatQoshish')}
          </Button>
        </section>

        <div>
          <label htmlFor="service-act-notes" style={labelStyle}>{tr('izoh')}</label>
          <textarea
            id="service-act-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg-input)', color: 'var(--color-text-primary)', resize: 'vertical' }}
          />
        </div>

        <dl style={{ padding: 'var(--space-4)', borderRadius: 'var(--radius-lg)', background: 'var(--color-bg-tertiary)', display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 12px', fontSize: 'var(--text-sm)' }}>
          <dt style={{ color: 'var(--color-text-secondary)' }}>{tr('qqssiz')}</dt>
          <dd className="tabular-nums" style={{ textAlign: 'right' }}>{money(totalSubtotal)}</dd>
          <dt style={{ color: 'var(--color-text-secondary)' }}>{tr('qqs')}</dt>
          <dd className="tabular-nums" style={{ textAlign: 'right' }}>{money(totalVat)}</dd>
          <dt style={{ fontWeight: 'var(--font-semibold)', borderTop: '1px solid var(--color-border)', paddingTop: 6 }}>{tr('jami2')}</dt>
          <dd className="tabular-nums" style={{ textAlign: 'right', fontWeight: 'var(--font-bold)', borderTop: '1px solid var(--color-border)', paddingTop: 6 }}>{money(grandTotal)}</dd>
        </dl>
      </form>
    </Drawer>
    <CreateCounterpartyDrawer
      isOpen={createCounterpartyOpen}
      onClose={() => setCreateCounterpartyOpen(false)}
      onSuccess={handleCounterpartyCreated}
      defaultType={type === 'PROVIDED' ? 'CUSTOMER' : 'SUPPLIER'}
    />
    </>
  );
}
