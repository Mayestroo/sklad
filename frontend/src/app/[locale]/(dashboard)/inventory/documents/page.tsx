'use client';

import { quantityWithUnit } from '@/lib/units';
import { QuantityInput } from '@/components/ui/QuantityInput';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, FormEvent } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { formatCurrency, formatDate, errorMessage, getLocalizedName, LEDGER_CURRENCY } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { usePersistentState } from '@/lib/usePersistentState';
import { FilterBar, SegmentedFilter, useFilterState } from '@/components/ui/filters';
import { DataTable, type Column, type SortState } from '@/components/ui/list/DataTable';
import { Pager } from '@/components/ui/list/Pager';
import { DOCUMENT_PAGE_SIZE, listPageOf, pageFor, withPage, type PagedOrArray } from '@/lib/paged-list';
import {
  FileText,
  PackagePlus,
  PackageMinus,
  ClipboardCheck,
  Plus,
  Printer,
  ClipboardList,
  XCircle,
} from 'lucide-react';
import { InventoryDocument, Product, Warehouse } from '@shared/types';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';

/** Inventory documents have no currency: their prices are FIFO batch cost, kept in UZS. */
const INVENTORY_COST_CURRENCY = LEDGER_CURRENCY;

const FILTER_DEFAULTS = { type: '' };

