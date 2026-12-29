'use client';

import { quantityWithUnit } from '@/lib/units';
import { QuantityInput } from '@/components/ui/QuantityInput';
import { useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { Pager } from '@/components/ui/list/Pager';
import { DOCUMENT_PAGE_SIZE, listPageOf, withPage, type PagedOrArray } from '@/lib/paged-list';
import { formatDate, errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ArrowRight, ArrowRightLeft, Send, CheckCircle, Plus, Trash2, X, ArrowLeftRight } from 'lucide-react';
import { StockTransfer, Product } from '@shared/types';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import type { Warehouse as WarehouseRow } from '@shared/types';

export default function StockTransfersPage() {
  const tx = useTranslations('screens.inventoryTransfersPage');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();
  const confirm = useConfirm();

  // Each board column is its own server-paged list: received transfers grow
  // without bound, the open ones stay few.
  const [columnPages, setColumnPages] = useState<Record<string, number>>({});
  const columnEndpoint = (status: string) =>
    withPage(`/inventory/transfers?status=${status}`, columnPages[status] ?? 1, DOCUMENT_PAGE_SIZE);
  const draftQuery = useApiQuery<PagedOrArray<StockTransfer>>(columnEndpoint('DRAFT'), { keepPrevious: true });
  const transitQuery = useApiQuery<PagedOrArray<StockTransfer>>(columnEndpoint('IN_TRANSIT'), { keepPrevious: true });
  const receivedQuery = useApiQuery<PagedOrArray<StockTransfer>>(columnEndpoint('RECEIVED'), { keepPrevious: true });
  const columnQueries: Record<string, typeof draftQuery> = { DRAFT: draftQuery, IN_TRANSIT: transitQuery, RECEIVED: receivedQuery };
  const warehousesQuery = useApiQuery<WarehouseRow[]>('/tenants/warehouses');
  const productsQuery = useApiQuery<Product[]>('/inventory/products');
  const pageQueries = [draftQuery, transitQuery, receivedQuery, warehousesQuery, productsQuery];
  const transferTotal = [draftQuery, transitQuery, receivedQuery].reduce(
    (sum, q, i) => sum + listPageOf(q.data, columnPages[['DRAFT', 'IN_TRANSIT', 'RECEIVED'][i]] ?? 1, DOCUMENT_PAGE_SIZE).total,
    0,
  );
  const warehouses = warehousesQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const loading = pageQueries.some((q) => q.isPending);
  const failedQuery = pageQueries.find((q) => q.isError);

  // Transfer creation modal
  const [modalOpen, setModalOpen] = useState(false);
  const [sourceWarehouseId, setSourceWarehouseId] = useState('');
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [comment, setComment] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [items, setItems] = useState<{ productId: string; productName: string; quantity: number; unit?: string }[]>([]);

  // Delete modal state
  const [deleteConfirmTransfer, setDeleteConfirmTransfer] = useState<StockTransfer | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDeleteTransfer = async () => {
    if (!token || !company || !deleteConfirmTransfer) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/inventory/transfers/${deleteConfirmTransfer.id}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      setDeleteConfirmTransfer(null);
      fetchTransfers();
    } catch (err) {
      setDeleteError(errorMessage(err) || (tx('ochirishdaXatolik')));
    } finally {
      setDeleteLoading(false);
    }
  };

  const fetchTransfers = () => {
    pageQueries.forEach((q) => void q.refetch());
  };

  const handleAddItem = () => {
    if (!selectedProductId || quantity <= 0) return;
    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod) return;
    const name = prod.name[locale] || prod.name.ru || prod.name.uz;
    setItems((prev) => [...prev, { productId: prod.id, productName: name, quantity, unit: prod.unitOfMeasure }]);
    setSelectedProductId('');
    setQuantity(1);
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company) return;
    if (!sourceWarehouseId || !targetWarehouseId) {
      toast.warning(tx('omborlarniTanlang'));
      return;
    }
    if (sourceWarehouseId === targetWarehouseId) {
      toast.warning(tx('chiquvchiVaKiruvchiOmborBir'));
      return;
    }
    if (items.length === 0) {
      toast.warning(tx('kamidaBittaTovarQoshing'));
      return;
    }

    setCreateLoading(true);
    try {
      await apiFetch('/inventory/transfers', {
        token,
        tenantId: company.id,
        locale,
        method: 'POST',
        body: JSON.stringify({
          sourceWarehouseId,
          targetWarehouseId,
          comment,
          items,
        }),
      });
      setModalOpen(false);
      setItems([]);
      setComment('');
      toast.success(tx('otkazmaMuvaffaqiyatliYaratildi'));
      fetchTransfers();
    } catch (err) {
      toast.error(errorMessage(err) || (tx('otkazmaniYaratishdaXatolik')));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleShip = async (id: string) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tx('otkazmaniJonatish'),
      description: tx('tovarlarniChiquvchiOmbordanJonatishniShi'),
      variant: 'info',
      confirmText: tx('jonatish'),
      cancelText: tx('bekorQilish'),
    });
    if (!ok) return;

    try {
      await apiFetch(`/inventory/transfers/${id}/ship`, {
        token,
        tenantId: company.id,
        locale,
        method: 'POST',
      });
      toast.success(tx('tovarlarJonatildi'));
      fetchTransfers();
    } catch (err) {
      toast.error(errorMessage(err) || (tx('otkazmaniJonatishdaXatolik')));
    }
  };

  const handleReceive = async (id: string) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tx('otkazmaniQabulQilish'),
      description: tx('tovarlarniKiruvchiOmborgaQabulQilishni'),
      variant: 'info',
      confirmText: tx('qabulQilish'),
      cancelText: tx('bekorQilish'),
    });
    if (!ok) return;

    try {
      await apiFetch(`/inventory/transfers/${id}/receive`, {
        token,
        tenantId: company.id,
        locale,
        method: 'POST',
      });
      toast.success(tx('tovarlarOmborgaQabulQilindi'));
      fetchTransfers();
    } catch (err) {
      toast.error(errorMessage(err) || (tx('otkazmaniQabulQilishdaXatolik')));
    }
  };

  const handleCancel = async (tr: StockTransfer) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tx('otkazmaniBekorQilish'),
      description: tx('otkazmaniBekorQilishTavsif', { transferNumber: tr.transferNumber }),
      variant: 'warning',
      confirmText: tx('bekorQilish'),
      cancelText: tx('yopish'),
    });
    if (!ok) return;

    try {
      await apiFetch(`/inventory/transfers/${tr.id}/cancel`, {
        token,
        tenantId: company.id,
        locale,
        method: 'POST',
      });
      toast.success(tx('otkazmaBekorQilindi'));
      fetchTransfers();
    } catch (err) {
      toast.error(errorMessage(err) || (tx('otkazmaniBekorQilishdaXatolik')));
    }
  };



  const warehouseOptions = warehouses.map((w) => ({
    value: w.id,
    label: w.name[locale] || w.name.ru || w.name.uz,
  }));

  const productOptions = products.map((p) => ({
    value: p.id,
    label: `${p.name[locale] || p.name.ru || p.name.uz} (${p.sku})`,
  }));

  const tt = useTranslations('rd.transfers');
  const whName = (w?: { name?: { uz?: string; ru?: string } | null } | null) => (w?.name ? w.name[locale] || w.name.ru || w.name.uz || '—' : '—');
  const columnsDef = [
    { status: 'DRAFT', title: tt('colDraft'), hint: tt('colDraftHint'), tone: 'warning' },
    { status: 'IN_TRANSIT', title: tt('colTransit'), hint: tt('colTransitHint'), tone: 'info' },
    { status: 'RECEIVED', title: tt('colReceived'), hint: tt('colReceivedHint'), tone: 'success' },
  ] as const;

  return (
    <div className="rd-page">
      <PageHeader
        title={tx('omborlararoKochirish')}
        subtitle={tt('subtitle')}
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            <Plus size={16} aria-hidden /> {tx('yangiOtkazma')}
          </Button>
        }
      />

      {failedQuery ? (
        <LoadError
          error={failedQuery.error}
          onRetry={() => pageQueries.filter((q) => q.isError).forEach((q) => void q.refetch())}
          retrying={pageQueries.some((q) => q.isFetching)}
        />
      ) : loading ? (
        <SkeletonRows rows={4} columns={3} />
      ) : transferTotal === 0 ? (
        <div className="rd-table-card">
          <EmptyState
            icon={ArrowRightLeft}
            title={tx('hozirchaOmborlararoKochirishlarMavjudEma')}
            description={tt('emptyHint')}
            action={<Button onClick={() => setModalOpen(true)}><Plus size={16} aria-hidden /> {tx('yangiOtkazma')}</Button>}
          />
        </div>
      ) : (
        /* Workflow board: created → on the way → received; the next step is on each card */
        <div className="tr-board">
          {columnsDef.map((col) => {
            const columnQuery = columnQueries[col.status];
            const columnPage = columnPages[col.status] ?? 1;
            const { rows: list, total: columnTotal } = listPageOf(columnQuery.data, columnPage, DOCUMENT_PAGE_SIZE);
            return (
              <section key={col.status} className={`tr-col rd-tone-${col.tone}`} aria-labelledby={`tr-${col.status}`}>
                <header>
                  <h2 id={`tr-${col.status}`}>{col.title} <span className="rd-chip-count">{columnTotal}</span></h2>
                  <p>{col.hint}</p>
                </header>
                {list.length === 0 ? (
                  <p className="tr-empty">{tt('none')}</p>
                ) : (
                  <ul>
                    {list.map((tr) => (
                      <li key={tr.id} className="tr-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong className="tabular-nums">{tr.transferNumber}</strong>
                          <span className="rd-sub" style={{ marginTop: 0 }}>{formatDate(tr.transferDate, locale)}</span>
                        </div>
                        <div className="tr-route">
                          <span>{whName(tr.sourceWarehouse)}</span>
                          <ArrowRight size={14} aria-hidden />
                          <span style={{ color: 'var(--color-primary-700)' }}>{whName(tr.targetWarehouse)}</span>
                        </div>
                        {(tr as { items?: unknown[] }).items && <div className="rd-sub">{tt('lines', { count: ((tr as { items?: unknown[] }).items ?? []).length })}</div>}
                        <div className="tr-actions">
                          {tr.status === 'DRAFT' && (
                            <>
                              <Button size="sm" onClick={() => handleShip(tr.id)}>
                                <Send size={14} aria-hidden /> {tt('ship')}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger-ghost"
                                onClick={() => {
                                  setDeleteConfirmTransfer(tr);
                                  setDeleteError(null);
                                }}
                                aria-label={tx('ochirish')}
                                title={tx('ochirish')}
                              >
                                <Trash2 size={15} aria-hidden />
                              </Button>
                            </>
                          )}
                          {tr.status === 'IN_TRANSIT' && (
                            <>
                              <Button size="sm" onClick={() => handleReceive(tr.id)}>
                                <CheckCircle size={14} aria-hidden /> {tt('receive')}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger-ghost"
                                onClick={() => handleCancel(tr)}
                                aria-label={tx('bekorQilish')}
                                title={tx('bekorQilish')}
                              >
                                <X size={15} aria-hidden />
                              </Button>
                            </>
                          )}
                          {tr.status === 'RECEIVED' && (
                            <>
                              <span className="rd-sub" style={{ color: 'var(--color-success-700)', marginTop: 0 }}>✓ {tx('yakunlandi')}</span>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleCancel(tr)}
                                aria-label={tx('bekorQilish')}
                                title={tx('bekorQilish')}
                              >
                                <X size={14} aria-hidden /> {tx('bekorQilish')}
                              </Button>
                            </>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <Pager
                  total={columnTotal}
                  page={columnPage}
                  limit={DOCUMENT_PAGE_SIZE}
                  shown={list.length}
                  loading={columnQuery.isFetching}
                  onPage={(next) => setColumnPages((pages) => ({ ...pages, [col.status]: next }))}
                />
              </section>
            );
          })}
        </div>
      )}

      {/* New Transfer Modal */}
      <Modal icon={<ArrowLeftRight size={20} />} description={tx('tovarlarBirOmbordanBoshqasigaOtkaziladi')} isOpen={modalOpen} onClose={() => setModalOpen(false)} title={tx('yangiOmborlararoOtkazma')}
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="outline" onClick={() => setModalOpen(false)}>{tx('bekorQilish')}</Button>
          <Button type="submit" form="page-form" variant="primary" disabled={createLoading}>{createLoading ? (tx('yaratilmoqda')) : tx('otkazmaYaratish')}</Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('page-form') as HTMLFormElement | null)?.requestSubmit()}
    >
        <form id="page-form" onSubmit={handleCreateTransfer} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)', gap: 'var(--space-2)', alignItems: 'end' }}>
            <Select
              label={tx('chiquvchiOmbor')}
              options={warehouseOptions}
              value={sourceWarehouseId}
              onChange={(val) => setSourceWarehouseId(val)}
              placeholder={tx('omborniTanlang')}
            />
            <Button
              type="button"
              variant="ghost"
              aria-label={tt('swap')}
              title={tt('swap')}
              onClick={() => {
                setSourceWarehouseId(targetWarehouseId);
                setTargetWarehouseId(sourceWarehouseId);
              }}
            >
              <ArrowRightLeft size={16} aria-hidden />
            </Button>

            <Select
              label={tx('kiruvchiOmbor')}
              options={warehouseOptions}
              value={targetWarehouseId}
              onChange={(val) => setTargetWarehouseId(val)}
              placeholder={tx('omborniTanlang')}
            />
          </div>

          <div>
            <h3 className="dlg-section" style={{ marginBottom: 'var(--space-3)' }}>
              {tx('kochiriladiganTovarlar')}
              {items.length > 0 && <span style={{ marginLeft: 6, color: 'var(--color-text-secondary)', fontWeight: 'var(--font-normal)' }}>{items.length}</span>}
            </h3>
            <div
              style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-1)', flexWrap: 'wrap' }}
              onKeyDown={(e) => {
                // Enter in the quantity adds the line instead of submitting the form.
                if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                  e.preventDefault();
                  handleAddItem();
                }
              }}
            >
              <Select
                options={productOptions}
                value={selectedProductId}
                onChange={(val) => setSelectedProductId(val)}
                placeholder={tx('mahsulotniTanlang')}
                style={{ flex: 1 }}
              />
              <QuantityInput
                unit={products.find((p) => p.id === selectedProductId)?.unitOfMeasure}
                value={quantity || ''}
                onValueChange={(value) => setQuantity(Number(value) || 0)}
                aria-label={tx('miqdor')}
                style={{ width: '140px' }}
              />
              <Button type="button" variant="outline" onClick={handleAddItem}>{tx('qoshish')}</Button>
            </div>
            {selectedProductId && sourceWarehouseId && (
              <div className="rd-sub" style={{ marginBottom: 'var(--space-3)' }}>
                {tt('inSource', {
                  qty: Number(((products.find((p) => p.id === selectedProductId) as { stockLevels?: Array<{ warehouseId: string; quantity: number | string }> } | undefined)?.stockLevels ?? []).find((l) => l.warehouseId === sourceWarehouseId)?.quantity ?? 0),
                })}
              </div>
            )}

            {items.length === 0 && (
              <p style={{ margin: 0, padding: '12px', border: '1px dashed var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', textAlign: 'center' }}>
                {tx('haliTovarQoshilmaganMahsulotVa')}
              </p>
            )}
            {items.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {items.map((it, idx) => (
                  <div key={idx} style={{ padding: '6px 12px', backgroundColor: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                    <span>{it.productName}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <strong>{quantityWithUnit(it.quantity, it.unit, locale)}</strong>
                      <button type="button" className="rd-linkbtn" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} aria-label={tt('removeLine', { name: it.productName })}>
                        <X size={14} aria-hidden />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Input label={tx('izoh')} value={comment} onChange={(e) => setComment(e.target.value)} />
      </form>
    </Modal>

      {/* Delete Confirmation Modal */}
      {deleteConfirmTransfer && (
        <Modal icon={<Trash2 size={20} />} tone="error"
          isOpen={Boolean(deleteConfirmTransfer)}
          onClose={() => setDeleteConfirmTransfer(null)}
          title={tx('otkazmaniOchirish')}
          footer={
            <>
              <Button data-dialog-cancel variant="secondary" onClick={() => setDeleteConfirmTransfer(null)} disabled={deleteLoading}>
                {tx('bekorQilish')}
              </Button>
              <Button variant="danger"
                onClick={handleDeleteTransfer}
                disabled={deleteLoading}
              >
                {deleteLoading ? (tx('ochirilmoqda')) : (tx('haOchirish'))}
              </Button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {deleteError && (
              <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-error-50)', color: 'var(--color-error-700)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>
                {deleteError}
              </div>
            )}

            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              {tx('haqiqatanHamRaqamliQoralamaOtkazmani', { transferNumber: String(deleteConfirmTransfer.transferNumber) })}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
