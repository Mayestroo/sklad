'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight, Sparkles, Tag } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { CURRENCY_OPTIONS } from '@/lib/utils';
import type {
  CanonicalUnitCode,
  ImportExtraLabels,
  ImportFieldKey,
  ImportNameTemplatePart,
  ImportSessionSummary,
  ImportSettings,
} from '@shared/types';
import { buildProductDisplayName } from '@shared/purchases/import-normalizer';

interface StepMappingProps {
  session: ImportSessionSummary;
  categories: Array<{ id: string; label: string }>;
  saving: boolean;
  onApplyMapping: (payload: {
    sheetName: string;
    headerRow: number;
    columnMap: Record<string, ImportFieldKey>;
    nameTemplate: ImportNameTemplatePart[];
    extraLabels: ImportExtraLabels;
    settings: ImportSettings;
  }) => void;
  onBack: () => void;
}

const NAME_PART_KEYS: ImportNameTemplatePart[] = [
  'name',
  'color',
  'size',
  'variant',
  'extra1',
  'extra2',
  'extra3',
];

const UNIT_CODES: CanonicalUnitCode[] = ['piece', 'kg', 'liter', 'meter', 'box', 'pack'];

export function StepMapping({
  session,
  categories,
  saving,
  onApplyMapping,
  onBack,
}: StepMappingProps) {
  const t = useTranslations('purchaseImport');

  const [sheetName, setSheetName] = useState(session.sheetName ?? session.sheets[0] ?? '');
  const [headerRow, setHeaderRow] = useState(session.headerRow || 1);
  const [columnMap, setColumnMap] = useState<Record<string, ImportFieldKey>>(session.columnMap);
  const [nameTemplate, setNameTemplate] = useState<ImportNameTemplatePart[]>(session.nameTemplate);
  const [extraLabels, setExtraLabels] = useState<ImportExtraLabels>(session.extraLabels ?? {});
  const [settings, setSettings] = useState<ImportSettings>({
    currency: session.settings.currency ?? '',
    vatIncluded: session.settings.vatIncluded ?? false,
    defaultUnit: session.settings.defaultUnit ?? 'piece',
    defaultProductType: session.settings.defaultProductType ?? 'PRODUCT',
    defaultCategoryId: session.settings.defaultCategoryId ?? '',
    priceSource: session.settings.priceSource ?? 'unitPrice',
    priceVarianceThresholdPercent: session.settings.priceVarianceThresholdPercent ?? 20,
    synonyms: session.settings.synonyms,
  });

  const fieldOptions = useMemo(
    () => [
      { value: 'ignore', label: t('field_ignore') },
      { value: 'name', label: t('field_name') },
      { value: 'color', label: t('field_color') },
      { value: 'size', label: t('field_size') },
      { value: 'variant', label: t('field_variant') },
      { value: 'extra1', label: extraLabels.extra1?.trim() || t('field_extra1') },
      { value: 'extra2', label: extraLabels.extra2?.trim() || t('field_extra2') },
      { value: 'extra3', label: extraLabels.extra3?.trim() || t('field_extra3') },
      { value: 'supplierCode', label: t('field_supplierCode') },
      { value: 'barcode', label: t('field_barcode') },
      { value: 'quantity', label: t('field_quantity') },
      { value: 'unit', label: t('field_unit') },
      { value: 'unitPrice', label: t('field_unitPrice') },
      { value: 'totalPrice', label: t('field_totalPrice') },
      { value: 'currency', label: t('field_currency') },
      { value: 'category', label: t('field_category') },
    ],
    [t, extraLabels],
  );

  // Build live sample preview name from first sample row
  const previewName = useMemo(() => {
    const firstRow = session.sampleRows[0] ?? [];
    const fields: Record<string, string> = {};
    for (const [colStr, field] of Object.entries(columnMap)) {
      if (field === 'ignore') continue;
      const val = firstRow[Number(colStr)];
      if (val) fields[field] = fields[field] ? `${fields[field]} ${val}` : val;
    }
    const built = buildProductDisplayName(fields, nameTemplate);
    return built || 'Грильято, чёрный, 10×10×40, мама';
  }, [session.sampleRows, columnMap, nameTemplate]);

  const mappedValues = Object.values(columnMap);
  const hasName = mappedValues.includes('name');
  const hasQty = mappedValues.includes('quantity');
  const hasPriceOrTotal = mappedValues.includes('unitPrice') || mappedValues.includes('totalPrice');
  const canContinue = hasName && hasQty && hasPriceOrTotal;

  const togglePart = (part: ImportNameTemplatePart) => {
    setNameTemplate((prev) =>
      prev.includes(part) ? prev.filter((p) => p !== part) : [...prev, part],
    );
  };

  const movePart = (part: ImportNameTemplatePart, dir: -1 | 1) => {
    setNameTemplate((prev) => {
      const idx = prev.indexOf(part);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const labelForPart = (part: ImportNameTemplatePart) => {
    if (part === 'extra1') return extraLabels.extra1?.trim() || t('field_extra1');
    if (part === 'extra2') return extraLabels.extra2?.trim() || t('field_extra2');
    if (part === 'extra3') return extraLabels.extra3?.trim() || t('field_extra3');
    return t(`field_${part}` as 'field_name');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {/* Live name template preview */}
      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)' }}>
              {t('step2Heading')}
            </h2>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              {t('step2Hint')}
            </p>
          </div>
          {session.templateId && (
            <span className="pi-status-pill pi-status-new">
              <Sparkles size={13} aria-hidden /> {t('templateApplied')}
            </span>
          )}
        </div>

        <div className="pi-template-preview">
          <Tag size={16} style={{ color: 'var(--color-primary-600)', flexShrink: 0 }} aria-hidden />
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', fontWeight: 500 }}>
            {t('namePreviewLabel')}:
          </span>
          <span>{previewName}</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {NAME_PART_KEYS.map((part) => {
            const active = nameTemplate.includes(part);
            const order = nameTemplate.indexOf(part) + 1;
            return (
              <div
                key={part}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  borderRadius: '9999px',
                  border: `1px solid ${active ? 'var(--color-primary-600)' : 'var(--color-border)'}`,
                  background: active ? 'var(--color-primary-600)' : 'var(--color-bg-secondary)',
                  color: active ? 'var(--color-text-inverse)' : 'var(--color-text-secondary)',
                  padding: active ? '2px 4px 2px 10px' : '0',
                }}
              >
                <button
                  type="button"
                  onClick={() => togglePart(part)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: 'none',
                    border: 'none',
                    color: 'inherit',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--font-semibold)',
                    cursor: 'pointer',
                    padding: active ? '4px 4px 4px 0' : '6px 12px',
                  }}
                >
                  {active && <span>{order}.</span>}
                  <span>{labelForPart(part)}</span>
                </button>
                {active && (
                  <>
                    <button
                      type="button"
                      disabled={order <= 1}
                      aria-label={`${labelForPart(part)} ←`}
                      onClick={() => movePart(part, -1)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'inherit',
                        cursor: order <= 1 ? 'not-allowed' : 'pointer',
                        opacity: order <= 1 ? 0.35 : 0.9,
                        padding: 3,
                        display: 'inline-flex',
                      }}
                    >
                      <ArrowLeft size={12} aria-hidden />
                    </button>
                    <button
                      type="button"
                      disabled={order >= nameTemplate.length}
                      aria-label={`${labelForPart(part)} →`}
                      onClick={() => movePart(part, 1)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'inherit',
                        cursor: order >= nameTemplate.length ? 'not-allowed' : 'pointer',
                        opacity: order >= nameTemplate.length ? 0.35 : 0.9,
                        padding: 3,
                        display: 'inline-flex',
                      }}
                    >
                      <ArrowRight size={12} aria-hidden />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Sheet & header row */}
        <div className="pi-grid-3" style={{ marginTop: 8 }}>
          {session.sheets.length > 1 && (
            <Select
              label={t('sheetLabel')}
              value={sheetName}
              onChange={(val) => setSheetName(val)}
              options={session.sheets.map((s) => ({ value: s, label: s }))}
            />
          )}
          <Input
            label={t('headerRowLabel')}
            type="number"
            min={1}
            max={50}
            value={String(headerRow)}
            onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value) || 1))}
          />
          <Select
            label={t('priceSourceLabel')}
            value={settings.priceSource ?? 'unitPrice'}
            onChange={(val) =>
              setSettings((prev) => ({
                ...prev,
                priceSource: val === 'fromTotal' ? 'fromTotal' : 'unitPrice',
              }))
            }
            options={[
              { value: 'unitPrice', label: t('priceSourceUnit') },
              { value: 'fromTotal', label: t('priceSourceTotal') },
            ]}
          />
        </div>
      </div>

      {/* Column mapping table with 5 sample rows */}
      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-bold)' }}>
          {t('columnMappingTitle')}
        </h3>

        {!canContinue && (
          <div className="pi-banner pi-banner-warning">
            {t('requiredMappingMissing')}
          </div>
        )}

        <div className="pi-table-wrap">
          <table className="pi-table">
            <thead>
              <tr>
                <th>{t('fileColumn')}</th>
                <th style={{ minWidth: 210 }}>{t('systemField')}</th>
                <th>{t('sampleValues')}</th>
              </tr>
            </thead>
            <tbody>
              {session.headers.map((header, colIdx) => {
                const key = String(colIdx);
                const samples = session.sampleRows
                  .map((r) => r[colIdx])
                  .filter(Boolean)
                  .slice(0, 5);
                return (
                  <tr key={key}>
                    <td style={{ fontWeight: 'var(--font-semibold)', whiteSpace: 'nowrap' }}>
                      {header}
                    </td>
                    <td>
                      <Select
                        value={columnMap[key] ?? 'ignore'}
                        onChange={(val) =>
                          setColumnMap((prev) => ({
                            ...prev,
                            [key]: val as ImportFieldKey,
                          }))
                        }
                        options={fieldOptions}
                      />
                    </td>
                    <td style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)' }}>
                      {samples.length > 0 ? samples.join(' · ') : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Optional labels for custom attributes */}
        <div className="pi-grid-3">
          {(['extra1', 'extra2', 'extra3'] as const).map((ek) => (
            <Input
              key={ek}
              label={t(`field_${ek}` as 'field_extra1')}
              placeholder={t('extraAttrPlaceholder')}
              value={extraLabels[ek] ?? ''}
              onChange={(e) =>
                setExtraLabels((prev) => ({ ...prev, [ek]: e.target.value }))
              }
            />
          ))}
        </div>
      </div>

      {/* Default import settings */}
      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-bold)' }}>
          {t('defaultsTitle')}
        </h3>
        <div className="pi-grid-3">
          <Select
            label={t('defaultCurrency')}
            placeholder={t('selectCurrency')}
            value={settings.currency ?? ''}
            onChange={(val) => setSettings((prev) => ({ ...prev, currency: val || undefined }))}
            options={[{ value: '', label: t('fromFile') }, ...CURRENCY_OPTIONS]}
          />
          <Select
            label={t('defaultUnit')}
            value={settings.defaultUnit ?? 'piece'}
            onChange={(val) =>
              setSettings((prev) => ({ ...prev, defaultUnit: val as CanonicalUnitCode }))
            }
            options={UNIT_CODES.map((code) => ({ value: code, label: t(`unit_${code}` as 'unit_piece') }))}
          />
          <Select
            label={t('defaultProductType')}
            value={settings.defaultProductType ?? 'PRODUCT'}
            onChange={(val) =>
              setSettings((prev) => ({
                ...prev,
                defaultProductType: val === 'RAW_MATERIAL' ? 'RAW_MATERIAL' : 'PRODUCT',
              }))
            }
            options={[
              { value: 'PRODUCT', label: t('typeProduct') },
              { value: 'RAW_MATERIAL', label: t('typeRawMaterial') },
            ]}
          />
          <Select
            label={t('defaultCategory')}
            placeholder={t('none')}
            value={settings.defaultCategoryId ?? ''}
            onChange={(val) =>
              setSettings((prev) => ({ ...prev, defaultCategoryId: val || null }))
            }
            options={[{ value: '', label: t('none') }, ...categories.map((c) => ({ value: c.id, label: c.label }))]}
          />
          <Select
            label={t('vatMode')}
            value={settings.vatIncluded ? 'included' : 'excluded'}
            onChange={(val) =>
              setSettings((prev) => ({ ...prev, vatIncluded: val === 'included' }))
            }
            options={[
              { value: 'excluded', label: t('vatExcluded') },
              { value: 'included', label: t('vatIncluded') },
            ]}
          />
        </div>
      </div>

      <div className="pi-footer-bar">
        <Button variant="secondary" onClick={onBack}>
          {t('back')}
        </Button>
        <Button
          disabled={!canContinue}
          loading={saving}
          onClick={() =>
            onApplyMapping({
              sheetName,
              headerRow,
              columnMap,
              nameTemplate: nameTemplate.length > 0 ? nameTemplate : ['name'],
              extraLabels,
              settings: {
                ...settings,
                currency: settings.currency || undefined,
                defaultCategoryId: settings.defaultCategoryId || null,
              },
            })
          }
        >
          {t('goToPreview')} <ArrowRight size={16} aria-hidden />
        </Button>
      </div>
    </div>
  );
}
