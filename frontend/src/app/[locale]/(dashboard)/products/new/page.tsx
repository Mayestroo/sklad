'use client';

import { QuantityInput } from '@/components/ui/QuantityInput';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, useEffect, useRef, FormEvent } from 'react';
import { toast } from '@/context/ToastContext';
import { useLocale, useTranslations } from 'next-intl';
import { unitLabel } from '@/lib/units';
import { useRouter, Link } from '@/i18n/navigation';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { Card } from '@/components/ui/Card';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { CURRENCY_OPTIONS, errorMessage, formatCurrency, LEDGER_CURRENCY, type SupportedCurrency } from '@/lib/utils';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import { ArrowLeft, Save, AlertCircle, Tag } from 'lucide-react';
import { Category } from '@shared/types';

export default function NewProductPage() {
  const tr = useTranslations('screens.productsNewPage');
  const locale = useLocale() as 'uz' | 'ru';
  const isRu = locale === 'ru';
  const tp = useTranslations('rd.products');
  const router = useRouter();
  const { token, company } = useAuth();
  // Never guessed: no tenant sales default leaves the currency blank (ADR 0022).
  const salesDefault = useSalesDefaultCurrency();

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categoryNameUz, setCategoryNameUz] = useState('');
  const [categoryNameRu, setCategoryNameRu] = useState('');
  const [categoryLoading, setCategoryLoading] = useState(false);

  // Form Fields
  const [nameUz, setNameUz] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [descUz] = useState('');
  const [descRu] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [type, setType] = useState<'PRODUCT' | 'RAW_MATERIAL' | 'FINISHED_PRODUCT' | 'SERVICE' | 'BUNDLE'>('PRODUCT');
  const [isSemiFinished, setIsSemiFinished] = useState(false);
  const isFinished = type === 'FINISHED_PRODUCT';
  const [unitOfMeasure, setUnitOfMeasure] = useState<'piece' | 'kg' | 'liter' | 'meter' | 'box' | 'pack'>('piece');
  const [costPrice, setCostPrice] = useState<number>(0);
  // F8 / ADR 0022: the cost currency is chosen, never guessed.
  const [costPriceCurrency, setCostPriceCurrency] = useState<SupportedCurrency | ''>('');
  const [costPriceExchangeRate, setCostPriceExchangeRate] = useState('');
  const [salePrice, setSalePrice] = useState<number>(0);
  // Follows the tenant's sales default (loaded with the company settings) until the user picks one.
  const [pickedSalePriceCurrency, setSalePriceCurrency] = useState<SupportedCurrency | null>(null);
  const salePriceCurrency: SupportedCurrency | '' = pickedSalePriceCurrency ?? salesDefault ?? '';
  const [vatRate, setVatRate] = useState<number>(12);
  const [minStockAlert, setMinStockAlert] = useState<number>(5);
  /** "Save and add another": stay on the form for the next item (category, unit, currencies kept). */
  const addAnother = useRef(false);

  useEffect(() => {
    if (!token || !company) return;
    apiFetch<Category[]>('/inventory/categories', { token, tenantId: company.id, locale })
      .then(setCategories)
      .catch(console.error);
  }, [token, company, locale]);

  const handleCreateCategory = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !company || !categoryNameUz.trim()) return;
    setCategoryLoading(true);
    try {
      const created = await apiFetch<Category>('/inventory/categories', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({ name: { uz: categoryNameUz.trim(), ru: categoryNameRu.trim() || categoryNameUz.trim() } }),
      });
      setCategories((current) => [created, ...current]);
      setCategoryId(created.id);
      setShowCategoryModal(false);
      setCategoryNameUz('');
      setCategoryNameRu('');
    } catch (categoryError) {
      setError(categoryError instanceof Error ? categoryError.message : 'Kategoriya yaratishda xatolik');
    } finally {
      setCategoryLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !company) return;
    setError(null);
    setLoading(true);

    if (!isFinished && costPrice > 0 && !costPriceCurrency) {
      setError(tr('xaridTannarxiValyutasiniTanlang'));
      setLoading(false);
      return;
    }
    if (!isFinished && costPrice > 0 && costPriceCurrency === 'USD' && Number(costPriceExchangeRate) <= 0) {
      setError(tr('xaridTannarxiUchun0Dan'));
      setLoading(false);
      return;
    }
    if (!isFinished && salePrice > 0 && !salePriceCurrency) {
      setError(tr('sotishNarxiValyutasiniTanlang'));
      setLoading(false);
      return;
    }

    try {
      await apiFetch('/inventory/products', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          name: { uz: nameUz || nameRu, ru: nameRu || nameUz },
          description: descUz || descRu ? { uz: descUz || descRu, ru: descRu || descUz } : undefined,
          sku: sku || undefined,
          barcode: barcode || undefined,
          categoryId: categoryId || undefined,
          type,
          unitOfMeasure,
          // TZ "Ishlab chiqarish" 3.3: a finished product's cost comes from its recipe and production; sale price is set after cost is calculated.
          ...(isFinished
            ? { isSemiFinished }
            : {
                costPrice: Number(costPrice),
                costPriceCurrency: costPriceCurrency || undefined,
                costPriceExchangeRate: costPriceCurrency === 'USD' ? Number(costPriceExchangeRate) : 1,
                salePrice: Number(salePrice),
                salePriceCurrency: salePriceCurrency || undefined,
              }),
          vatRate: Number(vatRate),
          minStockAlert: Number(minStockAlert),
        }),
      });

      const savedName = nameUz || nameRu;
      if (addAnother.current) {
        addAnother.current = false;
        toast.success(tr('saqlandiKeyingisiniKiriting', { savedName: String(savedName) }));
        setNameUz('');
        setNameRu('');
        setSku('');
        setBarcode('');
        setCostPrice(0);
        setSalePrice(0);
        document.getElementById('prod-name-uz')?.focus();
        return;
      }
      toast.success(tr('tovariYaratildi', { savedName: String(savedName) }));
      router.push('/products');
    } catch (err) {
      setError(errorMessage(err) || (tr('tovarYaratishdaXatolik')));
    } finally {
      setLoading(false);
    }
  };

  const categoryOptions = [
    { value: '', label: tr('tanlanmagan') },
    ...categories.map((c) => ({
      value: c.id,
      label: typeof c.name === 'object' ? c.name[locale] || c.name.ru || c.name.uz || '' : c.name,
    })),
  ];

  const typeOptions = [
    { value: 'PRODUCT', label: tr('mahsulotTovar') },
    { value: 'RAW_MATERIAL', label: tr('xomashyo') },
    { value: 'FINISHED_PRODUCT', label: tr('tayyorMahsulot') },
    { value: 'SERVICE', label: tr('xizmat') },
    { value: 'BUNDLE', label: tr('toplamKomplekt') },
  ];

  const unitOptions = [
    { value: 'piece', label: tr('donaShtuk') },
    { value: 'kg', label: tr('kgKilogramm') },
    { value: 'liter', label: tr('litrLitr') },
    { value: 'meter', label: tr('metrMetr') },
    { value: 'box', label: tr('qutiKorobka') },
    { value: 'pack', label: tr('pachkaPachka') },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%' }} className="animate-fade-in">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        <Link href="/products" style={{ textDecoration: 'none' }}>
          <Button variant="ghost" size="sm">
            <ArrowLeft size={16} />
            {tr('orqaga')}
          </Button>
        </Link>
        <div>
          <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
            {tr('yangiTovarKartochkasi')}
          </h1>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {tr('nomIkkiTildaBelgiliMaydonlar')}
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="doc-banner is-error">
          <AlertCircle size={18} aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="doc-layout">
        <div className="doc-main">
          {/* The four things a clerk needs to start selling: name, barcode, unit, price */}
          <Card title={tp('essentials')} subtitle={tp('essentialsHint')}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 'var(--space-4)' }}>
              {isRu ? (
            <Input
              id="prod-name-ru"
              label={tr('tovarNomiRuscha')}
              required={isRu}
              value={nameRu}
              onChange={(e) => setNameRu(e.target.value)}
              placeholder={tr('masalan5')}
            />

              ) : (
            <Input
              id="prod-name-uz"
              label={tr('tovarNomiOzbekcha')}
              required={!isRu}
              value={nameUz}
              onChange={(e) => setNameUz(e.target.value)}
              placeholder={tr('masalanPaxtaYogi5l')}
              autoFocus
            />
              )}
            <Input
              id="prod-barcode"
              label={tr('shtrixKodBarcode')}
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder={tr('masalan4780012345678')}
            />
            <Select
              id="prod-unit"
              label={tr('olchovBirligi')}
              value={unitOfMeasure}
              onChange={(val) => setUnitOfMeasure(val as typeof unitOfMeasure)}
              options={unitOptions}
            />

            {isFinished ? (
              <div style={{ gridColumn: 'span 1' }}>
                <label htmlFor="prod-sale-price-locked" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  {tr('sotuvNarxi')}
                </label>
                <input
                  id="prod-sale-price-locked"
                  readOnly
                  aria-readonly="true"
                  value="—"
                  style={{ width: '100%', minHeight: 40, padding: '8px 12px', borderRadius: 'var(--radius-md)', border: '1px dashed var(--color-border)', background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', cursor: 'not-allowed' }}
                />
                <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {tr('sotishNarxiTannarxdanKeyin')}
                </div>
              </div>
            ) : (
              <>
                <MoneyInput
                  id="prod-sale-price"
                  label={tr('sotuvNarxi')}
                  value={salePrice || ''}
                  onValueChange={(value) => setSalePrice(Number(value) || 0)}
                />
                <Select label={tr('sotishNarxiValyutasi')} options={CURRENCY_OPTIONS} value={salePriceCurrency} onChange={(value) => setSalePriceCurrency(value as SupportedCurrency)} />
              </>
            )}

            </div>
          </Card>

          {/* Everything else is optional and folded */}
          <Card>
            <details className="doc-more" style={{ borderTop: 'none', paddingTop: 0 }} open={Boolean((isRu ? nameUz : nameRu) || categoryId || sku || costPrice || type !== 'PRODUCT') || undefined}>
              <summary>{tp('moreOptions')}</summary>
              <div style={{ paddingTop: 'var(--space-3)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--space-4)' }}>
                {isRu ? (
            <Input
              id="prod-name-uz"
              label={tr('tovarNomiOzbekcha')}
              required={!isRu}
              value={nameUz}
              onChange={(e) => setNameUz(e.target.value)}
              placeholder={tr('masalanPaxtaYogi5l')}
              autoFocus
            />
                ) : (
            <Input
              id="prod-name-ru"
              label={tr('tovarNomiRuscha')}
              required={isRu}
              value={nameRu}
              onChange={(e) => setNameRu(e.target.value)}
              placeholder={tr('masalan5')}
            />

                )}
            <Select
              id="prod-category"
              label={tr('kategoriya')}
              value={categoryId}
              onChange={setCategoryId}
              options={categoryOptions}
              onCreateNew={() => setShowCategoryModal(true)}
              createNewLabel={tr('kategoriyaQoshish')}
            />

            <Select
              id="prod-type"
              label={tr('pozitsiyaTuri')}
              value={type}
              onChange={(val) => setType(val as typeof type)}
              options={typeOptions}
            />

            <Input
              id="prod-sku"
              label={tr('skuArtikulKoduIxtiyoriy')}
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder={tr('masalanOil5l001')}
            />
            {isFinished ? (
              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40, fontSize: 'var(--text-sm)' }}>
                  <input type="checkbox" checked={isSemiFinished} onChange={(e) => setIsSemiFinished(e.target.checked)} style={{ width: 18, height: 18 }} />
                  {tr('yarimTayyorMahsulotBoshqaRetseptalarda')}
                </label>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {tr('tannarxRetsepturaVaIshlabChiqarishdan')}
                </div>
              </div>
            ) : (
              <>
                <MoneyInput
                  id="prod-cost-price"
                  label={tr('tannarxi')}
                  value={costPrice || ''}
                  onValueChange={(value) => setCostPrice(Number(value) || 0)}
                />

                <Select label={tr('xaridTannarxiValyutasi')} options={CURRENCY_OPTIONS} value={costPriceCurrency} onChange={(value) => { setCostPriceCurrency(value as SupportedCurrency); setCostPriceExchangeRate(value === LEDGER_CURRENCY ? '1' : ''); }} placeholder={tr('valyutaniTanlang')} />
                {costPriceCurrency === 'USD' && (
                  <MoneyInput
                    label={tr('uzsGaKurs')}
                    value={costPriceExchangeRate}
                    onValueChange={setCostPriceExchangeRate}
                    decimals={4}
                    placeholder="12,800"
                  />
                )}
              </>
            )}

            <Input
              id="prod-vat-rate"
              label={tr('qqsStavkasi')}
              type="number"
              min={0}
              max={100}
              value={vatRate}
              onChange={(e) => setVatRate(Number(e.target.value))}
            />

            <QuantityInput
              id="prod-min-stock"
              label={tr('minimalQoldiqOgohlantirishi')}
              unit={unitOfMeasure}
              value={minStockAlert || ''}
              onValueChange={(value) => setMinStockAlert(Number(value) || 0)}
            />
              </div>
              </div>
            </details>
          </Card>
        </div>

        {/* Side panel: how the product will look in a sale, and Save */}
        <aside className="doc-aside" aria-label={tp('preview')}>
          <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }} aria-live="polite">
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>{tp('preview')}</div>
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)', overflowWrap: 'anywhere' }}>{(isRu ? nameRu || nameUz : nameUz || nameRu) || <span style={{ color: 'var(--color-text-tertiary)', fontWeight: 400 }}>{tp('noName')}</span>}</div>
            <div className="tabular-nums" style={{ fontSize: 'var(--text-base)' }}>
              {salePrice > 0 && salePriceCurrency ? formatCurrency(salePrice, locale, salePriceCurrency) : <span style={{ color: 'var(--color-warning-700)' }}>{tp('noPrice')}</span>}
              <span style={{ color: 'var(--color-text-secondary)' }}> / {unitLabel(unitOfMeasure, locale)}</span>
            </div>
            {barcode && <div className="rd-sub">{tp('barcode')}: {barcode}</div>}
            {!isFinished && costPrice > 0 && costPriceCurrency && <div className="rd-sub">{tr('tannarx')}: {formatCurrency(costPrice, locale, costPriceCurrency)}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              <Button variant="primary" type="submit" loading={loading} loadingText={tr('saqlanmoqda')} onClick={() => { addAnother.current = false; }} style={{ width: '100%' }}>
                {!loading && <Save size={18} aria-hidden />}
                {tr('saqlash')}
              </Button>
              <Button variant="secondary" type="submit" disabled={loading} onClick={() => { addAnother.current = true; }} style={{ width: '100%' }}>
                {tr('saqlashVaYanaQoshish')}
              </Button>
              <Link href="/products" style={{ ...buttonStyle('ghost'), justifyContent: 'center' }}>
                {tr('bekorQilish')}
              </Link>
            </div>
          </Card>
        </aside>
      </form>
      <Modal icon={<Tag size={20} />} isOpen={showCategoryModal} onClose={() => setShowCategoryModal(false)} title={tr('yangiKategoriya')} size="sm"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={() => setShowCategoryModal(false)}>{tr('bekorQilish')}</Button>
          <Button type="submit" form="page-form" disabled={categoryLoading}>{tr('yaratish')}</Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('page-form') as HTMLFormElement | null)?.requestSubmit()}
    >
        <form id="page-form" onSubmit={handleCreateCategory} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Input label={tr('ozbekchaNomi')} value={categoryNameUz} onChange={(event) => setCategoryNameUz(event.target.value)} required autoFocus />
          <Input label={tr('ruschaNomi')} value={categoryNameRu} onChange={(event) => setCategoryNameRu(event.target.value)} />
      </form>
    </Modal>
    </div>
  );
}
