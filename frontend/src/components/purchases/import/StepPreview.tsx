'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  EyeOff,
  Merge,
  PlusCircle,
  RotateCcw,
  Search,
  Split,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { formatCurrency, formatNumber } from '@/lib/utils';
import type {
  CanonicalUnitCode,
  ImportPreviewRow,
  ImportSessionSummary,
} from '@shared/types';

interface StepPreviewProps {
  session: ImportSessionSummary;
  rows: ImportPreviewRow[];
  totalRows: number;
  page: number;
  pageSize: number;
  statusFilter: string;
  search: string;
  loading: boolean;
  products: Array<{ id: string; label: string }>;
  categories: Array<{ id: string; label: string }>;
  onFilterChange: (status: string) => void;
  onSearchChange: (q: string) => void;
  onPageChange: (page: number) => void;
  onRowUpdate: (rowNo: number, patch: Record<string, unknown>) => Promise<void>;
  onBulkUpdate: (patch: {
    rowNos: number[];
    categoryId?: string | null;
    unit?: string;
    productType?: 'PRODUCT' | 'RAW_MATERIAL';
    excluded?: boolean;
    mergeDuplicates?: boolean;
  }) => Promise<void>;
  onSplitCurrency: () => Promise<void>;
  onBack: () => void;
  onNext: () => void;
}

const UNIT_CODES: CanonicalUnitCode[] = ['piece', 'kg', 'liter', 'meter', 'box', 'pack'];

