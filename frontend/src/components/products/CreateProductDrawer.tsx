'use client';

import { QuantityInput } from '@/components/ui/QuantityInput';
import { MoneyInput } from '@/components/ui/MoneyInput';
import React, { useState, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { CURRENCY_OPTIONS, errorMessage, formatCurrency, formatNumber, LEDGER_CURRENCY } from '@/lib/utils';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import { toast } from '@/context/ToastContext';
import { PackagePlus, AlertCircle, CheckCircle2, Plus, Tag, Ruler } from 'lucide-react';
import type { Category } from '@shared/types';
import { editedProductName } from '@/lib/product-name';
import { Checkbox } from '@/components/ui/Checkbox';
import { unitLabel } from '@/lib/units';
import { productTypeLabel } from '@/lib/product-types';
import { unitOptionsFor } from '@/lib/production-recipe';
import { Trash2 } from 'lucide-react';
import { useSyncOnChange } from '@/lib/useSyncOnChange';

type ItemType = 'PRODUCT' | 'RAW_MATERIAL' | 'FINISHED_PRODUCT' | 'SERVICE';

/** An extra unit row: 1 `name` = `factor` base units (TZ 8.1). */
interface UnitRow {
  key: number;
  name: string;
  factor: string;
}
let unitRowKey = 0;

/** The saved product handed back to the caller (the API returns more). */
interface CreatedProduct {
  id: string;
  name: string | { uz?: string; ru?: string };
  sku: string;
  type?: string;
}

/** The fields of a product this drawer edits (callers pass list rows of several shapes). */
interface EditableProduct {
  id: string;
  name: string | { uz?: string; ru?: string };
  sku?: string | null;
  barcode?: string | null;
  categoryId?: string | null;
  type?: string | null;
  unitOfMeasure?: string | null;
  costPrice?: number | string | null;
  costPriceCurrency?: string | null;
  costPriceExchangeRate?: number | string | null;
  salePrice?: number | string | null;
  salePriceCurrency?: string | null;
  minStockAlert?: number | string | null;
  isSemiFinished?: boolean | null;
  costSource?: string | null;
  units?: Array<{ name: string; factor: number | string }> | null;
}

export interface CreateProductDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  productToEdit?: EditableProduct | null;
  initialSkuOrBarcode?: string;
  initialType?: ItemType;
  /** The type cannot be changed (quick create from a recipe, TZ 3.2). */
  lockType?: boolean;
  /** Types offered by the switch; all four by default. */
  allowedTypes?: ItemType[];
  onSuccess?(createdProduct: CreatedProduct, initialQuantity?: number): void;
}