export default function InventoryDocumentsPage() {
  const tx = useTranslations('screens.inventoryDocumentsPage');
  const tCommon = useTranslations('common');
  const locale = useLocale() as 'uz' | 'ru';
  const tdoc = useTranslations('rd.invdocs');
  const tIn = useTranslations('rd.inline');
  const { token, company } = useAuth();
  const confirm = useConfirm();

  // The type filter lives in the URL and is remembered per user.
  const lf = useFilterState('invdocs.list', FILTER_DEFAULTS);
  const typeFilter = lf.values.type;
  // Paged and filtered on the server; the type tabs count the whole list.
  const documentsEndpoint = typeFilter ? `/inventory/documents?type=${encodeURIComponent(typeFilter)}` : '/inventory/documents';
  const [pageState, setPageState] = useState({ filters: documentsEndpoint, page: 1 });
  const page = pageFor(pageState, documentsEndpoint);
  const documentsQuery = useApiQuery<PagedOrArray<InventoryDocument>>(withPage(documentsEndpoint, page, DOCUMENT_PAGE_SIZE), { keepPrevious: true });
  const countsQuery = useApiQuery<Record<string, number>>('/inventory/documents/counts');
  const productsQuery = useApiQuery<Product[]>('/inventory/products');
  const warehousesQuery = useApiQuery<Warehouse[]>('/tenants/warehouses');
  const pageQueries = [documentsQuery, countsQuery, productsQuery, warehousesQuery];
  const { rows: documents, total: documentTotal } = listPageOf(documentsQuery.data, page, DOCUMENT_PAGE_SIZE);
  const products = productsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const loading = pageQueries.some((q) => q.isPending);
  const failedQuery = pageQueries.find((q) => q.isError);

  // Document Modal State
  const [showModal, setShowModal] = useState(false);
  const [docType, setDocType] = useState<'INBOUND' | 'OUTBOUND' | 'STOCKTAKING'>('INBOUND');
  const [pickedWarehouseId, setWarehouseId] = useState('');
  // The document form starts on the first warehouse until one is picked.
  const warehouseId = pickedWarehouseId || warehouses[0]?.id || '';
  const [comment, setComment] = useState('');

  // Line Item Entry
  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<number>(0);
  const [items, setItems] = useState<{ productId: string; productName: string; quantity: number; unitPrice: number; unit?: string }[]>([]);

  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Print Preview
  const [printDoc, setPrintDoc] = useState<InventoryDocument | null>(null);

  const fetchData = () => {
    pageQueries.forEach((q) => void q.refetch());
  };

  const handleAddItem = () => {
    if (!selectedProductId || quantity <= 0) return;
    const p = products.find((prod) => prod.id === selectedProductId);
    if (!p) return;
    const name = p.name[locale] || p.name.ru || p.name.uz;

    setItems((prev) => [...prev, { productId: p.id, productName: name, quantity, unitPrice, unit: p.unitOfMeasure }]);
    setSelectedProductId('');
    setQuantity(1);
    setUnitPrice(0);
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCreateDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !company) return;
    if (!warehouseId) {
      setCreateError(tx('omborniTanlang'));
      return;
    }
    if (items.length === 0) {
      setCreateError(tx('kamidaBittaTovarPozitsiyasiniQoshing'));
      return;
    }

    setCreateLoading(true);
    setCreateError(null);

    try {
      await apiFetch('/inventory/documents', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          warehouseId,
          docType,
          comment,
          items: items.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
        }),
      });

      setShowModal(false);
      setItems([]);
      setComment('');
      fetchData();
    } catch (err) {
      setCreateError(errorMessage(err) || (tx('hujjatniYaratibBolmadi')));
    } finally {
      setCreateLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCancelDocument = async (doc: InventoryDocument) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tx('hujjatniBekorQilishSarlavha'),
      description: tx('hujjatniBekorQilishTavsif', { docNumber: doc.docNumber }),
      variant: 'warning',
      confirmText: tx('bekorQilish'),
      cancelText: tCommon('cancel'),
    });
    if (!ok) return;

    try {
      await apiFetch(`/inventory/documents/${doc.id}/cancel`, {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
      });
      toast.success(tx('hujjatBekorQilindi'));
      fetchData();
    } catch (err) {
      toast.error(errorMessage(err) || tx('hujjatniBekorQilishdaXatolik'));
    }
  };

  const getDocTypeBadge = (type: string) => {
    switch (type) {
      case 'INBOUND':
        return <Badge variant="success">{tdoc('inTitle')}</Badge>;
      case 'OUTBOUND':
        return <Badge variant="error">{tdoc('outTitle')}</Badge>;
      case 'STOCKTAKING':
        return <Badge variant="warning">{tdoc('countTitle')}</Badge>;
      default:
        return <Badge variant="neutral">{type}</Badge>;
    }
  };

  const getDocTypeName = (type: string) => {
    if (type === 'INBOUND') return tx('tovarQabulQilishDalolatnomasiKirim');
    if (type === 'OUTBOUND') return tx('tovarHisobdanChiqarishDalolatnomasiChiqi');
    return tx('inventarizatsiyaHisoboti');
  };

  const warehouseOptions = warehouses.map((w) => ({
    value: w.id,
    label: w.name[locale] || w.name.ru || w.name.uz,
  }));

  const productOptions = products.map((p) => ({
    value: p.id,
    label: `${p.name[locale] || p.name.ru || p.name.uz} (${p.sku})`,
  }));

  const tl = useTranslations('rd.list');
  const [sort, setSort] = usePersistentState<SortState | null>('invdocs.sort', null);
  const startDocument = (type: 'INBOUND' | 'OUTBOUND' | 'STOCKTAKING') => {
    setDocType(type);
    setCreateError(null);
    setShowModal(true);
  };
  const shownDocs = documents;
  const countOf = (type: string) => countsQuery.data?.[type] ?? 0;
  const tasks = [
    { type: 'INBOUND' as const, Icon: PackagePlus, title: tdoc('inTitle'), hint: tdoc('inHint') },
    { type: 'OUTBOUND' as const, Icon: PackageMinus, title: tdoc('outTitle'), hint: tdoc('outHint') },
    { type: 'STOCKTAKING' as const, Icon: ClipboardCheck, title: tdoc('countTitle'), hint: tdoc('countHint') },
  ];

  const columns: Column<InventoryDocument>[] = [
    {
      key: 'number',
      label: tIn('sana'),
      primary: true,
      locked: true,
      sortValue: (d) => d.docDate,
      render: (d) => (
        <div>
          <div className="rd-doc-no">{d.docNumber}</div>
          <div className="rd-sub">{formatDate(d.docDate, locale)}</div>
        </div>
      ),
      footer: <span>{tl('total')} · {tl('results', { count: shownDocs.length })}</span>,
    },
    { key: 'type', label: tx('turi'), sortValue: (d) => d.docType, render: (d) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        {getDocTypeBadge(d.docType)}
        {d.docStatus === 'CANCELLED' && <Badge variant="neutral">{tx('bekorQilingan')}</Badge>}
      </div>
    ) },
    { key: 'warehouse', label: tl('warehouse'), render: (d) => getLocalizedName(d.warehouse?.name, locale) || '—' },
    {
      key: 'amount',
      label: tIn('tannarx_boyicha_summa'),
      numeric: true,
      sortValue: (d) => Number(d.totalAmount),
      render: (d) => <strong>{formatCurrency(Number(d.totalAmount), locale, INVENTORY_COST_CURRENCY)}</strong>,
    },
    {
      key: 'actions',
      label: tIn('amallar'),
      locked: true,
      render: (d) => (
        <div className="rd-row-actions">
          <button type="button" className="rd-next-btn" onClick={() => setPrintDoc(d)}>
            <Printer size={14} aria-hidden /> {tx('chopEtish')}
          </button>
          {d.docStatus === 'POSTED' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                void handleCancelDocument(d);
              }}
              aria-label={tx('bekorQilish')}
              title={tx('bekorQilish')}
            >
              <XCircle size={14} aria-hidden /> {tx('bekorQilish')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="rd-page">
      <PageHeader
        title={tx('omborHujjatlari')}
        subtitle={tx('inventarizatsiyaOrtiqchaTovarniKirimQili')}
      />

      {/* Start from the task, not from a "document type" field */}
      <section aria-labelledby="invdocs-start">
        <h2 id="invdocs-start" className="dash-section-title">{tdoc('startTitle')}</h2>
        <div className="task-tiles">
          {tasks.map(({ type, Icon, title, hint }) => (
            <button key={type} type="button" className="task-tile" onClick={() => startDocument(type)}>
              <span className="task-tile-title">
                <Icon size={16} aria-hidden /> {title}
              </span>
              <span className="task-tile-hint">{hint}</span>
              <span className="task-tile-meta">{tdoc('docsSoFar', { count: countOf(type) })}</span>
            </button>
          ))}
        </div>
      </section>

      <FilterBar
        state={lf}
        defs={[
          {
            key: 'type',
            kind: 'segmented',
            label: tx('turi'),
            options: [
              { value: 'INBOUND', label: tdoc('inTitle'), count: countOf('INBOUND') },
              { value: 'OUTBOUND', label: tdoc('outTitle'), count: countOf('OUTBOUND') },
              { value: 'STOCKTAKING', label: tdoc('countTitle'), count: countOf('STOCKTAKING') },
            ],
          },
        ]}
        resultCount={documentTotal}
      />

      <div className="rd-table-card">
        {failedQuery ? (
          <LoadError
            error={failedQuery.error}
            onRetry={() => pageQueries.filter((q) => q.isError).forEach((q) => void q.refetch())}
            retrying={pageQueries.some((q) => q.isFetching)}
          />
        ) : (
          <>
            <DataTable
              rows={shownDocs}
              columns={columns}
              rowKey={(d) => d.id}
              sort={sort}
              onSortChange={setSort}
              onRowClick={(d) => setPrintDoc(d)}
              loading={loading}
              empty={
                <EmptyState
                  icon={FileText}
                  title={tx('hozirchaOmborHujjatlariYoq')}
                  description={tIn('yuqoridan_vazifani_tanlang_ortiq')}
                />
              }
            />
            <Pager
              total={documentTotal}
              page={page}
              limit={DOCUMENT_PAGE_SIZE}
              shown={shownDocs.length}
              loading={documentsQuery.isFetching}
              onPage={(next) => setPageState({ filters: documentsEndpoint, page: next })}
            />
          </>
        )}
      </div>

      {/* New Document dialog */}
      {showModal && (
        <Modal icon={<ClipboardList size={20} />} description={tx('rasmiylashtirilgachHujjatOtkaziladiVaOmb')} isOpen onClose={() => setShowModal(false)} title={tasks.find((t) => t.type === docType)?.title ?? (tIn('yangi_ombor_hujjati'))} size="lg"
          footer={
            <>
              <Button data-dialog-cancel type="button" variant="secondary" onClick={() => setShowModal(false)}>
                {tCommon('cancel')}
              </Button>
              <Button type="submit" form="invdoc-form" variant="primary" disabled={createLoading || items.length === 0}>
                {createLoading ? tCommon('loading') : (tx('rasmiylashtirishVaOtkazish'))}
              </Button>
            </>
          }
          onSubmitShortcut={() => (document.getElementById('invdoc-form') as HTMLFormElement | null)?.requestSubmit()}
        >
          <div>
            {createError && (
              <div style={{ padding: '10px', backgroundColor: 'var(--color-error-50)', color: 'var(--color-error-700)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-xs)', marginBottom: 'var(--space-3)' }}>
                {createError}
              </div>
            )}

            <form id="invdoc-form" onSubmit={handleCreateDocument} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 'var(--space-3)' }}>
                <div>
                  <span className="rd-field-label">{tIn('hujjat_turi')}</span>
                  <SegmentedFilter
                    label={tIn('hujjat_turi')}
                    options={tasks.map((t) => ({ value: t.type, label: t.title }))}
                    value={docType}
                    onChange={(v: string) => v && setDocType(v as typeof docType)}
                  />
                </div>

                <Select
                  label={tx('omborxona')}
                  options={warehouseOptions}
                  value={warehouseId}
                  onChange={(val) => setWarehouseId(val)}
                  placeholder={tx('omborniTanlang')}
                />
              </div>

              {/* Line Item Entry Block */}
              <div
                style={{ padding: '12px', backgroundColor: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-md)' }}
                onKeyDown={(e) => {
                  // Enter in quantity or price adds the line (the form is not submitted).
                  if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                    e.preventDefault();
                    handleAddItem();
                  }
                }}
              >
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', marginBottom: 'var(--space-2)' }}>{tx('pozitsiyaQoshish')} <span style={{ fontWeight: 400, color: 'var(--color-text-tertiary)' }}>· {tdoc('enterAdds')}</span></div>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 'var(--space-2)', alignItems: 'end' }}>
                  <Select
                    options={productOptions}
                    value={selectedProductId}
                    onChange={(val) => {
                      setSelectedProductId(val);
                      const p = products.find((prod) => prod.id === val);
                      if (p) setUnitPrice(Number(p.costPrice) || 0);
                    }}
                    placeholder={tx('mahsulotniTanlang')}
                  />

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-secondary)' }}>{tx('miqdori')}</label>
                    <QuantityInput
                      unit={products.find((p) => p.id === selectedProductId)?.unitOfMeasure}
                      value={quantity || ''}
                      onValueChange={(value) => setQuantity(Number(value) || 0)}
                      aria-label={tx('miqdor')}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-secondary)' }}>{tx('birlikNarxi')}</label>
                    <MoneyInput
                      aria-label={tx('birlikNarxi')}
                      value={unitPrice || ''}
                      onValueChange={(value) => setUnitPrice(Number(value) || 0)}
                    />
                  </div>
                  <Button type="button" variant="primary" size="sm" onClick={handleAddItem} aria-label={tIn('pozitsiya_qoshish')}>
                    <Plus size={14} aria-hidden />
                  </Button>
                </div>
              </div>

              {/* Added Line Items Table */}
              {items.length > 0 && (
                <div style={{ border: '1px solid var(--color-border-light)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-xs)', textAlign: 'left' }}>
                    <thead style={{ backgroundColor: 'var(--color-bg-tertiary)' }}>
                      <tr>
                        <th style={{ padding: '8px' }}>{tx('mahsulot')}</th>
                        <th style={{ padding: '8px', textAlign: 'right' }}>{tx('miqdori')}</th>
                        <th style={{ padding: '8px', textAlign: 'right' }}>{tx('narxi')}</th>
                        <th style={{ padding: '8px', textAlign: 'right' }}>{tx('jami')}</th>
                        <th style={{ padding: '8px', textAlign: 'center' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item, idx) => (
                        <tr key={idx} style={{ borderTop: '1px solid var(--color-border-light)' }}>
                          <td style={{ padding: '8px' }}>{item.productName}</td>
                          <td style={{ padding: '8px', textAlign: 'right' }}>{quantityWithUnit(item.quantity, item.unit, locale)}</td>
                          <td style={{ padding: '8px', textAlign: 'right' }}>{formatCurrency(item.unitPrice, locale, INVENTORY_COST_CURRENCY)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'var(--font-bold)' }}>
                            {formatCurrency(item.quantity * item.unitPrice, locale, INVENTORY_COST_CURRENCY)}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'center' }}>
                            <button aria-label={tx('ochirish')} title={tx('ochirish')} type="button" onClick={() => handleRemoveItem(idx)} style={{ color: 'var(--color-error-700)', border: 'none', background: 'none', cursor: 'pointer' }}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>{tx('izoh')}</label>
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={tx('hujjatBoyichaQoshimchaIzoh')}
                  style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
                />
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Printable Document Modal */}
      {printDoc && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: 'var(--space-4)' }}>
          <div style={{ width: '100%', maxWidth: '720px', backgroundColor: '#fff', borderRadius: 'var(--radius-lg)', padding: 'var(--space-8)', boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #000', paddingBottom: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
              <div>
                <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)' }}>{getDocTypeName(printDoc.docType)}</h2>
                <div style={{ fontSize: 'var(--text-sm)', color: '#666' }}>{tx('hujjatNo')} {printDoc.docNumber} | {tx('sana')} {formatDate(printDoc.docDate, locale)}</div>
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <Button variant="primary" size="sm" onClick={handlePrint}>
                  <Printer size={14} /> {tx('chopEtishPrint')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setPrintDoc(null)}>
                  {tx('yopish')}
                </Button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', marginBottom: 'var(--space-6)', fontSize: 'var(--text-xs)' }}>
              <div>
                <strong>{tx('tashkilot')}</strong> {getLocalizedName(company?.name, locale) === '—' ? 'Demo Company' : getLocalizedName(company?.name, locale)}<br />
                <strong>{tx('omborxona2')}</strong> {printDoc?.warehouse?.name?.[locale] || printDoc?.warehouse?.name?.ru || printDoc?.warehouse?.name?.uz || 'Asosiy Ombor'}
              </div>
              <div>
                <strong>{tx('tuzuvchi')}</strong> {printDoc?.createdBy?.firstName} {printDoc?.createdBy?.lastName}<br />
                <strong>{tx('holati')}</strong> {tx('tasdiqlanganOtkazilganPosted')}
              </div>
            </div>

            {/* Line Items Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-xs)', marginBottom: 'var(--space-6)' }}>
              <thead>
                <tr style={{ backgroundColor: '#f5f5f5', borderBottom: '1px solid #ccc' }}>
                  <th style={{ padding: '8px', textAlign: 'left' }}>№</th>
                  <th style={{ padding: '8px', textAlign: 'left' }}>{tx('mahsulot')}</th>
                  <th style={{ padding: '8px', textAlign: 'left' }}>SKU</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>{tx('miqdori')}</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>{tx('birlikNarxi')}</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>{tx('jami')}</th>
                </tr>
              </thead>
              <tbody>
                {(printDoc.items || []).map((item, i) => (
                  <tr key={item.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '8px' }}>{i + 1}</td>
                    <td style={{ padding: '8px', fontWeight: 'bold' }}>{item.product?.name?.[locale] || item.product?.name?.ru || item.product?.name?.uz}</td>
                    <td style={{ padding: '8px' }}>{item.product?.sku}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{Number(item.quantity)}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{formatCurrency(Number(item.unitPrice), locale, INVENTORY_COST_CURRENCY)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(Number(item.totalPrice), locale, INVENTORY_COST_CURRENCY)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '2px solid #000', paddingTop: 'var(--space-4)', marginTop: 'var(--space-4)' }}>
              <div style={{ fontSize: 'var(--text-xs)', color: '#666' }}>{tx('imzo')} _________________________</div>
              <div style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-bold)' }}>
                {tx('jami2')} {formatCurrency(Number(printDoc.totalAmount), locale, INVENTORY_COST_CURRENCY)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
