'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import { CURRENCY_OPTIONS } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { X, Package, Sparkles, Layers, Wrench } from 'lucide-react';

interface QuickAddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newProduct: {
    id: string;
    name: Record<string, string> | string;
    sku: string;
    barcode?: string;
    costPrice: number;
    costPriceCurrency?: 'USD' | 'UZS';
    costPriceExchangeRate?: number;
    salePrice?: number;
    salePriceCurrency?: 'USD' | 'UZS' | null;
    unitOfMeasure?: string;
    type?: string;
  }) => void;
  initialSkuOrBarcode?: string;
  initialType?: 'PRODUCT' | 'RAW_MATERIAL' | 'SERVICE';
}

export function QuickAddProductModal({
  isOpen,
  onClose,
  onSuccess,
  initialSkuOrBarcode = '',
  initialType = 'PRODUCT',
}: QuickAddProductModalProps) {
  const locale = useLocale() as 'uz' | 'ru';
  const isRu = locale === 'ru';
  const { token, company } = useAuth();
  const t = useTranslations('inventory');
  // The tenant's sales default currency, or blank when none is set (ADR 0022).
  const salesDefault = useSalesDefaultCurrency();

  const [itemType, setItemType] = useState<'PRODUCT' | 'RAW_MATERIAL' | 'SERVICE'>(initialType);
  const [nameUz, setNameUz] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [sku, setSku] = useState(initialSkuOrBarcode || '');
  const [barcode, setBarcode] = useState(initialSkuOrBarcode || '');
  const [unitOfMeasure, setUnitOfMeasure] = useState<string>('piece');
  const [costPrice, setCostPrice] = useState<number>(0);
  // F8 / ADR 0022: the cost currency is chosen, never guessed.
  const [costPriceCurrency, setCostPriceCurrency] = useState<'USD' | 'UZS' | ''>('');
  const [costPriceExchangeRate, setCostPriceExchangeRate] = useState('');
  const [salePrice, setSalePrice] = useState<number>(0);
  const [salePriceCurrency, setSalePriceCurrency] = useState<string>(salesDefault ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- existing effect; the pending UX work moves it to useSyncOnChange
      setItemType(initialType || 'PRODUCT');
      if (initialType === 'SERVICE') {
        setUnitOfMeasure('piece');
      }
    }
  }, [isOpen, initialType]);

  if (!isOpen) return null;

  const unitOptions: SelectOption[] = [
    { value: 'piece', label: isRu ? 'Штука (шт)' : 'Dona' },
    { value: 'kg', label: isRu ? 'Килограмм (кг)' : 'Kilogramm (kg)' },
    { value: 'liter', label: isRu ? 'Литр (л)' : 'Litr (l)' },
    { value: 'meter', label: isRu ? 'Метр (м)' : 'Metr (m)' },
    { value: 'box', label: isRu ? 'Коробка' : 'Quti' },
    { value: 'pack', label: isRu ? 'Пачка / Упаковка' : 'Paket / Qadoq' },
  ];

  const generateSku = () => {
    const random = Math.floor(1000 + Math.random() * 9000);
    const prefix = itemType === 'RAW_MATERIAL' ? 'RAW' : itemType === 'SERVICE' ? 'SRV' : 'PRD';
    setSku(`${prefix}-${Date.now().toString().slice(-4)}-${random}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedNameUz = nameUz.trim() || nameRu.trim();
    const resolvedNameRu = nameRu.trim() || nameUz.trim();

    if (!resolvedNameUz) {
      setError(isRu ? 'Введите наименование' : 'Nomini kiriting');
      return;
    }
    if (costPrice > 0 && !costPriceCurrency) {
      setError(isRu ? 'Укажите валюту себестоимости' : 'Xarid tannarxi valyutasini tanlang');
      return;
    }
    if (costPrice > 0 && costPriceCurrency === 'USD' && !(Number(costPriceExchangeRate) > 0)) {
      setError(isRu ? 'Укажите положительный курс себестоимости' : 'Xarid tannarxi uchun 0 dan katta kursni kiriting');
      return;
    }
    if (salePrice > 0 && !salePriceCurrency) {
      setError(t('salePriceCurrencyRequired'));
      return;
    }
    const resolvedSku = sku.trim() || undefined;

    setLoading(true);
    setError(null);

    try {
      const created = await apiFetch<Parameters<QuickAddProductModalProps['onSuccess']>[0]>('/inventory/products', {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          name: {
            uz: resolvedNameUz,
            ru: resolvedNameRu,
          },
          type: itemType,
          sku: resolvedSku,
          barcode: itemType !== 'SERVICE' && barcode.trim() ? barcode.trim() : undefined,
          unitOfMeasure,
          costPrice: Number(costPrice) || 0,
          costPriceCurrency: costPriceCurrency || undefined,
          // Never invent a rate: a zero USD cost may omit it, a nonzero one was validated above.
          costPriceExchangeRate:
            costPriceCurrency === 'UZS' ? 1 : Number(costPriceExchangeRate) > 0 ? Number(costPriceExchangeRate) : undefined,
          salePrice: Number(salePrice) || 0,
          salePriceCurrency: salePriceCurrency || undefined,
        }),
      });

      if (created && created.id) {
        onSuccess(created);
        onClose();
        setNameUz('');
        setNameRu('');
        setSku('');
        setBarcode('');
        setCostPrice(0);
        setSalePrice(0);
        setSalePriceCurrency(salesDefault ?? '');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : undefined;
      setError(msg || (isRu ? 'Ошибка при сохранении' : 'Saqlashda xatolik yuz berdi'));
    } finally {
      setLoading(false);
    }
  };

  const getHeaderIcon = () => {
    if (itemType === 'RAW_MATERIAL') return <Layers className="w-5 h-5 text-emerald-600" />;
    if (itemType === 'SERVICE') return <Wrench className="w-5 h-5 text-amber-600" />;
    return <Package className="w-5 h-5 text-primary" />;
  };

  const getHeaderTitle = () => {
    if (itemType === 'RAW_MATERIAL') return isRu ? 'Быстрое создание сырья / материала' : 'Yangi xomashyo yaratish';
    if (itemType === 'SERVICE') return isRu ? 'Быстрое создание услуги' : 'Yangi xizmat yaratish';
    return isRu ? 'Быстрое создание товара' : 'Yangi tovar yaratish';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-surface dark:bg-zinc-900 rounded-2xl shadow-2xl border border-border w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-surface-hover/30">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-primary/10">
              {getHeaderIcon()}
            </div>
            <div>
              <h3 className="font-semibold text-text-primary text-base">
                {getHeaderTitle()}
              </h3>
              <p className="text-xs text-text-muted">
                {isRu ? 'Добавьте позицию в номенклатуру без выхода из формы' : 'Xarid oynasidan chiqmasdan yangi pozitsiya ochish'}
              </p>
            </div>
          </div>
          <button aria-label={isRu ? 'Закрыть' : 'Yopish'} title={isRu ? 'Закрыть' : 'Yopish'}
            onClick={onClose}
            type="button"
            className="text-text-muted hover:text-text-primary p-1.5 rounded-lg hover:bg-surface-hover transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Type Segmented Switch */}
        <div style={{ padding: '16px 24px 0' }}>
          <div
            style={{
              display: 'flex',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--color-segmented-bg)',
              border: '1px solid var(--color-segmented-border)',
              padding: '4px',
              gap: '4px',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setItemType('PRODUCT');
                if (sku.startsWith('RAW-') || sku.startsWith('SRV-')) {
                  setSku(`PRD-${sku.slice(4)}`);
                }
              }}
              style={{
                flex: 1,
                padding: '8px 12px',
                fontSize: 'var(--text-xs)',
                fontWeight: itemType === 'PRODUCT' ? 700 : 500,
                borderRadius: 'var(--radius-md)',
                border: itemType === 'PRODUCT' ? '1px solid var(--color-primary-500)' : '1px solid transparent',
                backgroundColor: itemType === 'PRODUCT' ? 'var(--color-primary-100)' : 'transparent',
                color: itemType === 'PRODUCT' ? 'var(--color-primary-700)' : 'var(--color-text-secondary)',
                boxShadow: itemType === 'PRODUCT' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isRu ? 'Товар' : 'Tovar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setItemType('RAW_MATERIAL');
                if (sku.startsWith('PRD-') || sku.startsWith('SRV-')) {
                  setSku(`RAW-${sku.slice(4)}`);
                }
              }}
              style={{
                flex: 1,
                padding: '8px 12px',
                fontSize: 'var(--text-xs)',
                fontWeight: itemType === 'RAW_MATERIAL' ? 700 : 500,
                borderRadius: 'var(--radius-md)',
                border: itemType === 'RAW_MATERIAL' ? '1px solid var(--color-success-500)' : '1px solid transparent',
                backgroundColor: itemType === 'RAW_MATERIAL' ? 'var(--color-success-100)' : 'transparent',
                color: itemType === 'RAW_MATERIAL' ? 'var(--color-success-700)' : 'var(--color-text-secondary)',
                boxShadow: itemType === 'RAW_MATERIAL' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isRu ? 'Сырьё / Материал' : 'Xomashyo'}
            </button>
            <button
              type="button"
              onClick={() => {
                setItemType('SERVICE');
                if (sku.startsWith('PRD-') || sku.startsWith('RAW-')) {
                  setSku(`SRV-${sku.slice(4)}`);
                }
              }}
              style={{
                flex: 1,
                padding: '8px 12px',
                fontSize: 'var(--text-xs)',
                fontWeight: itemType === 'SERVICE' ? 700 : 500,
                borderRadius: 'var(--radius-md)',
                border: itemType === 'SERVICE' ? '1px solid var(--color-warning-500)' : '1px solid transparent',
                backgroundColor: itemType === 'SERVICE' ? 'var(--color-warning-100)' : 'transparent',
                color: itemType === 'SERVICE' ? 'var(--color-warning-700)' : 'var(--color-text-secondary)',
                boxShadow: itemType === 'SERVICE' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isRu ? 'Услуга' : 'Xizmat'}
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-danger text-sm font-medium">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {isRu ? 'Название (O‘zbekcha) *' : 'Nomi (O‘zbekcha) *'}
              </label>
              <Input
                value={nameUz}
                onChange={(e) => setNameUz(e.target.value)}
                placeholder="Masalan: iPhone 15 128GB"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {isRu ? 'Название (Русский)' : 'Nomi (Ruscha)'}
              </label>
              <Input
                value={nameRu}
                onChange={(e) => setNameRu(e.target.value)}
                placeholder="Например: iPhone 15 128GB"
              />
            </div>
          </div>

          <div className={`grid ${itemType === 'SERVICE' ? 'grid-cols-1' : 'grid-cols-2'} gap-3`}>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                  {isRu ? 'Артикул (SKU) *' : 'Artikul (SKU) *'}
                </label>
                <button
                  type="button"
                  onClick={generateSku}
                  className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  <Sparkles className="w-3 h-3" />
                  {isRu ? 'Генерация' : 'Avto'}
                </button>
              </div>
              <Input
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder={itemType === 'RAW_MATERIAL' ? 'RAW-1010-01' : itemType === 'SERVICE' ? 'SRV-TRAN-01' : 'PRD-001'}
                required
              />
            </div>
            {itemType !== 'SERVICE' && (
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                  {isRu ? 'Штрихкод' : 'Shtrixkod'}
                </label>
                <Input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="4780001234567"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {isRu ? 'Ед. изм.' : 'O‘lchov birligi'}
              </label>
              <Select
                options={unitOptions}
                value={unitOfMeasure}
                onChange={(val) => setUnitOfMeasure(val)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {isRu ? (itemType === 'SERVICE' ? 'Стоимость (за ед.)' : 'Цена закупки') : (itemType === 'SERVICE' ? 'Xizmat narxi' : 'Xarid narxi')}
              </label>
              <MoneyInput
                aria-label={isRu ? 'Цена закупки' : 'Xarid narxi'}
                value={costPrice || ''}
                onValueChange={(value) => setCostPrice(Number(value) || 0)}
              />
              <div className="mt-2">
                <Select
                  label={isRu ? 'Валюта себестоимости' : 'Xarid tannarxi valyutasi'}
                  options={CURRENCY_OPTIONS}
                  value={costPriceCurrency}
                  onChange={(value) => {
                    setCostPriceCurrency(value as 'USD' | 'UZS');
                    setCostPriceExchangeRate(value === 'UZS' ? '1' : '');
                  }}
                  placeholder={isRu ? 'Выберите валюту' : 'Valyutani tanlang'}
                />
              </div>
              {costPriceCurrency === 'USD' && (
                <MoneyInput
                  label={isRu ? 'Курс к UZS' : 'UZS ga kurs'}
                  value={costPriceExchangeRate}
                  onValueChange={setCostPriceExchangeRate}
                  decimals={4}
                  placeholder="12,800"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {isRu ? (itemType === 'SERVICE' ? 'Тариф продажи' : 'Цена продажи') : (itemType === 'SERVICE' ? 'Sotuv tarifi' : 'Sotuv narxi')}
              </label>
              <MoneyInput
                aria-label={isRu ? 'Цена продажи' : 'Sotuv narxi'}
                value={salePrice || ''}
                onValueChange={(value) => setSalePrice(Number(value) || 0)}
              />
              <div className="mt-2">
                <Select
                  label={t('salePriceCurrency')}
                  options={CURRENCY_OPTIONS}
                  value={salePriceCurrency}
                  onChange={setSalePriceCurrency}
                  placeholder={t('selectCurrency')}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              {isRu ? 'Отмена' : 'Bekor qilish'}
            </Button>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading
                ? (isRu ? 'Создание...' : 'Yaratilmoqda...')
                : isRu
                ? (itemType === 'SERVICE' ? 'Создать услугу' : itemType === 'RAW_MATERIAL' ? 'Создать сырьё' : 'Создать товар')
                : (itemType === 'SERVICE' ? 'Xizmatni yaratish' : itemType === 'RAW_MATERIAL' ? 'Xomashyoni yaratish' : 'Tovarni yaratish')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