/** Units the user added on this device (kept in localStorage). */
function readCustomUnits(): { value: string; label: string; baseUnit: string }[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = window.localStorage.getItem('sklad_custom_units');
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

export const CreateProductDrawer: React.FC<CreateProductDrawerProps> = ({
  isOpen,
  onClose,
  productToEdit = null,
  initialSkuOrBarcode = '',
  initialType = 'PRODUCT',
  lockType = false,
  allowedTypes,
  onSuccess,
}) => {
  const tr = useTranslations('screens.CreateProductDrawer');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();
  // Never guessed: no tenant sales default leaves the currency blank (ADR 0022).
  const salesDefault = useSalesDefaultCurrency();
  const isEdit = Boolean(productToEdit);

  const [itemType, setItemType] = useState<ItemType>(initialType);
  const [isSemiFinished, setIsSemiFinished] = useState(false);
  const [unitRows, setUnitRows] = useState<UnitRow[]>([]);
  const [duplicates, setDuplicates] = useState<string[]>([]);
  const isFinished = itemType === 'FINISHED_PRODUCT';
  const hasCalculatedCost =
    isEdit &&
    productToEdit?.type === 'FINISHED_PRODUCT' &&
    (productToEdit?.costSource === 'RECIPE_ESTIMATE' ||
      productToEdit?.costSource === 'PRODUCTION_ACTUAL') &&
    Number(productToEdit?.costPrice ?? 0) > 0;
  const isSalePriceLocked = isFinished && !hasCalculatedCost;
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [minStockAlert, setMinStockAlert] = useState<number | string>(0);
  const [unitOfMeasure, setUnitOfMeasure] = useState('piece');
  const [quantity, setQuantity] = useState<number | string>(1);
  const [costPrice, setCostPrice] = useState<number | string>('');
  // F8 / ADR 0022: the cost currency is chosen, never guessed.
  const [costPriceCurrency, setCostPriceCurrency] = useState('');
  const [costPriceExchangeRate, setCostPriceExchangeRate] = useState('');
  const [sellingPrice, setSellingPrice] = useState<number | string>('');
  const [salePriceCurrency, setSalePriceCurrency] = useState('');

  const [categories, setCategories] = useState<Category[]>([]);
  const [showNewCategoryModal, setShowNewCategoryModal] = useState(false);
  const [newCategoryNameUz, setNewCategoryNameUz] = useState('');
  const [newCategoryNameRu, setNewCategoryNameRu] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [customUnits, setCustomUnits] = useState<{ value: string; label: string; baseUnit: string }[]>(readCustomUnits);
  const [showNewUnitModal, setShowNewUnitModal] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newUnitBaseType, setNewUnitBaseType] = useState('piece');

  useEffect(() => {
    if (!token || !company?.id || !isOpen) return;
    apiFetch<Category[]>('/inventory/categories', { token, tenantId: company.id, locale })
      .then((cats) => setCategories(cats || []))
      .catch(console.error);
  }, [token, company, locale, isOpen]);

  // TZ 3.2: warn about a product with the same name (saving is still allowed).
  useEffect(() => {
    const trimmed = name.trim();
    if (!isOpen || !token || !company?.id || trimmed.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ name: trimmed });
      if (productToEdit?.id) query.set('excludeId', productToEdit.id);
      apiFetch<Array<{ id: string; name: unknown; sku?: string; type: string }>>(`/inventory/products/name-check?${query.toString()}`, { token, tenantId: company.id, locale })
        .then((rows) => {
          if (cancelled) return;
          setDuplicates(
            (rows ?? []).map((row) =>
              row.sku ? `${productTypeLabel(row.type, locale)} · ${row.sku}` : productTypeLabel(row.type, locale),
            ),
          );
        })
        .catch(() => {
          if (!cancelled) setDuplicates([]);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [name, isOpen, token, company, locale, productToEdit?.id]);

  useSyncOnChange([isOpen, productToEdit, initialType, initialSkuOrBarcode, locale, token, company, salesDefault], () => {
    if (isOpen) {
      if (productToEdit) {
        const pName =
          typeof productToEdit.name === 'object'
            ? productToEdit.name[locale] || productToEdit.name.ru || productToEdit.name.uz || ''
            : productToEdit.name || '';
        setName(pName);
        setSku(productToEdit.sku || '');
        setBarcode(productToEdit.barcode || '');
        setCategoryId(productToEdit.categoryId || '');
        setItemType((productToEdit.type || 'PRODUCT') as typeof itemType);
        setUnitOfMeasure(productToEdit.unitOfMeasure || 'piece');
        setCostPrice(productToEdit.costPrice !== undefined ? String(productToEdit.costPrice) : '');
        const editCostCurrency = productToEdit.costPriceCurrency || '';
        const editCostRate = Number(productToEdit.costPriceExchangeRate);
        setCostPriceCurrency(editCostCurrency);
        setCostPriceExchangeRate(
          editCostCurrency === LEDGER_CURRENCY ? '1' : editCostRate > 0 ? String(editCostRate) : '',
        );
        setSellingPrice(productToEdit.salePrice !== undefined ? String(productToEdit.salePrice) : '');
        const defaultFinishedSaleCur =
          productToEdit.type === 'FINISHED_PRODUCT' &&
          Number(productToEdit.salePrice ?? 0) === 0 &&
          !productToEdit.salePriceCurrency &&
          productToEdit.costPriceCurrency
            ? productToEdit.costPriceCurrency
            : '';
        setSalePriceCurrency(productToEdit.salePriceCurrency || defaultFinishedSaleCur);
        setMinStockAlert(productToEdit.minStockAlert !== undefined ? String(productToEdit.minStockAlert) : '0');
        setIsSemiFinished(Boolean(productToEdit.isSemiFinished));
        setUnitRows((productToEdit.units ?? []).map((u) => ({ key: ++unitRowKey, name: u.name, factor: String(Number(u.factor)) })));
        setError(null);

      } else {
        setItemType(initialType || 'PRODUCT');
        setIsSemiFinished(false);
        setUnitRows([]);
        setCostPriceCurrency('');
        setCostPriceExchangeRate('');
        setSalePriceCurrency(salesDefault ?? '');
        if (initialSkuOrBarcode) {
          if (!/^\d{8,14}$/.test(initialSkuOrBarcode)) {
            setName(initialSkuOrBarcode);
          } else {
            setBarcode(initialSkuOrBarcode);
          }
        }
      }
    }
  });

  const handleCreateCategory = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !company?.id || !newCategoryNameUz.trim()) return;
    setCreatingCategory(true);
    try {
      const created = await apiFetch<Category>('/inventory/categories', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          name: {
            uz: newCategoryNameUz.trim(),
            ru: newCategoryNameRu.trim() || newCategoryNameUz.trim(),
          },
        }),
      });
      setCategories((current) => [created, ...current]);
      setCategoryId(created.id);
      setShowNewCategoryModal(false);
      setNewCategoryNameUz('');
      setNewCategoryNameRu('');
      toast.success(tr('kategoriyaYaratildi'));
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Kategoriya yaratilmadi');
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const finalName = name.trim();
    if (!finalName) {
      setError(tr('nomKiritilishiShart'));
      return;
    }
    if (!isSalePriceLocked && Number(sellingPrice) > 0 && !salePriceCurrency) {
      setError(tr('sotishNarxiValyutasiniTanlang'));
      return;
    }
    if (Number(costPrice) > 0 && !costPriceCurrency) {
      setError(tr('xaridTannarxiValyutasiniTanlang'));
      return;
    }
    if (
      costPriceCurrency === 'USD' &&
      Number(costPrice) > 0 &&
      (!Number.isFinite(Number(costPriceExchangeRate)) || Number(costPriceExchangeRate) <= 0)
    ) {
      setError(tr('xaridTannarxiUchun0Dan'));
      return;
    }

    const units: Array<{ name: string; factor: number }> = [];
    for (const row of unitRows) {
      const unitName = row.name.trim();
      const factor = Number(String(row.factor).replace(',', '.'));
      if (!unitName && !row.factor) continue;
      if (!unitName || !(factor > 0)) {
        setError(tr('harBirQoshimchaBirlikUchun'));
        return;
      }
      units.push({ name: unitName, factor });
    }

    const numQty = parseFloat(String(quantity)) || 1;
    setLoading(true);
    setError(null);

    try {
      const customMatch = customUnits.find((u) => u.value === unitOfMeasure);
      const validDbUnit = ['piece', 'kg', 'liter', 'meter', 'box', 'pack'].includes(unitOfMeasure)
        ? unitOfMeasure
        : (customMatch?.baseUnit || 'piece');

      let res: CreatedProduct;
      if (productToEdit) {
        const payload = {
          // Keep the other language's name: this drawer edits one name field.
          name: editedProductName(productToEdit.name, locale, finalName),
          sku: sku.trim() || undefined,
          barcode: barcode.trim() || null,
          categoryId: categoryId || null,
          type: itemType,
          unitOfMeasure: validDbUnit,
          costPrice: Number(costPrice) || 0,
          costPriceCurrency: costPriceCurrency || undefined,
          costPriceExchangeRate: costPriceCurrency === 'USD' ? Number(costPriceExchangeRate) : 1,
          salePrice: Number(sellingPrice) || 0,
          salePriceCurrency: salePriceCurrency || undefined,
          minStockAlert: Number(minStockAlert) || 0,
          isSemiFinished: isFinished ? isSemiFinished : false,
          units,
          // TZ 3.3: a finished product's cost is never typed in; its sale price is set after cost is calculated.
          ...(isFinished ? { costPrice: undefined, costPriceCurrency: undefined, costPriceExchangeRate: undefined } : {}),
          ...(isSalePriceLocked ? { salePrice: undefined, salePriceCurrency: undefined } : {}),
        };
        res = await apiFetch(`/inventory/products/${productToEdit.id}`, {
          method: 'PUT',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });
      } else {
        const payload = {
          name: {
            uz: finalName,
            ru: finalName,
          },
          sku: sku.trim() || undefined,
          barcode: barcode.trim() || null,
          categoryId: categoryId || null,
          type: itemType,
          unitOfMeasure: validDbUnit,
          costPrice: Number(costPrice) || 0,
          costPriceCurrency: costPriceCurrency || undefined,
          costPriceExchangeRate: costPriceCurrency === 'USD' ? Number(costPriceExchangeRate) : 1,
          salePrice: Number(sellingPrice) || 0,
          salePriceCurrency: salePriceCurrency || undefined,
          minStockAlert: Number(minStockAlert) || 0,
          isSemiFinished: isFinished ? isSemiFinished : false,
          units,
          // TZ 3.3: a finished product's cost is never typed in; its sale price is set after cost is calculated.
          ...(isFinished ? { costPrice: undefined, costPriceCurrency: undefined, costPriceExchangeRate: undefined } : {}),
          ...(isSalePriceLocked ? { salePrice: undefined, salePriceCurrency: undefined } : {}),
        };

        res = await apiFetch('/inventory/products', {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });
      }

      // TZ 3.3: a finished product gets stock only from production.
      const savedQuantity = isFinished ? 0 : numQty;
      resetForm();
      if (onSuccess) onSuccess(res, savedQuantity);
      onClose();
    } catch (err) {
      setError(errorMessage(err) || (tr('pozitsiyaniSaqlashdaXatolik')));
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setSku('');
    setBarcode('');
    setCategoryId('');
    setMinStockAlert(0);
    setUnitOfMeasure('piece');
    setQuantity(1);
    setCostPrice('');
    setCostPriceCurrency('');
    setCostPriceExchangeRate('');
    setSellingPrice('');
    setSalePriceCurrency(salesDefault ?? '');
    setIsSemiFinished(false);
    setUnitRows([]);
    setDuplicates([]);
    setError(null);
  };

  /** TZ 11.5: the drawer itself asks before unsaved input is lost (backdrop, Esc, ✕, Cancel). */
  const requestClose = () => {
    resetForm();
    onClose();
  };

  const handleAddCustomUnit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newUnitName.trim();
    if (!trimmedName) return;
    const trimmedCode = newUnitCode.trim() || trimmedName.toLowerCase().replace(/\s+/g, '_');
    const label = `${trimmedName} (${newUnitCode.trim() || trimmedCode})`;

    const exists =
      customUnits.some((u) => u.value === trimmedCode) ||
      ['piece', 'kg', 'liter', 'meter', 'box', 'pack'].includes(trimmedCode);
    if (exists) {
      toast.warning(tr('bundayOlchovBirligiAllaqachonMavjud'));
      return;
    }

    const updated = [...customUnits, { value: trimmedCode, label, baseUnit: newUnitBaseType }];
    setCustomUnits(updated);
    try {
      localStorage.setItem('sklad_custom_units', JSON.stringify(updated));
    } catch {}
    setUnitOfMeasure(trimmedCode);
    setShowNewUnitModal(false);
    setNewUnitName('');
    setNewUnitCode('');
    toast.success(tr('yangiOlchovBirligiMuvaffaqiyatliQoshildi'));
  };

  const unitOptions = [
    { value: 'piece', label: tr('donaDona') },
    { value: 'kg', label: tr('kilogrammKg') },
    { value: 'liter', label: tr('litrL') },
    { value: 'meter', label: tr('metrM') },
    { value: 'box', label: tr('qutiBlok') },
    { value: 'pack', label: tr('pachka') },
  ];

  const allUnitOptions = [
    ...unitOptions,
    ...customUnits.map((u) => ({ value: u.value, label: u.label })),
  ];

  const customMatch = customUnits.find((u) => u.value === unitOfMeasure);
  const effectiveBaseUnit = customMatch ? customMatch.baseUnit : unitOfMeasure;
  const isFractionalUnit = effectiveBaseUnit === 'kg' || effectiveBaseUnit === 'liter' || effectiveBaseUnit === 'meter';

  // TZ 11.5: the unit is the input's suffix, so the label does not repeat it.
  const getQuantityLabel = () => (tr('soni'));

  const standardSubUnits = unitOptionsFor(unitOfMeasure)
    .slice(1)
    .map((u) => unitLabel(u.code, locale))
    .join(', ');

  const getDrawerTitle = () => {
    if (isEdit) return tr('pozitsiyaniTahrirlash');
    if (itemType === 'RAW_MATERIAL') return tr('yangiXomashyoQoshish');
    if (itemType === 'SERVICE') return tr('yangiXizmatQoshish');
    if (itemType === 'FINISHED_PRODUCT') return tr('yangiTayyorMahsulotQoshish');
    return tr('yangiTovarQoshish');
  };

  const getDrawerDescription = () => {
    if (isEdit) {
      return tr('parametrlarNarxlarKategoriyaVaShtrix');
    }
    if (itemType === 'RAW_MATERIAL') {
      return tr('ishlabChiqarishXomashyosiVaMateriallarin');
    }
    if (itemType === 'SERVICE') {
      return tr('yetkazibBerishYokiBoshqaXizmatlarni');
    }
    if (itemType === 'FINISHED_PRODUCT') {
      return tr('tannarxRetsepturaVaIshlabChiqarishdan');
    }
    return tr('yangiTovarMiqdoriVaNarxlarini');
  };

  const getSubmitLabel = () => {
    if (isEdit) return tr('ozgarishlarniSaqlash');
    if (itemType === 'RAW_MATERIAL') return tr('xomashyoniSaqlash');
    if (itemType === 'SERVICE') return tr('xizmatniSaqlash');
    if (itemType === 'FINISHED_PRODUCT') return tr('mahsulotniSaqlash');
    return tr('tovarniSaqlash');
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => requestClose()}
      title={getDrawerTitle()}
      description={getDrawerDescription()}
      icon={<PackagePlus size={20} />}
      size="md"
      onSubmitShortcut={handleSubmit}
      footer={
        <>
          <Button data-dialog-cancel
            type="button"
            variant="secondary"
            onClick={() => requestClose()}
            disabled={loading}
          >
            {tr('bekorQilish')}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => handleSubmit()}
            disabled={loading}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {loading ? (
              tr('saqlanmoqda')
            ) : (
              <>
                <CheckCircle2 size={16} />
                {getSubmitLabel()}
              </>
            )}
          </Button>
        </>
      }
    >
      {error && (
        <div
          style={{
            padding: '12px 14px',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid #ef4444',
            color: 'var(--color-error-700)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-xs)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        onInput={() => {
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
      >
        {/* Type Segmented Switch */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
            {tr('nomenklaturaTuri')}
          </label>
          <div role="radiogroup" aria-label={tr('nomenklaturaTuri')} style={{ display: 'flex', flexWrap: 'wrap', borderRadius: 'var(--radius-lg)', padding: '4px', gap: '4px', backgroundColor: 'var(--color-segmented-bg)', border: '1px solid var(--color-segmented-border)' }}>
            {(lockType ? [itemType] : allowedTypes ?? (['PRODUCT', 'RAW_MATERIAL', 'FINISHED_PRODUCT', 'SERVICE'] as ItemType[])).map((type) => {
              const active = itemType === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={lockType}
                  onClick={() => {
                    setItemType(type);
                  }}
                  style={{
                    flex: 1,
                    minWidth: 96,
                    minHeight: 40,
                    padding: '8px 12px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: active ? 700 : 500,
                    borderRadius: 'var(--radius-md)',
                    border: active ? '1px solid var(--color-primary-500)' : '1px solid transparent',
                    cursor: lockType ? 'default' : 'pointer',
                    backgroundColor: active ? 'var(--color-primary-100)' : 'transparent',
                    color: active ? 'var(--color-primary-700)' : 'var(--color-text-secondary)',
                    boxShadow: active ? 'var(--shadow-sm)' : 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {productTypeLabel(type, locale)}
                  {lockType && <span style={{ fontWeight: 500 }}> · {tr('turQulflangan')}</span>}
                </button>
              );
            })}
          </div>
          {isFinished && (
            <div style={{ marginTop: 'var(--space-2)' }}>
              <Checkbox
                label={tr('yarimTayyorMahsulot')}
                description={tr('boshqaRetseptalardaXomashyoSifatidaIshla')}
                checked={isSemiFinished}
                onChange={(event) => {
                  setIsSemiFinished(event.target.checked);
                }}
              />
            </div>
          )}
        </div>

        {/* Product Name */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
            {(itemType === 'SERVICE' ? tr('xizmatNomi') : (itemType === 'RAW_MATERIAL' ? tr('xomashyoNomi') : (itemType === 'FINISHED_PRODUCT' ? tr('mahsulotNomi') : tr('tovarNomi'))))}
          </label>
          <Input
            value={name}
            onChange={(e) => {
              const next = e.target.value;
              setName(next);
              setDuplicates([]);
            }}
            placeholder={(itemType === 'SERVICE' ? tr('masalanTransportXizmati') : (itemType === 'RAW_MATERIAL' ? tr('masalanAlyuminProfil60x40') : tr('masalanFutbolkaZaraM')))}
            autoFocus
            aria-required="true"
          />
          {duplicates.length > 0 && name.trim().length >= 2 && (
            <div role="status" style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-warning-700)' }}>
              <AlertCircle size={14} aria-hidden />
              {tr('bundayNomliPozitsiyaAllaqachonBor', { value: String(duplicates.join(', ')) })}
            </div>
          )}
        </div>

        {/* SKU & Barcode */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('artikulSkuIxtiyoriy')}
            </label>
            <Input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder={tr('avtoKodUchunBoshQoldiring')}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('shtrixKod')}
            </label>
            <Input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder={tr('shtrixKod2')}
            />
          </div>
        </div>

        {/* Category & Min Stock Alert */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('kategoriya')}
            </label>
            <Select
              options={[
                { value: '', label: tr('kategoriyasiz') },
                ...categories.map((c) => ({
                  value: c.id,
                  label: typeof c.name === 'object' ? (c.name[locale] || c.name.ru || c.name.uz || '') : c.name,
                })),
              ]}
              value={categoryId}
              onChange={(val) => setCategoryId(val)}
              onCreateNew={() => setShowNewCategoryModal(true)}
              createNewLabel={tr('kategoriyaQoshish')}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('minimalQoldiqChegarasi')}
            </label>
            <QuantityInput
              unit={unitOfMeasure}
              value={minStockAlert}
              onValueChange={setMinStockAlert}
              aria-label={tr('minimalQoldiq')}
            />
          </div>
        </div>

        {/* Unit of Measure & Quantity */}
        <div style={{ display: 'grid', gridTemplateColumns: isEdit || isFinished ? '1fr' : '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('olchovBirligi')}
            </label>
            <Select
              options={allUnitOptions}
              value={unitOfMeasure}
              onChange={(val) => setUnitOfMeasure(val)}
              onCreateNew={() => setShowNewUnitModal(true)}
              createNewLabel={tr('yangiBirlik')}
            />
          </div>

          {!isEdit && !isFinished && (
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {getQuantityLabel()}
              </label>
              <QuantityInput
                unit={unitOfMeasure}
                value={quantity}
                onValueChange={setQuantity}
                placeholder="1"
                decimals={isFractionalUnit ? 3 : 0}
                aria-label={getQuantityLabel()}
              />
            </div>
          )}
        </div>

        {/* Cost Price & Selling Price */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          {isFinished ? (
            <div>
              <label htmlFor="finished-cost" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tr('tannarx')}
              </label>
              {/* TZ 3.3: read-only, grey, in its real native currency with the reason (11.5). */}
              <input
                id="finished-cost"
                readOnly
                aria-readonly="true"
                value={formatCurrency(
                  Number(productToEdit?.costPrice ?? 0),
                  locale,
                  productToEdit?.costPriceCurrency || LEDGER_CURRENCY,
                )}
                style={{ width: '100%', minHeight: 40, padding: '8px 12px', borderRadius: 'var(--radius-md)', border: '1px dashed var(--color-border)', background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', cursor: 'not-allowed' }}
              />
              <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                {productToEdit?.costSource === 'PRODUCTION_ACTUAL'
                  ? tr('haqiqiyIshlabChiqarish')
                  : productToEdit?.costSource === 'RECIPE_ESTIMATE'
                    ? tr('taxminiyRetseptura')
                    : tr('retsepturaVaIshlabChiqarishdanAvtomatik')}
              </div>
            </div>
          ) : (
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tr('xaridNarxiTanNarx')}
              </label>
              <MoneyInput
                aria-label={tr('xaridNarxi')}
                value={costPrice}
                onValueChange={setCostPrice}
              />
              <div style={{ marginTop: 'var(--space-2)' }}>
                <Select
                  label={tr('xaridTannarxiValyutasi')}
                  options={CURRENCY_OPTIONS}
                  value={costPriceCurrency}
                  onChange={(value) => {
                    setCostPriceCurrency(value);
                    if (value === LEDGER_CURRENCY) setCostPriceExchangeRate('1');
                    else if (costPriceCurrency !== 'USD') setCostPriceExchangeRate('');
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
          )}

          <div>
            <label htmlFor={isSalePriceLocked ? 'finished-sale-price' : undefined} style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('sotishNarxiIxtiyoriy')}
            </label>
            {isSalePriceLocked ? (
              <>
                <input
                  id="finished-sale-price"
                  readOnly
                  aria-readonly="true"
                  aria-label={tr('sotishNarxi')}
                  value={
                    Number(productToEdit?.salePrice ?? 0) > 0 && productToEdit?.salePriceCurrency
                      ? formatCurrency(Number(productToEdit.salePrice), locale, productToEdit.salePriceCurrency)
                      : '—'
                  }
                  style={{ width: '100%', minHeight: 40, padding: '8px 12px', borderRadius: 'var(--radius-md)', border: '1px dashed var(--color-border)', background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', cursor: 'not-allowed' }}
                />
                <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {tr('sotishNarxiTannarxdanKeyin')}
                </div>
              </>
            ) : (
              <>
                <MoneyInput
                  aria-label={tr('sotishNarxi')}
                  value={sellingPrice}
                  onValueChange={setSellingPrice}
                />
                <div style={{ marginTop: 'var(--space-2)' }}>
                  <Select
                    label={tr('sotishNarxiValyutasi')}
                    options={CURRENCY_OPTIONS}
                    value={salePriceCurrency}
                    onChange={setSalePriceCurrency}
                    placeholder={tr('valyutaniTanlang')}
                  />
                </div>
                {(() => {
                  if (!isFinished || !hasCalculatedCost) return null;
                  const costCur = productToEdit?.costPriceCurrency || LEDGER_CURRENCY;
                  const costVal = Number(productToEdit?.costPrice ?? 0);
                  const saleVal = Number(sellingPrice);
                  if (salePriceCurrency && salePriceCurrency !== costCur) {
                    return (
                      <div
                        role="status"
                        style={{
                          marginTop: 6,
                          padding: '6px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'var(--color-warning-50)',
                          color: 'var(--color-warning-700)',
                          fontSize: 'var(--text-xs)',
                          lineHeight: 1.4,
                        }}
                      >
                        <div>{tr('valyutaMosEmas', { costCur, saleCur: salePriceCurrency })}</div>
                        <button
                          type="button"
                          onClick={() => setSalePriceCurrency(costCur)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            marginTop: 4,
                            color: 'var(--color-primary-700)',
                            fontWeight: 600,
                            fontSize: 'var(--text-xs)',
                            cursor: 'pointer',
                            textDecoration: 'underline',
                          }}
                        >
                          {tr('valyutaniTannarxgaMoslash', { costCur })}
                        </button>
                      </div>
                    );
                  }
                  if (salePriceCurrency === costCur && saleVal > 0 && costVal > 0) {
                    const diff = saleVal - costVal;
                    const pct = formatNumber((diff / costVal) * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
                    const below = diff < 0;
                    return (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 'var(--text-xs)',
                          fontWeight: 600,
                          color: below ? 'var(--color-error-700)' : 'var(--color-success-700)',
                        }}
                        className="tabular-nums"
                      >
                        {below
                          ? tr('tannarxdanArzon', { diff: formatCurrency(Math.abs(diff), locale, costCur) })
                          : tr('foydaMargin', { diff: formatCurrency(diff, locale, costCur), pct })}
                      </div>
                    );
                  }
                  return null;
                })()}
              </>
            )}
          </div>
        </div>

        {itemType !== 'SERVICE' && (
          <fieldset style={{ border: '1px solid var(--color-border-light)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', margin: 0 }}>
            <legend style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', padding: '0 4px' }}>
              {tr('qoshimchaBirliklar')}
            </legend>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginBottom: 8 }}>
              {tr('masalan1Qop50Standart', { value: String(unitLabel(unitOfMeasure, locale)), value2: String(standardSubUnits || '—') })}
            </div>
            {unitRows.map((row, index) => (
              <div key={row.key} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto minmax(0, 1fr) auto 40px', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>1</span>
                <Input
                  aria-label={`${tr('birlikNomi')} ${index + 1}`}
                  placeholder={tr('qop')}
                  value={row.name}
                  onChange={(e) => setUnitRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)))}
                />
                <span aria-hidden style={{ color: 'var(--color-text-secondary)' }}>=</span>
                <Input
                  aria-label={`${tr('koeffitsiyent')} ${index + 1}`}
                  inputMode="decimal"
                  placeholder="50"
                  value={row.factor}
                  onChange={(e) => setUnitRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, factor: e.target.value.replace(/[^0-9.,]/g, '') } : r)))}
                  style={{ textAlign: 'right' }}
                />
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>{unitLabel(unitOfMeasure, locale)}</span>
                <button
                  type="button"
                  aria-label={tr('birlikniOchirish')}
                  title={tr('birlikniOchirish')}
                  onClick={() => {
                    setUnitRows((rows) => rows.filter((r) => r.key !== row.key));
                  }}
                  style={{ width: 40, height: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'none', color: 'var(--color-error-700)', cursor: 'pointer' }}
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setUnitRows((rows) => [...rows, { key: ++unitRowKey, name: '', factor: '' }]);
              }}
            >
              <Plus size={14} aria-hidden /> {tr('birlikQoshish')}
            </Button>
          </fieldset>
        )}
        </form>

      <Modal icon={<Tag size={20} />}
        isOpen={showNewCategoryModal}
        onClose={() => setShowNewCategoryModal(false)}
        title={tr('yangiKategoriya')}
        size="sm"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={() => setShowNewCategoryModal(false)}>
            {tr('bekorQilish')}
          </Button>
          <Button type="submit" form="create-product-drawer-form" disabled={creatingCategory}>
            {tr('yaratish')}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('create-product-drawer-form') as HTMLFormElement | null)?.requestSubmit()}
    >
        <form id="create-product-drawer-form" onSubmit={handleCreateCategory} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Input
            label={tr('ozbekchaNomi')}
            value={newCategoryNameUz}
            onChange={(event) => setNewCategoryNameUz(event.target.value)}
            required
            autoFocus
          />
          <Input
            label={tr('ruschaNomi')}
            value={newCategoryNameRu}
            onChange={(event) => setNewCategoryNameRu(event.target.value)}
          />
      </form>
    </Modal>

      <Modal icon={<Ruler size={20} />}
        isOpen={showNewUnitModal}
        onClose={() => {
          setShowNewUnitModal(false);
          setNewUnitName('');
          setNewUnitCode('');
        }}
        title={tr('yangiOlchovBirligi')}
        size="sm"
      footer={
        <>
          <Button data-dialog-cancel
            type="button"
            variant="secondary"
            onClick={() => {
              setShowNewUnitModal(false);
              setNewUnitName('');
              setNewUnitCode('');
            }}
          >
            {tr('bekorQilish')}
          </Button>
          <Button type="submit" form="create-product-drawer-form-2" variant="primary" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Plus size={16} />
            {tr('qoshish')}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('create-product-drawer-form-2') as HTMLFormElement | null)?.requestSubmit()}
    >
        <form id="create-product-drawer-form-2" onSubmit={handleAddCustomUnit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-2) 0' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('birlikNomiMasalanGrammRulon')}
            </label>
            <Input
              value={newUnitName}
              onChange={(e) => setNewUnitName(e.target.value)}
              placeholder={tr('masalanGramm')}
              autoFocus
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('qisqartmasiMasalanGTRul')}
            </label>
            <Input
              value={newUnitCode}
              onChange={(e) => setNewUnitCode(e.target.value)}
              placeholder={tr('g')}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('bazaTuriHisobKitobUchun')}
            </label>
            <Select
              options={[
                { value: 'piece', label: tr('donaliDonaQutiBlok') },
                { value: 'kg', label: tr('vaznliKgGrammTonna') },
                { value: 'liter', label: tr('hajmliLitrMl') },
                { value: 'meter', label: tr('uzunlikMeyorMetrRulon') },
              ]}
              value={newUnitBaseType}
              onChange={(val) => setNewUnitBaseType(val)}
            />
          </div>
      </form>
    </Modal>
    </Drawer>
  );
};