export function StepPreview({
  session,
  rows,
  totalRows,
  page,
  pageSize,
  statusFilter,
  search,
  loading,
  products,
  categories,
  onFilterChange,
  onSearchChange,
  onPageChange,
  onRowUpdate,
  onBulkUpdate,
  onSplitCurrency,
  onBack,
  onNext,
}: StepPreviewProps) {
  const t = useTranslations('purchaseImport');
  const locale = useLocale() as 'uz' | 'ru';

  const [selectedRowNos, setSelectedRowNos] = useState<number[]>([]);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkUnit, setBulkUnit] = useState('');
  const [bulkType, setBulkType] = useState('');
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [focusedRowNo, setFocusedRowNo] = useState<number | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftQty, setDraftQty] = useState('');
  const [draftPrice, setDraftPrice] = useState('');

  // Keyboard navigation in preview table (ArrowDown / ArrowUp / Enter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      ) {
        return;
      }
      if (rows.length === 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = rows.findIndex((r) => r.rowNo === focusedRowNo);
        const nextIdx =
          e.key === 'ArrowDown'
            ? curIdx === -1
              ? 0
              : Math.min(rows.length - 1, curIdx + 1)
            : curIdx <= 0
              ? 0
              : curIdx - 1;
        setFocusedRowNo(rows[nextIdx].rowNo);
      } else if (e.key === 'Enter' && focusedRowNo !== null && editingRow === null) {
        const targetRow = rows.find((r) => r.rowNo === focusedRowNo);
        if (targetRow) {
          e.preventDefault();
          setEditingRow(targetRow.rowNo);
          setDraftName(targetRow.displayName);
          setDraftQty(
            targetRow.parsedJson.quantity !== null && targetRow.parsedJson.quantity !== undefined
              ? String(targetRow.parsedJson.quantity)
              : '',
          );
          setDraftPrice(
            targetRow.parsedJson.unitPrice !== null && targetRow.parsedJson.unitPrice !== undefined
              ? String(targetRow.parsedJson.unitPrice)
              : '',
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rows, focusedRowNo, editingRow]);

  const hasDuplicates = rows.some((r) =>
    r.warnings.some((w) => w.code === 'DUPLICATE_IN_FILE'),
  );
  const hasMixedCurrency = session.detectedCurrencies.length > 1;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

  const toggleSelect = (rowNo: number) => {
    setSelectedRowNos((prev) =>
      prev.includes(rowNo) ? prev.filter((n) => n !== rowNo) : [...prev, rowNo],
    );
  };

  const toggleSelectAll = () => {
    const visible = rows.map((r) => r.rowNo);
    const allSelected = visible.length > 0 && visible.every((n) => selectedRowNos.includes(n));
    setSelectedRowNos(allSelected ? [] : visible);
  };

  const renderStatusPill = (row: ImportPreviewRow) => {
    if (row.excluded) {
      return (
        <span className="pi-status-pill pi-status-excluded">
          <EyeOff size={13} aria-hidden /> {t('status_EXCLUDED')}
        </span>
      );
    }
    if (row.matchStatus === 'MATCHED') {
      return (
        <span className="pi-status-pill pi-status-matched">
          <CheckCircle2 size={13} aria-hidden /> {t('status_MATCHED')}
        </span>
      );
    }
    if (row.matchStatus === 'NEW') {
      return (
        <span className="pi-status-pill pi-status-new">
          <PlusCircle size={13} aria-hidden /> {t('status_NEW')}
        </span>
      );
    }
    if (row.matchStatus === 'AMBIGUOUS') {
      return (
        <span className="pi-status-pill pi-status-ambiguous">
          <AlertTriangle size={13} aria-hidden /> {t('status_AMBIGUOUS')}
        </span>
      );
    }
    return (
      <span className="pi-status-pill pi-status-error">
        <AlertCircle size={13} aria-hidden /> {t('status_ERROR')}
      </span>
    );
  };

  const localizedName = (val: { uz?: string; ru?: string } | string | null | undefined) => {
    if (!val) return '—';
    if (typeof val === 'string') return val;
    return val[locale] || val.uz || val.ru || '—';
  };

  const startInlineEdit = (row: ImportPreviewRow) => {
    setEditingRow(row.rowNo);
    setDraftName(row.displayName);
    setDraftQty(row.parsedJson.quantity !== null && row.parsedJson.quantity !== undefined ? String(row.parsedJson.quantity) : '');
    setDraftPrice(row.parsedJson.unitPrice !== null && row.parsedJson.unitPrice !== undefined ? String(row.parsedJson.unitPrice) : '');
  };

  const commitInlineEdit = async (rowNo: number) => {
    await onRowUpdate(rowNo, {
      displayName: draftName.trim(),
      quantity: draftQty === '' ? null : Number(draftQty),
      unitPrice: draftPrice === '' ? null : Number(draftPrice),
    });
    setEditingRow(null);
  };

  const filters = [
    { key: 'ALL', label: t('filterAll'), count: session.counts.total },
    { key: 'ERROR', label: t('filterError'), count: session.counts.error, isError: true },
    { key: 'AMBIGUOUS', label: t('filterAmbiguous'), count: session.counts.ambiguous },
    { key: 'NEW', label: t('filterNew'), count: session.counts.new },
    { key: 'MATCHED', label: t('filterMatched'), count: session.counts.matched },
    { key: 'EXCLUDED', label: t('filterExcluded'), count: session.counts.excluded },
  ];

  // Compare file total against computed single-currency total
  const singleCurrencyTotal =
    session.totalsByCurrency.length === 1 ? session.totalsByCurrency[0] : null;
  const totalDiff =
    singleCurrencyTotal && session.fileTotalAmount !== null
      ? Math.abs(singleCurrencyTotal.amount - session.fileTotalAmount)
      : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* Mixed currency warning */}
      {hasMixedCurrency && (
        <div className="pi-banner pi-banner-warning" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} aria-hidden />
            <span>
              {t('mixedCurrencyWarning', {
                currencies: session.detectedCurrencies.join(', '),
              })}
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void onSplitCurrency()}>
            <Split size={15} aria-hidden /> {t('splitByCurrency')}
          </Button>
        </div>
      )}

      {/* Duplicate rows merge banner */}
      {hasDuplicates && (
        <div className="pi-banner pi-banner-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Merge size={16} aria-hidden />
            <span>{t('duplicatesBanner')}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onBulkUpdate({ rowNos: [], mergeDuplicates: true })}
          >
            {t('mergeDuplicates')}
          </Button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="pi-card" style={{ padding: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div className="pi-chips">
            {filters.map((f) => {
              const active = statusFilter === f.key;
              const cls = active
                ? f.isError && f.count > 0
                  ? 'pi-chip pi-chip-error-active'
                  : 'pi-chip pi-chip-active'
                : 'pi-chip';
              return (
                <button
                  key={f.key}
                  type="button"
                  className={cls}
                  onClick={() => onFilterChange(f.key)}
                >
                  <span>{f.label}</span>
                  <span>({f.count})</span>
                </button>
              );
            })}
          </div>

          <div style={{ position: 'relative', minWidth: 220, flex: '0 1 280px' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-tertiary)',
              }}
              aria-hidden
            />
            <Input
              placeholder={t('searchRowsPlaceholder')}
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              style={{ paddingLeft: 32 }}
            />
          </div>
        </div>

        {/* Bulk actions bar */}
        {selectedRowNos.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              padding: '10px 12px',
              background: 'var(--color-primary-50)',
              border: '1px solid var(--color-primary-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <strong style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary-700)' }}>
              {t('selectedCount', { count: selectedRowNos.length })}
            </strong>
            <div style={{ width: 150 }}>
              <Select
                placeholder={t('field_category')}
                value={bulkCategory}
                onChange={(v) => setBulkCategory(v)}
                options={categories.map((c) => ({ value: c.id, label: c.label }))}
              />
            </div>
            <div style={{ width: 120 }}>
              <Select
                placeholder={t('field_unit')}
                value={bulkUnit}
                onChange={(v) => setBulkUnit(v)}
                options={UNIT_CODES.map((c) => ({ value: c, label: t(`unit_${c}` as 'unit_piece') }))}
              />
            </div>
            <div style={{ width: 130 }}>
              <Select
                placeholder={t('field_variant')}
                value={bulkType}
                onChange={(v) => setBulkType(v)}
                options={[
                  { value: 'PRODUCT', label: t('typeProduct') },
                  { value: 'RAW_MATERIAL', label: t('typeRawMaterial') },
                ]}
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await onBulkUpdate({
                  rowNos: selectedRowNos,
                  ...(bulkCategory ? { categoryId: bulkCategory } : {}),
                  ...(bulkUnit ? { unit: bulkUnit } : {}),
                  ...(bulkType
                    ? { productType: bulkType as 'PRODUCT' | 'RAW_MATERIAL' }
                    : {}),
                });
                setSelectedRowNos([]);
              }}
            >
              {t('applyBulk')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await onBulkUpdate({ rowNos: selectedRowNos, excluded: true });
                setSelectedRowNos([]);
              }}
            >
              <Trash2 size={14} aria-hidden /> {t('excludeSelected')}
            </Button>
          </div>
        )}
      </div>

      {/* Desktop wide table */}
      <div className="pi-desktop-table pi-table-wrap">
        <table className="pi-table">
          <thead>
            <tr>
              <th className="pi-sticky-1" style={{ width: 42 }}>
                <input
                  type="checkbox"
                  aria-label={t('selectAll')}
                  checked={rows.length > 0 && rows.every((r) => selectedRowNos.includes(r.rowNo))}
                  onChange={toggleSelectAll}
                />
              </th>
              <th className="pi-sticky-2" style={{ width: 52 }}>№</th>
              <th style={{ minWidth: 118 }}>{t('colStatus')}</th>
              <th style={{ minWidth: 260 }}>{t('colProductName')}</th>
              <th style={{ minWidth: 92 }}>{t('colQty')}</th>
              <th style={{ minWidth: 100 }}>{t('colUnit')}</th>
              <th style={{ minWidth: 110 }}>{t('colPrice')}</th>
              <th style={{ minWidth: 115, textAlign: 'right' }}>{t('colSum')}</th>
              <th style={{ minWidth: 220 }}>{t('colSystemMatch')}</th>
              <th style={{ width: 92 }}>{t('colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: 32, color: 'var(--color-text-tertiary)' }}>
                  {t('loading')}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: 32, color: 'var(--color-text-tertiary)' }}>
                  {t('noRows')}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isEditing = editingRow === row.rowNo;
                const qty = row.parsedJson.quantity ?? null;
                const price = row.parsedJson.unitPrice ?? null;
                const sum = row.parsedJson.computedTotal ?? null;
                const rawPreview = Object.values(row.rawJson).slice(0, 4).join(' | ');
                const rowClass = row.excluded
                  ? 'pi-row-excluded'
                  : row.matchStatus === 'ERROR'
                    ? 'pi-row-error'
                    : row.matchStatus === 'AMBIGUOUS'
                      ? 'pi-row-ambiguous'
                      : '';
                const rowCurrency = row.parsedJson.currency ?? session.settings.currency ?? '';

                return (
                  <tr
                    key={row.id}
                    className={rowClass}
                    data-focused={focusedRowNo === row.rowNo || undefined}
                    onClick={() => setFocusedRowNo(row.rowNo)}
                    style={
                      focusedRowNo === row.rowNo
                        ? { outline: '2px solid var(--color-primary-500)', outlineOffset: '-2px' }
                        : undefined
                    }
                  >
                    <td className="pi-sticky-1">
                      <input
                        type="checkbox"
                        checked={selectedRowNos.includes(row.rowNo)}
                        onChange={() => toggleSelect(row.rowNo)}
                      />
                    </td>
                    <td className="pi-sticky-2 tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                      {row.rowNo}
                    </td>
                    <td>{renderStatusPill(row)}</td>
                    <td>
                      {isEditing ? (
                        <input
                          className="pi-inline-input"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineEdit(row.rowNo);
                            if (e.key === 'Escape') setEditingRow(null);
                          }}
                        />
                      ) : (
                        <div
                          style={{ fontWeight: 'var(--font-medium)', cursor: 'pointer' }}
                          onClick={() => startInlineEdit(row)}
                          title={t('clickToEdit')}
                        >
                          {row.displayName || '—'}
                        </div>
                      )}
                      {rawPreview && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: 2 }}>
                          {rawPreview}
                        </div>
                      )}
                      {row.errors.map((err, i) => (
                        <div
                          key={`e-${i}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '11px',
                            color: 'var(--color-error-700)',
                            marginTop: 3,
                            fontWeight: 500,
                          }}
                        >
                          <AlertCircle size={12} aria-hidden />
                          <span>{locale === 'ru' ? err.messageRu : err.messageUz}</span>
                        </div>
                      ))}
                      {row.warnings.map((w, i) => (
                        <div
                          key={`w-${i}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '11px',
                            color: 'var(--color-warning-700)',
                            marginTop: 3,
                          }}
                        >
                          <AlertTriangle size={12} aria-hidden />
                          <span>{locale === 'ru' ? w.messageRu : w.messageUz}</span>
                        </div>
                      ))}
                    </td>
                    <td className="tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          step="any"
                          className="pi-inline-input"
                          value={draftQty}
                          onChange={(e) => setDraftQty(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineEdit(row.rowNo);
                          }}
                        />
                      ) : (
                        <span onClick={() => startInlineEdit(row)} style={{ cursor: 'pointer' }}>
                          {qty !== null ? formatNumber(qty) : '—'}
                        </span>
                      )}
                    </td>
                    <td>
                      <Select
                        value={row.parsedJson.unit ?? 'piece'}
                        onChange={(val) =>
                          void onRowUpdate(row.rowNo, { unit: val })
                        }
                        options={UNIT_CODES.map((c) => ({
                          value: c,
                          label: t(`unit_${c}` as 'unit_piece'),
                        }))}
                      />
                    </td>
                    <td className="tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          step="any"
                          className="pi-inline-input"
                          value={draftPrice}
                          onChange={(e) => setDraftPrice(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineEdit(row.rowNo);
                          }}
                        />
                      ) : (
                        <span onClick={() => startInlineEdit(row)} style={{ cursor: 'pointer' }}>
                          {price !== null ? formatNumber(price) : '0'}
                        </span>
                      )}
                    </td>
                    <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 'var(--font-semibold)' }}>
                      {sum !== null && rowCurrency
                        ? formatCurrency(sum, locale, rowCurrency)
                        : sum !== null
                          ? formatNumber(sum)
                          : '—'}
                    </td>
                    <td>
                      {row.matchStatus === 'AMBIGUOUS' && row.candidates.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {row.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() =>
                                void onRowUpdate(row.rowNo, {
                                  selectedProductId: cand.id,
                                })
                              }
                              style={{
                                textAlign: 'left',
                                fontSize: '11px',
                                padding: '4px 6px',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--color-warning-200)',
                                background: 'var(--color-bg-secondary)',
                                cursor: 'pointer',
                              }}
                            >
                              <strong>{cand.name}</strong> ({cand.sku}) · {cand.score}%
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              void onRowUpdate(row.rowNo, { forceNew: true })
                            }
                            style={{
                              textAlign: 'left',
                              fontSize: '11px',
                              padding: '3px 6px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--color-info-100)',
                              background: 'var(--color-info-50)',
                              color: 'var(--color-info-700)',
                              cursor: 'pointer',
                            }}
                          >
                            + {t('markAsNew')}
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {row.matchedProduct && (
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-success-700)', fontWeight: 500 }}>
                              {localizedName(row.matchedProduct.name)} ({row.matchedProduct.sku})
                            </div>
                          )}
                          <Select
                            value={row.productId ?? '__NEW__'}
                            searchable
                            onChange={(val) => {
                              if (val === '__NEW__') {
                                void onRowUpdate(row.rowNo, { forceNew: true });
                              } else {
                                void onRowUpdate(row.rowNo, { selectedProductId: val });
                              }
                            }}
                            options={[
                              { value: '__NEW__', label: `+ ${t('createNewProduct')}` },
                              ...products.map((p) => ({ value: p.id, label: p.label })),
                            ]}
                          />
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {isEditing ? (
                          <Button size="sm" onClick={() => void commitInlineEdit(row.rowNo)}>
                            OK
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={row.excluded ? t('restoreRow') : t('excludeRow')}
                            onClick={() =>
                              void onRowUpdate(row.rowNo, { excluded: !row.excluded })
                            }
                          >
                            {row.excluded ? (
                              <RotateCcw size={15} aria-hidden />
                            ) : (
                              <Trash2 size={15} aria-hidden />
                            )}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile card view (< 768px) */}
      <div className="pi-mobile-cards">
        {rows.map((row) => {
          const rowCurrency = row.parsedJson.currency ?? session.settings.currency ?? '';
          const sum = row.parsedJson.computedTotal ?? null;
          return (
            <div
              key={row.id}
              className={`pi-mobile-card ${row.excluded ? 'pi-row-excluded' : ''}`}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                  #{row.rowNo}
                </span>
                {renderStatusPill(row)}
              </div>
              <div style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)' }}>
                {row.displayName || '—'}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                <span>
                  {row.parsedJson.quantity ?? '—'} {t(`unit_${row.parsedJson.unit ?? 'piece'}` as 'unit_piece')} × {row.parsedJson.unitPrice ?? 0}
                </span>
                <strong className="tabular-nums">
                  {sum !== null && rowCurrency
                    ? formatCurrency(sum, locale, rowCurrency)
                    : sum !== null
                      ? formatNumber(sum)
                      : '—'}
                </strong>
              </div>
              {row.errors.map((err, i) => (
                <div key={`me-${i}`} style={{ fontSize: '11px', color: 'var(--color-error-700)', display: 'flex', gap: 4, alignItems: 'center' }}>
                  <AlertCircle size={12} aria-hidden /> {locale === 'ru' ? err.messageRu : err.messageUz}
                </div>
              ))}
              {row.warnings.map((w, i) => (
                <div key={`mw-${i}`} style={{ fontSize: '11px', color: 'var(--color-warning-700)', display: 'flex', gap: 4, alignItems: 'center' }}>
                  <AlertTriangle size={12} aria-hidden /> {locale === 'ru' ? w.messageRu : w.messageUz}
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void onRowUpdate(row.rowNo, { excluded: !row.excluded })}
                >
                  {row.excluded ? t('restoreRow') : t('excludeRow')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            {t('prev')}
          </Button>
          <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {page} / {totalPages}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            {t('next')}
          </Button>
        </div>
      )}

      {/* Pinned summary footer */}
      <div className="pi-footer-bar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 18px', fontSize: 'var(--text-sm)' }}>
          <span>
            {t('summaryActive')}: <strong>{session.counts.active}</strong>
          </span>
          <span style={{ color: 'var(--color-success-700)' }}>
            {t('status_MATCHED')}: <strong>{session.counts.matched}</strong>
          </span>
          <span style={{ color: 'var(--color-info-700)' }}>
            {t('status_NEW')}: <strong>{session.counts.new}</strong>
          </span>
          {session.counts.ambiguous > 0 && (
            <span style={{ color: 'var(--color-warning-700)' }}>
              {t('status_AMBIGUOUS')}: <strong>{session.counts.ambiguous}</strong>
            </span>
          )}
          {session.counts.error > 0 && (
            <button
              type="button"
              onClick={() => onFilterChange('ERROR')}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--color-error-700)',
                fontWeight: 'var(--font-bold)',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              {t('status_ERROR')}: {session.counts.error}
            </button>
          )}
          {session.totalsByCurrency.map((tc) => (
            <span key={tc.currency} className="tabular-nums">
              {t('totalSum')}:{' '}
              <strong>
                {tc.currency !== '—'
                  ? formatCurrency(tc.amount, locale, tc.currency)
                  : formatNumber(tc.amount)}
              </strong>
            </span>
          ))}
          {totalDiff > 1 && session.fileTotalAmount !== null && (
            <span style={{ color: 'var(--color-warning-700)', fontSize: 'var(--text-xs)' }}>
              ({t('fileTotalDiff')}: {formatNumber(session.fileTotalAmount)})
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="secondary" onClick={onBack}>
            {t('back')}
          </Button>
          <Button disabled={hasMixedCurrency || session.counts.active === 0} onClick={onNext}>
            {t('goToConfirm')} <ArrowRight size={16} aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
