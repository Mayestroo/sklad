'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import { CURRENCY_OPTIONS, LEDGER_CURRENCY, type SupportedCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { X, Package, Sparkles, Layers, Wrench } from 'lucide-react';
import { useSyncOnChange } from '@/lib/useSyncOnChange';

interface QuickAddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newProduct: {
    id: string;
    name: Record<string, string> | string;
    sku: string;
    barcode?: string;
    costPrice: number;
    costPriceCurrency?: SupportedCurrency;
    costPriceExchangeRate?: number;
    salePrice?: number;
    salePriceCurrency?: SupportedCurrency | null;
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
  const tr = useTranslations('screens.QuickAddProductModal');
  const locale = useLocale() as 'uz' | 'ru';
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
  const [costPriceCurrency, setCostPriceCurrency] = useState<SupportedCurrency | ''>('');
  const [costPriceExchangeRate, setCostPriceExchangeRate] = useState('');
  const [salePrice, setSalePrice] = useState<number>(0);
  const [salePriceCurrency, setSalePriceCurrency] = useState<string>(salesDefault ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useSyncOnChange([isOpen, initialType], () => {
    if (isOpen) {
      setItemType(initialType || 'PRODUCT');
      if (initialType === 'SERVICE') {
        setUnitOfMeasure('piece');
      }
    }
  });

  if (!isOpen) return null;

  const unitOptions: SelectOption[] = [
    { value: 'piece', label: tr('dona') },
    { value: 'kg', label: tr('kilogrammKg') },
    { value: 'liter', label: tr('litrL') },
    { value: 'meter', label: tr('metrM') },
    { value: 'box', label: tr('quti') },
    { value: 'pack', label: tr('paketQadoq') },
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
      setError(tr('nominiKiriting'));
      return;
    }
    if (costPrice > 0 && !costPriceCurrency) {
      setError(tr('xaridTannarxiValyutasiniTanlang'));
      return;
    }
    if (costPrice > 0 && costPriceCurrency === 'USD' && !(Number(costPriceExchangeRate) > 0)) {
      setError(tr('xaridTannarxiUchun0Dan'));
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
            costPriceCurrency === LEDGER_CURRENCY ? 1 : Number(costPriceExchangeRate) > 0 ? Number(costPriceExchangeRate) : undefined,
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
      setError(msg || (tr('saqlashdaXatolikYuzBerdi')));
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
    if (itemType === 'RAW_MATERIAL') return tr('yangiXomashyoYaratish');
    if (itemType === 'SERVICE') return tr('yangiXizmatYaratish');
    return tr('yangiTovarYaratish');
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
                {tr('xaridOynasidanChiqmasdanYangiPozitsiya')}
              </p>
            </div>
          </div>
          <button aria-label={tr('yopish')} title={tr('yopish')}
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
              {tr('tovar')}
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
              {tr('xomashyo')}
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
              {tr('xizmat')}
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
                {tr('nomiOzbekcha')}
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
                {tr('nomiRuscha')}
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
                  {tr('artikulSku')}
                </label>
                <button
                  type="button"
                  onClick={generateSku}
                  className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  <Sparkles className="w-3 h-3" />
                  {tr('avto')}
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
                  {tr('shtrixkod')}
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
                {tr('olchovBirligi')}
              </label>
              <Select
                options={unitOptions}
                value={unitOfMeasure}
                onChange={(val) => setUnitOfMeasure(val)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {(itemType === 'SERVICE' ? tr('xizmatNarxi') : tr('xaridNarxi'))}
              </label>
              <MoneyInput
                aria-label={tr('xaridNarxi')}
                value={costPrice || ''}
                onValueChange={(value) => setCostPrice(Number(value) || 0)}
              />
              <div className="mt-2">
                <Select
                  label={tr('xaridTannarxiValyutasi')}
                  options={CURRENCY_OPTIONS}
                  value={costPriceCurrency}
                  onChange={(value) => {
                    setCostPriceCurrency(value as SupportedCurrency);
                    setCostPriceExchangeRate(value === LEDGER_CURRENCY ? '1' : '');
                  }}
                  placeholder={tr('valyutaniTanlang')}
                />
              </div>
              {costPriceCurrency === 'USD' && (
                <MoneyInput
                  label={tr('uzsGaKurs')}
                  value={costPriceExchangeRate}
                  onValueChange={setCostPriceExchangeRate}
                  decimals={4}
                  placeholder="12,800"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                {(itemType === 'SERVICE' ? tr('sotuvTarifi') : tr('sotuvNarxi'))}
              </label>
              <MoneyInput
                aria-label={tr('sotuvNarxi')}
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
              {tr('bekorQilish')}
            </Button>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading
                ? (tr('yaratilmoqda'))
                : (itemType === 'SERVICE' ? tr('xizmatniYaratish') : (itemType === 'RAW_MATERIAL' ? tr('xomashyoniYaratish') : tr('tovarniYaratish')))}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
