'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, Check } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { apiFetch, listOf, type ListResponse } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import type {
  ImportExtraLabels,
  ImportFieldKey,
  ImportNameTemplatePart,
  ImportPreviewResponse,
  ImportPreviewRow,
  ImportResultResponse,
  ImportSessionSummary,
  ImportSettings,
  ImportTemplateDto,
} from '@shared/types';
import { StepUpload } from './StepUpload';
import { StepMapping } from './StepMapping';
import { StepPreview } from './StepPreview';
import { StepConfirmResult } from './StepConfirmResult';
import './purchase-import.css';

interface CounterpartyOption {
  id: string;
  name: string;
  type: string;
}

interface WarehouseOption {
  id: string;
  name: string | { uz?: string; ru?: string };
}

interface ProductOption {
  id: string;
  name: string | { uz?: string; ru?: string };
  sku: string;
}

interface CategoryOption {
  id: string;
  name: string | { uz?: string; ru?: string };
}

export function PurchaseImportWizard() {
  const t = useTranslations('purchaseImport');
  const locale = useLocale() as 'uz' | 'ru';
  const router = useRouter();
  const { token, company } = useAuth();
  const confirm = useConfirm();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [session, setSession] = useState<ImportSessionSummary | null>(null);
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<ImportResultResponse | null>(null);

  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; label: string }>>([]);
  const [products, setProducts] = useState<Array<{ id: string; label: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; label: string }>>([]);
  const [templates, setTemplates] = useState<ImportTemplateDto[]>([]);

  const [uploading, setUploading] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const localized = useCallback(
    (v: string | { uz?: string; ru?: string } | null | undefined) => {
      if (!v) return '—';
      if (typeof v === 'string') return v;
      return v[locale] || v.uz || v.ru || '—';
    },
    [locale],
  );

  // Load reference lists
  useEffect(() => {
    if (!token || !company) return;
    Promise.all([
      apiFetch<ListResponse<CounterpartyOption>>('/sales/counterparties', {
        token,
        tenantId: company.id,
        locale,
      }),
      apiFetch<ListResponse<WarehouseOption>>('/tenants/warehouses', {
        token,
        tenantId: company.id,
        locale,
      }),
      apiFetch<ListResponse<ProductOption>>('/inventory/products', {
        token,
        tenantId: company.id,
        locale,
      }),
      apiFetch<ListResponse<CategoryOption>>('/inventory/categories', {
        token,
        tenantId: company.id,
        locale,
      }),
    ])
      .then(([cpRes, whRes, prRes, catRes]) => {
        setSuppliers(
          listOf(cpRes)
            .filter((c) => c.type === 'SUPPLIER' || c.type === 'BOTH')
            .map((c) => ({ id: c.id, name: c.name })),
        );
        const whList = listOf(whRes).map((w) => ({
          id: w.id,
          label: localized(w.name),
        }));
        setWarehouses(whList);
        if (whList.length > 0 && !warehouseId) setWarehouseId(whList[0].id);
        setProducts(
          listOf(prRes).map((p) => ({
            id: p.id,
            label: `${localized(p.name)} (${p.sku})`,
          })),
        );
        setCategories(
          listOf(catRes).map((c) => ({
            id: c.id,
            label: localized(c.name),
          })),
        );
      })
      .catch(() => {
        // Non-blocking reference fetch error
      });
  }, [token, company, locale, localized, warehouseId]);

  // Load supplier templates when supplier changes
  useEffect(() => {
    if (!token || !company || !supplierId) {
      return;
    }
    let active = true;
    apiFetch<ImportTemplateDto[]>(`/imports/templates?supplierId=${encodeURIComponent(supplierId)}`, {
      token,
      tenantId: company.id,
      locale,
    })
      .then((res) => {
        if (active) setTemplates(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (active) setTemplates([]);
      });
    return () => {
      active = false;
    };
  }, [token, company, locale, supplierId]);
  const visibleTemplates = supplierId ? templates : [];

  const loadPreview = useCallback(
    async (
      sessionId: string,
      opts?: { status?: string; search?: string; page?: number },
    ) => {
      if (!token || !company) return;
      setLoadingPreview(true);
      try {
        const qs = new URLSearchParams();
        const st = opts?.status ?? statusFilter;
        const q = opts?.search ?? search;
        const p = opts?.page ?? page;
        if (st && st !== 'ALL') qs.set('status', st);
        if (q.trim()) qs.set('search', q.trim());
        qs.set('page', String(p));
        qs.set('pageSize', String(pageSize));
        const res = await apiFetch<ImportPreviewResponse>(
          `/imports/${sessionId}/preview?${qs.toString()}`,
          { token, tenantId: company.id, locale },
        );
        setSession(res.session);
        setPreviewRows(res.rows);
        setTotalRows(res.total);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('loadPreviewError'));
      } finally {
        setLoadingPreview(false);
      }
    },
    [token, company, locale, statusFilter, search, page, t],
  );

  // Poll while background matching is processing large files (>2000 rows)
  useEffect(() => {
    if (!session || session.status !== 'PROCESSING') return;
    const timer = setInterval(() => {
      void loadPreview(session.id);
    }, 1500);
    return () => clearInterval(timer);
  }, [session, loadPreview]);

  // Escape key closes wizard with unsaved confirmation
  const handleExit = useCallback(async () => {
    if (session && !result) {
      const ok = await confirm({
        title: t('leaveTitle'),
        description: t('leaveDesc'),
        variant: 'warning',
        confirmText: t('leave'),
        cancelText: t('stay'),
      });
      if (!ok) return;
    }
    router.push('/purchases');
  }, [session, result, confirm, t, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void handleExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExit]);

  const handleFileSelect = async (file: File) => {
    if (!token || !company) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (supplierId) fd.append('supplierId', supplierId);
      if (warehouseId) fd.append('warehouseId', warehouseId);

      const created = await apiFetch<ImportSessionSummary>('/imports/purchase', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: fd,
      });
      setSession(created);
      setResult(null);
      setStatusFilter('ALL');
      setSearch('');
      setPage(1);

      // If supplier template was auto-applied, jump straight to Step 3 (Preview)!
      if (created.templateId) {
        setStep(3);
        await loadPreview(created.id, { status: 'ALL', search: '', page: 1 });
      } else {
        setStep(2);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('uploadError'));
    } finally {
      setUploading(false);
    }
  };

  const handleApplyMapping = async (payload: {
    sheetName: string;
    headerRow: number;
    columnMap: Record<string, ImportFieldKey>;
    nameTemplate: ImportNameTemplatePart[];
    extraLabels: ImportExtraLabels;
    settings: ImportSettings;
  }) => {
    if (!token || !company || !session) return;
    setSavingMapping(true);
    try {
      const updated = await apiFetch<ImportSessionSummary>(
        `/imports/${session.id}/mapping`,
        {
          method: 'PATCH',
          token,
          tenantId: company.id,
          locale,
          body: JSON.stringify(payload),
        },
      );
      setSession(updated);
      setPage(1);
      setStatusFilter('ALL');
      setStep(3);
      await loadPreview(updated.id, { status: 'ALL', search: '', page: 1 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('mappingError'));
    } finally {
      setSavingMapping(false);
    }
  };

  const handleRowUpdate = async (rowNo: number, patch: Record<string, unknown>) => {
    if (!token || !company || !session) return;
    try {
      const res = await apiFetch<{
        row: ImportPreviewRow;
        session: ImportSessionSummary;
      }>(`/imports/${session.id}/rows/${rowNo}`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify(patch),
      });
      setSession(res.session);
      setPreviewRows((prev) =>
        prev.map((r) => (r.rowNo === rowNo ? res.row : r)),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('rowUpdateError'));
    }
  };

  const handleBulkUpdate = async (patch: {
    rowNos: number[];
    categoryId?: string | null;
    unit?: string;
    productType?: 'PRODUCT' | 'RAW_MATERIAL';
    excluded?: boolean;
    mergeDuplicates?: boolean;
  }) => {
    if (!token || !company || !session) return;
    try {
      const updated = await apiFetch<ImportSessionSummary>(
        `/imports/${session.id}/bulk`,
        {
          method: 'POST',
          token,
          tenantId: company.id,
          locale,
          body: JSON.stringify(patch),
        },
      );
      setSession(updated);
      await loadPreview(session.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('bulkError'));
    }
  };

  const handleSplitCurrency = async () => {
    if (!token || !company || !session) return;
    try {
      const res = await apiFetch<{
        sessions: Array<{ id: string; currency: string; count: number }>;
      }>(`/imports/${session.id}/split-currency`, {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
      });
      if (res.sessions.length > 0) {
        toast.success(
          t('splitSuccess', { count: res.sessions.length }),
        );
        const first = res.sessions[0];
        await loadPreview(first.id, { status: 'ALL', search: '', page: 1 });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('splitError'));
    }
  };

  const handleConfirm = async (payload: Record<string, unknown>) => {
    if (!token || !company || !session) return;
    setConfirming(true);
    try {
      const res = await apiFetch<ImportResultResponse>(
        `/imports/${session.id}/confirm`,
        {
          method: 'POST',
          token,
          tenantId: company.id,
          locale,
          body: JSON.stringify(payload),
        },
      );
      setResult(res);
      toast.success(t('importSuccess'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('confirmError'));
    } finally {
      setConfirming(false);
    }
  };

  const steps: Array<{ n: 1 | 2 | 3 | 4; label: string }> = [
    { n: 1, label: t('step1') },
    { n: 2, label: t('step2') },
    { n: 3, label: t('step3') },
    { n: 4, label: t('step4') },
  ];

  return (
    <div className="pi-page">
      <div className="pi-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button variant="ghost" size="sm" onClick={() => void handleExit()}>
            <ArrowLeft size={18} aria-hidden /> {t('backToPurchases')}
          </Button>
          <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)' }}>
            {t('pageTitle')}
          </h1>
        </div>
        {session && (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
            {session.fileName} · {session.counts.total} {t('rowsUnit')}
          </span>
        )}
      </div>

      {/* Stepper */}
      <nav className="pi-stepper" aria-label={t('pageTitle')}>
        {steps.map((s) => {
          const isActive = step === s.n;
          const isDone = step > s.n || (s.n === 4 && result !== null);
          const disabled = s.n > 1 && !session;
          return (
            <button
              key={s.n}
              type="button"
              disabled={disabled || result !== null}
              className={`pi-step ${isActive ? 'pi-step-active' : ''} ${isDone ? 'pi-step-done' : ''}`}
              onClick={() => {
                if (!session) return;
                setStep(s.n);
                if (s.n === 3) void loadPreview(session.id);
              }}
            >
              <span className="pi-step-num">
                {isDone && !isActive ? <Check size={14} aria-hidden /> : s.n}
              </span>
              <span>{s.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Background processing banner */}
      {session?.status === 'PROCESSING' && (
        <div className="pi-banner pi-banner-info">
          <span>{t('processingBackground', { progress: session.progress })}</span>
        </div>
      )}

      {step === 1 && (
        <StepUpload
          suppliers={suppliers}
          warehouses={warehouses}
          supplierId={supplierId}
          warehouseId={warehouseId}
          templates={visibleTemplates}
          uploading={uploading}
          onSupplierChange={setSupplierId}
          onWarehouseChange={setWarehouseId}
          onFileSelect={(f) => void handleFileSelect(f)}
        />
      )}

      {step === 2 && session && (
        <StepMapping
          session={session}
          categories={categories}
          saving={savingMapping}
          onApplyMapping={(p) => void handleApplyMapping(p)}
          onBack={() => setStep(1)}
        />
      )}

      {step === 3 && session && (
        <StepPreview
          session={session}
          rows={previewRows}
          totalRows={totalRows}
          page={page}
          pageSize={pageSize}
          statusFilter={statusFilter}
          search={search}
          loading={loadingPreview}
          products={products}
          categories={categories}
          onFilterChange={(st) => {
            setStatusFilter(st);
            setPage(1);
            void loadPreview(session.id, { status: st, page: 1 });
          }}
          onSearchChange={(q) => {
            setSearch(q);
            setPage(1);
            void loadPreview(session.id, { search: q, page: 1 });
          }}
          onPageChange={(p) => {
            setPage(p);
            void loadPreview(session.id, { page: p });
          }}
          onRowUpdate={handleRowUpdate}
          onBulkUpdate={handleBulkUpdate}
          onSplitCurrency={handleSplitCurrency}
          onBack={() => setStep(2)}
          onNext={() => setStep(4)}
        />
      )}

      {step === 4 && session && (
        <StepConfirmResult
          session={session}
          suppliers={suppliers}
          warehouses={warehouses}
          defaultSupplierId={supplierId}
          defaultWarehouseId={warehouseId}
          confirming={confirming}
          result={result}
          onConfirm={handleConfirm}
          onBack={() => setStep(3)}
          onStartAnother={() => {
            setSession(null);
            setPreviewRows([]);
            setResult(null);
            setStep(1);
          }}
        />
      )}
    </div>
  );
}
