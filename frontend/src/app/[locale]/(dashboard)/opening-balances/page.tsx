'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { QuantityInput } from '@/components/ui/QuantityInput';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmContext';
import { apiDownload, apiFetch, listOf, type ListResponse } from '@/lib/api';
import {
  IMPORT_CATEGORY_LABELS,
  openingBalanceImportPaths,
  summarizeImportPreview,
} from '@/lib/opening-balance-import';
import { CURRENCY_OPTIONS, formatCurrency, formatCurrencyIfAvailable, errorMessage, LEDGER_CURRENCY } from '@/lib/utils';
import {
  COUNTERPARTY_LINE_KINDS,
  counterpartiesForKind,
  documentUsdRate,
  isCounterpartyLineKind,
  needsUsdRate,
  newOpeningBalanceLine,
  openingBalanceSaveBlocker,
  suggestedStraightLineDepreciation,
  withDocumentRate,
  withProductCost,
  withRegisterAsset,
  type CounterpartyLineKind,
  type OpeningBalanceSaveBlocker,
} from '@/lib/opening-balance-lines';
import { computeOpeningBalanceTotals } from '@shared/types/opening-balance-posting';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { CreateProductDrawer } from '@/components/products/CreateProductDrawer';
import { CreateCounterpartyDrawer } from '@/components/counterparties/CreateCounterpartyDrawer';
import { toast } from '@/context/ToastContext';
import {
  Plus,
  Save,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  FileSpreadsheet,
  Upload,
  Download,
  Trash2,
  ArrowRight,
  Check,
  Loader2,
  Calculator,
  LockOpen,
  Building2,
  ArrowLeft,
  CalendarDays,
  Wallet,
  Package,
  Users,
  Building,
  Landmark,
  ClipboardCheck,
  Pencil,
  type LucideIcon,
} from 'lucide-react';
import type {
  OpeningBalanceDocument,
  OpeningBalanceLine,
  OpeningBalanceCategory,
  ImportErrorItem,
  ImportValidationResult,
} from '@shared/types/opening-balances';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';
import type { CashAccount } from '@shared/types/finance';
import type { Product } from '@shared/types/inventory';
import type { Counterparty } from '@shared/types/sales';
import type { Warehouse } from '@shared/types/tenant';
import type { FixedAsset } from '@shared/types/fixed-assets';

/**
 * Opening balances as one page an operator fills top to bottom:
 *  1. the date the company starts keeping its books here;
 *  2. five sections, each a plain question (money, goods, debts, fixed
 *     assets, capital) — empty sections count as zero;
 *  3. "check and confirm": has − owes = own capital, and one post button.
 *
 * There is no "document" step: the draft is created by the first change and
 * every change is saved on its own (autosave). The page only waits when the
 * server would refuse the save — a line without a currency, or USD lines
 * without the document's USD rate — and says which.
 *
 * Capital balances itself: what is not entered as ustav kapitali is posted
 * as retained earnings (8710). Posting opens every line in its own module
 * (kassa, warehouse FIFO batch, counterparty settlement, fixed-asset
 * register, journal).
 */

type SectionKey = 'cash' | 'inventory' | 'debts' | 'fixed-assets' | 'other';
type OpeningBalanceDraftLine = Omit<Partial<OpeningBalanceLine>, 'exchangeRate'> & { exchangeRate?: number | string };
type LineValue = OpeningBalanceDraftLine[keyof OpeningBalanceDraftLine];
type IndexedLine = { line: OpeningBalanceDraftLine; index: number };
type Locale = 'uz' | 'ru';
type SaveState = 'idle' | 'saving' | 'saved' | 'blocked' | 'error';
/** The flow: the date, the five sections, then check and confirm. */
type StepKey = 'date' | SectionKey | 'review';
const STEPS: StepKey[] = ['date', 'cash', 'inventory', 'debts', 'fixed-assets', 'other', 'review'];
const SECTION_KEYS: SectionKey[] = ['cash', 'inventory', 'debts', 'fixed-assets', 'other'];

const AUTOSAVE_DELAY_MS = 1200;

interface SubledgerTableProps {
  lines: OpeningBalanceDraftLine[];
  isReadOnly: boolean;
  locale: Locale;
  onUpdate: (index: number, field: keyof OpeningBalanceLine, value: LineValue) => void;
  onRemove: (index: number) => void;
}

/** The lines of one category, with their position in the full list. */
function linesWhere(lines: OpeningBalanceDraftLine[], keep: (line: OpeningBalanceDraftLine) => boolean): IndexedLine[] {
  return lines.flatMap((line, index) => (keep(line) ? [{ line, index }] : []));
}

const CASH_CATEGORIES = new Set<string>(['CASH', 'BANK']);
const OTHER_CATEGORIES = new Set<string>(['EQUITY', 'OTHER_ASSET', 'OTHER_LIABILITY']);

function sectionOf(category: string | null | undefined): SectionKey {
  if (CASH_CATEGORIES.has(String(category))) return 'cash';
  if (category === 'INVENTORY') return 'inventory';
  if (isCounterpartyLineKind(category)) return 'debts';
  if (category === 'FIXED_ASSET') return 'fixed-assets';
  return 'other';
}

const firstDayOfMonth = () => `${new Date().toISOString().slice(0, 8)}01`;

const localized = (name: unknown, locale: Locale, fallback: string): string => {
  if (!name) return fallback;
  if (typeof name === 'string') return name;
  const n = name as Partial<Record<Locale, string>>;
  return n[locale] || n.uz || n.ru || fallback;
};

/** "1 200 000 UZS · 300 USD": one sum per currency, never added together (ADR 0023). */
function sumsByCurrency(items: IndexedLine[], valueOf: (line: OpeningBalanceDraftLine) => number, locale: Locale): string | null {
  const sums = new Map<string, number>();
  for (const { line } of items) {
    if (!line.currency) continue;
    sums.set(line.currency, (sums.get(line.currency) ?? 0) + valueOf(line));
  }
  const parts = [...sums.entries()].filter(([, sum]) => sum !== 0).map(([currency, sum]) => formatCurrency(sum, locale, currency));
  return parts.length > 0 ? parts.join(' · ') : null;
}

// ─── Shared table styles ────────────────────────────────────────────────────

const th = (extra?: React.CSSProperties): React.CSSProperties => ({
  padding: '10px 12px',
  fontSize: 'var(--text-xs)',
  fontWeight: 500,
  color: 'var(--color-text-secondary)',
  ...extra,
});
const td: React.CSSProperties = { padding: '8px 12px' };
const field = (width: number | string, extra?: React.CSSProperties): React.CSSProperties => ({
  padding: '8px 12px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-bg-secondary)',
  color: 'var(--color-text-primary)',
  width,
  fontSize: 'var(--text-sm)',
  ...extra,
});
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 'var(--text-sm)' };
const theadStyle: React.CSSProperties = { borderBottom: '1px solid var(--color-border-light)' };
const rowStyle: React.CSSProperties = { borderBottom: '1px solid var(--color-border-light)' };

function RemoveCell({ isReadOnly, onClick }: { isReadOnly: boolean; onClick: () => void }) {
  const tx = useTranslations('screens.openingBalancesPage');
  if (isReadOnly) return null;
  return (
    <td style={{ ...td, textAlign: 'center', width: 48 }}>
      <Button
        type="button"
        variant="danger-ghost"
        size="sm"
        onClick={onClick}
        aria-label={tx('qatorniOchirish')}
        title={tx('qatorniOchirish')}
      >
        <Trash2 size={16} aria-hidden />
      </Button>
    </td>
  );
}

function NotesInput({ line, index, isReadOnly, onUpdate, placeholder }: {
  line: OpeningBalanceDraftLine;
  index: number;
  isReadOnly: boolean;
  onUpdate: SubledgerTableProps['onUpdate'];
  placeholder?: string;
}) {
  const tx = useTranslations('screens.openingBalancesPage');
  return (
    <input
      type="text"
      value={line.notes || ''}
      disabled={isReadOnly}
      onChange={(e) => onUpdate(index, 'notes', e.target.value)}
      placeholder={placeholder ?? (tx('izoh'))}
      aria-label={tx('tavsif')}
      style={field('100%')}
    />
  );
}

export default function OpeningBalancesPage() {
  const tx = useTranslations('screens.openingBalancesPage');
  const locale = useLocale() as Locale;
  const { token, company } = useAuth();
  const confirm = useConfirm();
  const companyId = company?.id;
  const docCurrency = LEDGER_CURRENCY;

  // Documents (usually one; the page never asks the user to "create" one)
  const [documents, setDocuments] = useState<OpeningBalanceDocument[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentDoc, setCurrentDoc] = useState<OpeningBalanceDocument | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Lookups
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [counterparties, setCounterparties] = useState<Counterparty[]>([]);
  const [fixedAssets, setFixedAssets] = useState<FixedAsset[]>([]);
  // Create a missing product, counterparty or register asset from a line,
  // then put it on that line.
  const [quickCreate, setQuickCreate] = useState<
    | { kind: 'product'; index: number }
    | { kind: 'counterparty'; index: number; type: 'CUSTOMER' | 'SUPPLIER' }
    | { kind: 'fixedAsset'; index: number }
    | null
  >(null);

  // Working draft
  const [lines, setLines] = useState<OpeningBalanceDraftLine[]>([]);
  const [openingDate, setOpeningDate] = useState<string>(firstDayOfMonth());
  const [notes, setNotes] = useState<string>('');
  // One USD rate for the whole document (rate at the opening date).
  const [usdRate, setUsdRate] = useState<string>('');
  const [ratesWereMixed, setRatesWereMixed] = useState(false);

  // Autosave: every edit bumps the version; a save records the version it sent.
  const [editVersion, setEditVersion] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState('');

  // Where the user is in the flow, and which steps they have opened.
  const [step, setStep] = useState<StepKey>('date');
  const [visited, setVisited] = useState<ReadonlySet<StepKey>>(() => new Set<StepKey>(['date']));
  const flowRef = useRef<HTMLDivElement>(null);
  const versionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const savingRef = useRef<Promise<boolean> | null>(null);
  const draftRef = useRef({ lines, openingDate, notes, usdRate, docId: '' });

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importErrors, setImportErrors] = useState<ImportErrorItem[]>([]);
  const [importPreview, setImportPreview] = useState<ImportValidationResult | null>(null);
  const [importing, setImporting] = useState(false);

  const [showUnpostModal, setShowUnpostModal] = useState(false);
  const [unpostReason, setUnpostReason] = useState('');

  const requestOptions = useMemo(
    () => ({ token: token || undefined, tenantId: companyId, locale }),
    [token, companyId, locale],
  );

  useEffect(() => {
    draftRef.current = { lines, openingDate, notes, usdRate, docId: draftRef.current.docId };
  }, [lines, openingDate, notes, usdRate]);

  const isReadOnly = currentDoc?.status === 'POSTED' || currentDoc?.status === 'CANCELLED';
  const isPosted = currentDoc?.status === 'POSTED';

  // ─── Lookups ───────────────────────────────────────────────────

  useEffect(() => {
    if (!token || !companyId) return;
    const fetchLookups = async () => {
      // A list that fails to load must say so: an empty dropdown with no
      // reason read as "the existing counterparties are not pulled in"
      // (muammolar.pdf B4).
      const failed: string[] = [];
      const load = <T,>(promise: Promise<T[]>, name: string) =>
        promise.catch(() => {
          failed.push(name);
          return [] as T[];
        });
      const [accs, whs, prods, cps, fas] = await Promise.all([
        load(apiFetch<CashAccount[]>('/finance/accounts', requestOptions), tx('lookup.accounts')),
        load(apiFetch<ListResponse<Warehouse>>('/tenants/warehouses', requestOptions).then((res) => listOf(res)), tx('lookup.warehouses')),
        load(apiFetch<ListResponse<Product>>('/inventory/products', requestOptions).then((res) => listOf(res)), tx('lookup.products')),
        load(apiFetch<ListResponse<Counterparty>>('/sales/counterparties', requestOptions).then((res) => listOf(res)), tx('lookup.counterparties')),
        load(apiFetch<FixedAsset[]>('/fixed-assets', requestOptions), tx('lookup.fixedAssets')),
      ]);
      setAccounts(Array.isArray(accs) ? accs : []);
      setWarehouses(Array.isArray(whs) ? whs : []);
      setProducts(Array.isArray(prods) ? prods : []);
      setCounterparties(Array.isArray(cps) ? cps : []);
      setFixedAssets(Array.isArray(fas) ? fas : []);
      if (failed.length > 0) {
        toast.error(
          tx('yuklabBolmadiSahifaniYangilang', { value: String(failed.join(', ')) }),
        );
      }
    };
    fetchLookups();
  }, [token, companyId, requestOptions, tx]);

  // ─── Documents ─────────────────────────────────────────────────

  /** Puts a loaded document on the page as the saved state. */
  const applyDocument = useCallback((doc: OpeningBalanceDocument | null) => {
    const docLines = doc?.lines || [];
    const { rate, mixed } = documentUsdRate(docLines);
    setCurrentDoc(doc);
    setLines(docLines);
    setUsdRate(rate);
    setRatesWereMixed(mixed);
    setOpeningDate(doc?.openingDate ? doc.openingDate.slice(0, 10) : firstDayOfMonth());
    setNotes(doc?.notes || '');
    draftRef.current.docId = doc?.id ?? '';
    savedVersionRef.current = versionRef.current;
    setSaveError('');
    setSaveState(doc && doc.status === 'DRAFT' ? 'saved' : 'idle');
    // A document with content opens on its summary; an empty one at the start.
    const opensOnReview = Boolean(doc && (doc.status !== 'DRAFT' || docLines.length > 0));
    setStep(opensOnReview ? 'review' : 'date');
    setVisited(new Set<StepKey>(opensOnReview ? STEPS : ['date']));
  }, []);

  const fetchDocument = useCallback(
    (id: string) => apiFetch<OpeningBalanceDocument>(`/opening-balances/${id}`, requestOptions),
    [requestOptions],
  );

  /** The draft to keep working on, else the latest document. */
  const pickDocument = (docs: OpeningBalanceDocument[]) => docs.find((d) => d.status === 'DRAFT') ?? docs[0];

  const reload = useCallback(
    async (preferId?: string) => {
      const docs = (await apiFetch<OpeningBalanceDocument[]>('/opening-balances', requestOptions)) || [];
      setDocuments(docs);
      const target = docs.find((d) => d.id === preferId) ?? pickDocument(docs);
      applyDocument(target ? await fetchDocument(target.id) : null);
    },
    [requestOptions, applyDocument, fetchDocument],
  );

  useEffect(() => {
    if (!token || !companyId) return;
    let cancelled = false;
    (async () => {
      try {
        const docs = (await apiFetch<OpeningBalanceDocument[]>('/opening-balances', requestOptions)) || [];
        if (cancelled) return;
        setDocuments(docs);
        const target = pickDocument(docs);
        const doc = target ? await fetchDocument(target.id) : null;
        if (!cancelled) applyDocument(doc);
      } catch (e) {
        toast.error(errorMessage(e) || (tx('qoldiqlarniYuklashdaXatolik')));
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, companyId, requestOptions, tx, applyDocument, fetchDocument]);

  // ─── Autosave ──────────────────────────────────────────────────

  const effectiveLines = useMemo(() => withDocumentRate(lines, usdRate), [lines, usdRate]);
  const totals = useMemo(() => computeOpeningBalanceTotals(effectiveLines), [effectiveLines]);
  const blocker = useMemo(() => openingBalanceSaveBlocker(lines, usdRate), [lines, usdRate]);

  const markEdited = () => {
    versionRef.current += 1;
    setEditVersion(versionRef.current);
  };

  /**
   * Saves the draft if it changed (creating it on the first save) and
   * resolves true when the server has the current version. One save at a
   * time; an edit made during a save is picked up by the next one.
   */
  const persist = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) await savingRef.current;
    const draft = draftRef.current;
    if (draft.docId && versionRef.current === savedVersionRef.current) return true;
    if (openingBalanceSaveBlocker(draft.lines, draft.usdRate)) {
      setSaveState('blocked');
      return false;
    }
    const version = versionRef.current;
    const effectiveLines = withDocumentRate(draft.lines, draft.usdRate);
    const body = JSON.stringify({ openingDate: draft.openingDate, notes: draft.notes || undefined, lines: effectiveLines });
    const run = (async () => {
      setSaveState('saving');
      try {
        if (draft.docId) {
          await apiFetch(`/opening-balances/${draft.docId}/lines`, { ...requestOptions, method: 'PUT', body });
        } else {
          const created = await apiFetch<OpeningBalanceDocument>('/opening-balances', { ...requestOptions, method: 'POST', body });
          draftRef.current.docId = created.id;
          setCurrentDoc(created);
          setDocuments((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
        }
        savedVersionRef.current = Math.max(savedVersionRef.current, version);
        setSaveError('');
        setSaveState(versionRef.current === version ? 'saved' : 'saving');
        return true;
      } catch (e) {
        setSaveError(errorMessage(e) || (tx('saqlashdaXatolik')));
        setSaveState('error');
        return false;
      }
    })();
    savingRef.current = run;
    try {
      return await run;
    } finally {
      savingRef.current = null;
    }
  }, [requestOptions, tx]);

  useEffect(() => {
    if (isReadOnly || editVersion === savedVersionRef.current) return;
    const timer = setTimeout(() => void persist(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [editVersion, isReadOnly, persist]);

  // Leaving with unsaved edits: the browser asks; in-app navigation saves now.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (versionRef.current !== savedVersionRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (versionRef.current !== savedVersionRef.current) void persist();
    };
  }, [persist]);

  const blockerText = (b: OpeningBalanceSaveBlocker): string => {
    if (!b) return '';
    if (b.kind === 'usdRate') return tx('sahifaTepasidaUsdKursiniKiriting');
    // Cash lines take their currency from the kassa: ask for the kassa there,
    // and for the currency everywhere else.
    const keys = [...new Set(b.categories.map((c) => sectionOf(c)))];
    return keys
      .map((key) => {
        const what = key === 'cash' ? (tx('kassani')) : tx('valyutani');
        const name = tx(`section.${key}`);
        return tx('bolimidaTanlang', { what: String(what), name: String(name) });
      })
      .join('; ');
  };

  // ─── Actions ───────────────────────────────────────────────────

  /** Saves what is on the page, then posts it. */
  const handlePost = async () => {
    if (!token || !companyId) return;
    if (lines.length === 0) {
      toast.error(tx('avvalKamidaBittaBolimniToldiring'));
      return;
    }
    if (blocker) {
      toast.error(tx('tasdiqlabBolmaydi', { value: String(blockerText(blocker)) }));
      return;
    }
    const ok = await confirm({
      title: tx('boshlangichQoldiqlarniTasdiqlaysizmi'),
      description: tx('pulKassalardaTovarOmbordaQarzlar'),
      variant: 'info',
      confirmText: tx('tasdiqlash'),
      cancelText: tx('bekorQilish'),
    });
    if (!ok) return;

    setActionLoading(true);
    try {
      if (!(await persist())) {
        toast.error(tx('saqlabBolmadiTasdiqlashToxtatildi'));
        return;
      }
      const id = draftRef.current.docId;
      await apiFetch(`/opening-balances/${id}/post`, { ...requestOptions, method: 'POST' });
      toast.success(
        tx('boshlangichQoldiqlarTasdiqlandiKassaOmbo'),
      );
      await reload(id);
    } catch (e) {
      toast.error(errorMessage(e) || (tx('tasdiqlashdaXatolik')));
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnpost = async () => {
    const id = currentDoc?.id;
    if (!token || !companyId || !id) return;
    setActionLoading(true);
    try {
      await apiFetch(`/opening-balances/${id}/unpost`, {
        ...requestOptions,
        method: 'POST',
        body: JSON.stringify({ reason: unpostReason || undefined }),
      });
      setShowUnpostModal(false);
      setUnpostReason('');
      toast.success(tx('endiTuzatishMumkinTuzatgachQayta'));
      await reload(id);
    } catch (e) {
      toast.error(errorMessage(e) || (tx('qaytaOchishdaXatolik')));
    } finally {
      setActionLoading(false);
    }
  };

  /** Clears the draft: the saved one is deleted, an unsaved one is just emptied. */
  const handleClearDraft = async () => {
    const ok = await confirm({
      title: tx('hammasiniTozalabQaytadanBoshlaysizmi'),
      description: tx('kiritilganBarchaQatorlarOchiriladi'),
      variant: 'danger',
      confirmText: tx('tozalash'),
      cancelText: tx('bekorQilish'),
    });
    if (!ok) return;
    setActionLoading(true);
    try {
      if (savingRef.current) await savingRef.current;
      const id = draftRef.current.docId;
      if (id) await apiFetch(`/opening-balances/${id}`, { ...requestOptions, method: 'DELETE' });
      toast.success(tx('tozalandi'));
      await reload();
    } catch (e) {
      toast.error(errorMessage(e) || (tx('ochirishdaXatolik')));
    } finally {
      setActionLoading(false);
    }
  };

  /** A second set of balances at another date (rare): an empty, unsaved draft. */
  const startNewDraft = async () => {
    if (versionRef.current !== savedVersionRef.current && !(await persist())) {
      toast.error(tx('avvalJoriyQoralamaniTogrilang'));
      return;
    }
    applyDocument(null);
  };

  const switchDocument = async (id: string) => {
    if (id === currentDoc?.id) return;
    if (versionRef.current !== savedVersionRef.current && !(await persist())) {
      toast.error(tx('avvalJoriyQoralamaniTogrilang'));
      return;
    }
    try {
      applyDocument(await fetchDocument(id));
    } catch (e) {
      toast.error(errorMessage(e) || (tx('yuklashdaXatolik')));
    }
  };

  // ─── Excel import ──────────────────────────────────────────────

  const handleDownloadTemplate = async () => {
    if (!token || !companyId) return;
    try {
      const blob = await apiDownload(openingBalanceImportPaths('').template, { token, tenantId: companyId, locale });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'boshlangich_qoldiqlar_shablon.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx('shablonniYuklabBolmadi'));
    }
  };

  const resetImport = () => {
    setImportFile(null);
    setImportErrors([]);
    setImportPreview(null);
  };

  const closeImportModal = () => {
    setShowImportModal(false);
    resetImport();
  };

  const importFormData = (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return formData;
  };

  /** The import goes into the draft, so the draft must exist on the server first. */
  const ensureDraftId = async (): Promise<string | null> => {
    if (!(await persist())) {
      toast.error(tx('saveFirst', { what: blockerText(blocker) || tx('saveDraftFirst') }));
      return null;
    }
    return draftRef.current.docId || null;
  };

  /** Step 1: the server validates the file and returns the lines it would save. */
  const handlePreviewImport = async () => {
    if (!importFile || !token || !companyId) return;
    setImporting(true);
    setImportErrors([]);
    setImportPreview(null);
    try {
      const id = await ensureDraftId();
      if (!id) return;
      const result = await apiFetch<ImportValidationResult>(openingBalanceImportPaths(id).preview, {
        token,
        tenantId: companyId,
        locale,
        method: 'POST',
        body: importFormData(importFile),
      });
      setImportPreview(result);
      setImportErrors(result.errors);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx('faylniYuklashdaXatolik'));
    } finally {
      setImporting(false);
    }
  };

  /** Step 2: save the previewed lines into the draft. */
  const handleCommitImport = async () => {
    const id = draftRef.current.docId;
    if (!importFile || !token || !companyId || !id) return;
    setImporting(true);
    try {
      const result = await apiFetch<{ success: boolean; message: string; errors?: ImportErrorItem[] }>(
        openingBalanceImportPaths(id).commit,
        { token, tenantId: companyId, locale, method: 'POST', body: importFormData(importFile) },
      );
      if (!result.success) {
        setImportErrors(result.errors ?? []);
        return;
      }
      closeImportModal();
      toast.success(result.message);
      applyDocument(await fetchDocument(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx('yuklashdaXatolik2'));
    } finally {
      setImporting(false);
    }
  };

  const importSummary = importPreview ? summarizeImportPreview(importPreview) : null;

  // ─── Line editing ──────────────────────────────────────────────

  const addLine = (category: OpeningBalanceCategory) => {
    if (isReadOnly) return;
    const newLine: OpeningBalanceDraftLine = { ...newOpeningBalanceLine(category) } as OpeningBalanceDraftLine;
    // One warehouse: nothing to choose.
    if (category === 'INVENTORY' && warehouses.length === 1) newLine.warehouseId = warehouses[0].id;
    setLines((prev) => [...prev, newLine]);
    markEdited();
  };

  const removeLine = (index: number) => {
    if (isReadOnly) return;
    setLines((prev) => prev.filter((_, i) => i !== index));
    markEdited();
  };

  const updateLineField = (index: number, field: keyof OpeningBalanceLine, value: LineValue) => {
    if (isReadOnly) return;
    setLines((prev) => {
      const updated = [...prev];
      let target: OpeningBalanceDraftLine = { ...updated[index], [field]: value };

      // muammolar B2: a product picked on an inventory line brings its card
      // cost and that cost's currency, unless a cost was already typed.
      if (target.category === 'INVENTORY' && field === 'productId') {
        target = withProductCost(target, products.find((p) => p.id === value));
      }
      if (target.category === 'INVENTORY' && (field === 'quantity' || field === 'unitCost')) {
        target.amount = Math.round(Number(target.quantity || 0) * Number(target.unitCost || 0) * 100) / 100;
      }
      // A debt/advance kind decides the side: drop a counterparty of the other side.
      if (field === 'category' && isCounterpartyLineKind(String(value)) && target.counterpartyId) {
        const fits = counterpartiesForKind(value as CounterpartyLineKind, counterparties).some((c) => c.id === target.counterpartyId);
        if (!fits) target.counterpartyId = null;
      }
      // D6: a fixed-asset line opens an asset from the register and takes its values.
      if (target.category === 'FIXED_ASSET' && field === 'fixedAssetId') {
        target = withRegisterAsset(target, fixedAssets.find((a) => a.id === value));
      }

      updated[index] = target;
      return updated;
    });
    markEdited();
  };

  const changeOpeningDate = (value: string) => {
    setOpeningDate(value);
    markEdited();
  };

  const changeUsdRate = (value: string) => {
    setUsdRate(value);
    markEdited();
  };

  const handleQuickCreated = async (id: string) => {
    const target = quickCreate;
    setQuickCreate(null);
    if (!target || !token || !companyId) return;
    try {
      if (target.kind === 'product') {
        const product = await apiFetch<Product>(`/inventory/products/${id}`, requestOptions);
        setProducts((prev) => [product, ...prev.filter((p) => p.id !== product.id)]);
        setLines((prev) => prev.map((line, i) => (i === target.index ? withProductCost({ ...line, productId: product.id }, product) : line)));
        markEdited();
      } else if (target.kind === 'counterparty') {
        const counterparty = await apiFetch<Counterparty>(`/sales/counterparties/${id}`, requestOptions);
        setCounterparties((prev) => [counterparty, ...prev.filter((c) => c.id !== counterparty.id)]);
        updateLineField(target.index, 'counterpartyId', counterparty.id);
      }
    } catch (err) {
      toast.error(errorMessage(err) || (tx('yaratilganYozuvniYuklabBolmadi')));
    }
  };

  const handleAssetCreated = (asset: FixedAsset) => {
    const target = quickCreate;
    setQuickCreate(null);
    setFixedAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
    if (target?.kind !== 'fixedAsset') return;
    setLines((prev) => prev.map((line, i) => (i === target.index ? withRegisterAsset(line, asset) : line)));
    markEdited();
  };

  // ─── View data ─────────────────────────────────────────────────

  const bySection = useMemo(() => {
    const of = (key: SectionKey) => linesWhere(effectiveLines, (l) => sectionOf(l.category) === key);
    return { cash: of('cash'), inventory: of('inventory'), debts: of('debts'), 'fixed-assets': of('fixed-assets'), other: of('other') } as Record<SectionKey, IndexedLine[]>;
  }, [effectiveLines]);

  const hasUsdLines = lines.some((l) => l.currency === 'USD');
  /** Every set of opening balances (by date), plus starting one at another date. */
  const NEW_DOCUMENT = '__new__';
  const documentOptions: SelectOption[] = [
    ...documents.map((d) => ({
      value: d.id,
      label: d.openingDate ? d.openingDate.slice(0, 10).split('-').reverse().join('.') : d.docNumber,
      description:
        d.status === 'POSTED' ? (tx('tasdiqlangan')) : d.status === 'CANCELLED' ? (tx('bekorQilingan')) : tx('qoralama'),
    })),
    { value: NEW_DOCUMENT, label: tx('boshqaSanagaQoldiq') },
  ];

  const tableProps = { lines, isReadOnly, locale, onUpdate: updateLineField, onRemove: removeLine };
  const amountOf = (line: OpeningBalanceDraftLine) => Number(line.amount || 0);
  const countText = (n: number) => tx('rowCount', { count: n });

  /** What a section adds up to, for its header and the summary. */
  const sectionSummary = (key: SectionKey): string | null => {
    const items = bySection[key];
    if (items.length === 0) return null;
    if (key === 'cash' || key === 'inventory') return sumsByCurrency(items, amountOf, locale);
    if (key === 'fixed-assets') return sumsByCurrency(items, (l) => Math.max(0, Number(l.amount || 0) - Number(l.accumulatedDepreciation || 0)), locale);
    return countText(items.length);
  };

  const STEP_INFO: Record<StepKey, { label: string; title: string; hint: string; icon: LucideIcon }> = {
    date: {
      label: tx('sana'),
      title: tx('qaysiKundanBoshlabDasturdaHisob'),
      hint: tx('keyinShuKunBoshidaKompaniyada'),
      icon: CalendarDays,
    },
    cash: {
      label: tx('pul'),
      title: tx('kassaVaBankdaQanchaPul'),
      hint: tx('harBirKassaYokiBank'),
      icon: Wallet,
    },
    inventory: {
      label: tx('tovarlar'),
      title: tx('ombordaNimaVaQanchaBor'),
      hint: tx('tovarMiqdoriVaBittasiningOlingan'),
      icon: Package,
    },
    debts: {
      label: tx('qarzlar'),
      title: tx('kimKimgaQarz'),
      hint: tx('bittaQatorBittaMijozYoki'),
      icon: Users,
    },
    'fixed-assets': {
      label: tx('uskunalar'),
      title: tx('uskunaMashinaBinoBormi'),
      hint: tx('kompaniyaYillabFoydalanadiganNarsalarAso'),
      icon: Building,
    },
    other: {
      label: tx('kapital'),
      title: tx('ustavKapitaliVaBoshqalar'),
      hint: tx('odatdaKerakEmasKapitalniDastur'),
      icon: Landmark,
    },
    review: {
      label: tx('tekshirish'),
      title: isPosted ? (tx('qoldiqlarTasdiqlangan')) : tx('tekshiringVaTasdiqlang'),
      hint: isPosted
        ? tx('kiritilganHammaNarsaVaYakun')
        : tx('yakunniKoringHammasiTogriBolsa'),
      icon: ClipboardCheck,
    },
  };

  const SECTION_ADD: Record<SectionKey, { category: OpeningBalanceCategory; text: string }> = {
    cash: { category: 'CASH', text: tx('kassaYokiHisobQoshish') },
    inventory: { category: 'INVENTORY', text: tx('tovarQoshish') },
    debts: { category: 'CUSTOMER_DEBT', text: tx('qarzQoshish') },
    'fixed-assets': { category: 'FIXED_ASSET', text: tx('uskunaQoshish') },
    other: { category: 'EQUITY', text: tx('qoshish') },
  };

  const stepIndex = STEPS.indexOf(step);
  const prevStep = STEPS[stepIndex - 1];
  const nextStep = STEPS[stepIndex + 1];
  const isSectionStep = (key: StepKey): key is SectionKey => (SECTION_KEYS as StepKey[]).includes(key);

  const stepState = (key: StepKey): 'current' | 'done' | 'skipped' | 'todo' => {
    if (key === step) return 'current';
    if (key === 'date') return currentDoc || lines.length > 0 || visited.has('cash') ? 'done' : 'todo';
    if (key === 'review') return isPosted ? 'done' : 'todo';
    if (bySection[key].length > 0) return 'done';
    return visited.has(key) ? 'skipped' : 'todo';
  };

  const goTo = (key: StepKey) => {
    setStep(key);
    setVisited((prev) => (prev.has(key) ? prev : new Set([...prev, key])));
    flowRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const renderSection = (key: SectionKey) => {
    switch (key) {
      case 'cash':
        return <CashTable {...tableProps} accounts={accounts} />;
      case 'inventory':
        return (
          <InventoryTable {...tableProps} products={products} warehouses={warehouses} onCreateProduct={(index) => setQuickCreate({ kind: 'product', index })} />
        );
      case 'debts':
        return (
          <DebtsTable {...tableProps} counterparties={counterparties} onCreateCounterparty={(index, type) => setQuickCreate({ kind: 'counterparty', index, type })} />
        );
      case 'fixed-assets':
        return (
          <FixedAssetsTable {...tableProps} fixedAssets={fixedAssets} currency={docCurrency} onCreateAsset={(index) => setQuickCreate({ kind: 'fixedAsset', index })} />
        );
      default:
        return <OtherTable {...tableProps} />;
    }
  };

  // ─── Render ────────────────────────────────────────────────────

  if (!loaded) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
        <Loader2 size={16} className="app-spinner" aria-hidden />
        {tx('yuklanmoqda')}
      </div>
    );
  }

  const info = STEP_INFO[step];
  const StepIcon = info.icon;
  const summary = isSectionStep(step) ? sectionSummary(step) : null;

  return (
    <div className="ob-page" ref={flowRef}>
      {/* Header: title, save state, Excel */}
      <div className="ob-head">
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)', margin: 0 }}>
            {tx('boshlangichQoldiqlar')}
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {tx('dasturniBoshlaganKuningizdaKompaniyadaNi')}
          </p>
        </div>
        <div className="ob-head-actions">
          {documents.length > 0 && (
            <div style={{ width: 220 }} data-testid="opening-balance-document-select">
              <Select
                options={documentOptions}
                value={currentDoc?.id ?? ''}
                onChange={(id) => void (id === NEW_DOCUMENT ? startNewDraft() : switchDocument(id))}
                placeholder={tx('yangiSanaSaqlanmagan')}
                size="sm"
              />
            </div>
          )}
          {isPosted ? (
            <Badge variant="success">{tx('tasdiqlangan')}</Badge>
          ) : (
            <SaveStatus state={saveState} blocker={blockerText(blocker)} error={saveError} hasDraft={Boolean(currentDoc)} onRetry={() => void persist()} />
          )}
          {!isReadOnly && (
            <Button variant="secondary" size="sm" onClick={() => setShowImportModal(true)}>
              <FileSpreadsheet size={16} aria-hidden />
              <span>{tx('exceldanYuklash')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* The steps */}
      <nav className="ob-flow" aria-label={tx('qadamlar')}>
        <ol>
          {STEPS.map((key, i) => {
            const state = stepState(key);
            return (
              <li key={key} data-state={state}>
                <button type="button" onClick={() => goTo(key)} aria-current={state === 'current' ? 'step' : undefined}>
                  <span className="ob-flow-dot" aria-hidden>
                    {state === 'done' ? <Check size={14} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="ob-flow-label">{STEP_INFO[key].label}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="ob-flow-mobile" aria-hidden>
          {tx('qadam')} {stepIndex + 1}/{STEPS.length} · {info.label}
        </p>
      </nav>

      {/* The dollar rate, whenever a line is in dollars */}
      {(hasUsdLines || Number(usdRate) > 0) && step !== 'date' && (
        <div className="ob-rate" data-testid="document-usd-rate">
          <label htmlFor="ob-usd-rate" style={{ fontWeight: 500 }}>{tx('shuKundagiDollarKursi')}</label>
          <span>1 USD =</span>
          <MoneyInput
            id="ob-usd-rate"
            value={usdRate}
            disabled={isReadOnly}
            onValueChange={changeUsdRate}
            decimals={4}
            placeholder={tx('masalan12800')}
            aria-label={tx('qoldiqSanasidagiUsdNingUzs')}
            style={{ width: 150, borderColor: needsUsdRate(lines, usdRate) && !isReadOnly ? 'var(--color-warning-500)' : undefined }}
          />
          <span>UZS</span>
          <span className="ob-field-hint">{tx('dollarSummalarShuKursBilan')}</span>
        </div>
      )}

      {/* The current step */}
      <section className="ob-step-card" aria-labelledby="ob-step-title" key={step}>
        <header className="ob-step-head">
          <span className="ob-step-icon" aria-hidden>
            <StepIcon size={22} />
          </span>
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <span className="ob-step-kicker">
              {tx('qadam')} {stepIndex + 1} / {STEPS.length}
            </span>
            <h2 id="ob-step-title" className="ob-step-title">{info.title}</h2>
            <p className="ob-step-hint">{info.hint}</p>
          </div>
          {summary && <span className="ob-section-sum tabular-nums">{summary}</span>}
        </header>

        <div className="ob-step-body">
          {step === 'date' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div style={{ width: 220 }}>
                <DatePicker value={openingDate} onChange={changeOpeningDate} disabled={isReadOnly} aria-label={info.title} />
              </div>
              <p className="ob-field-hint" style={{ margin: 0 }}>
                {tx('odatdaBuDasturdaIshlashniBoshlagan')}
              </p>
              {ratesWereMixed && !isReadOnly && (
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-warning-700)' }}>
                  {tx('qatorlardaTurliUsdKurslariBor')}
                </p>
              )}
            </div>
          )}

          {isSectionStep(step) &&
            (bySection[step].length > 0 ? (
              <>
                <div style={{ overflowX: 'auto' }}>{renderSection(step)}</div>
                {!isReadOnly && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <Button variant="secondary" size="sm" onClick={() => addLine(SECTION_ADD[step].category)}>
                      <Plus size={14} aria-hidden />
                      <span>{tx('yanaQoshish')}</span>
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="ob-empty">
                <span className="ob-empty-icon" aria-hidden>
                  <StepIcon size={28} />
                </span>
                {isReadOnly ? (
                  <p>{tx('kiritilmagan')}</p>
                ) : (
                  <>
                    <p>{tx('hozirchaHechNarsaQoshilmagan')}</p>
                    <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'center' }}>
                      <Button variant="primary" onClick={() => addLine(SECTION_ADD[step].category)}>
                        <Plus size={16} aria-hidden />
                        <span>{SECTION_ADD[step].text}</span>
                      </Button>
                      {step === 'inventory' && (
                        <Button variant="secondary" onClick={() => setShowImportModal(true)}>
                          <FileSpreadsheet size={16} aria-hidden />
                          <span>{tx('royxatniExceldanYuklash')}</span>
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}

          {step === 'review' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {isPosted && <PostedLinks onFix={() => setShowUnpostModal(true)} />}

              <ul className="ob-review">
                {SECTION_KEYS.map((key) => {
                  const Icon = STEP_INFO[key].icon;
                  const count = bySection[key].length;
                  return (
                    <li key={key}>
                      <button type="button" onClick={() => goTo(key)}>
                        <span className="ob-review-icon" data-done={count > 0 ? 'true' : undefined} aria-hidden>
                          <Icon size={16} />
                        </span>
                        <span className="ob-review-name">{STEP_INFO[key].label}</span>
                        <span className="ob-review-value tabular-nums">
                          {count > 0 ? sectionSummary(key) : <span style={{ color: 'var(--color-text-tertiary)', fontWeight: 400 }}>{tx('yoq')}</span>}
                        </span>
                        {!isReadOnly && <Pencil size={14} className="ob-review-edit" aria-label={tx('ozgartirish')} />}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="ob-equation" aria-label={tx('yakunlar')}>
                <div className="ob-eq-item">
                  <span className="ob-eq-label">{tx('kompaniyadaBor')}</span>
                  <strong className="tabular-nums">{formatCurrency(totals.totalAssets, locale, docCurrency)}</strong>
                  <span className="ob-eq-hint">{tx('pulTovarSizgaQarzlarUskunalar')}</span>
                </div>
                <span className="ob-eq-op" aria-hidden>−</span>
                <div className="ob-eq-item">
                  <span className="ob-eq-label">{tx('kompaniyaQarzi')}</span>
                  <strong className="tabular-nums">{formatCurrency(totals.totalLiabilities, locale, docCurrency)}</strong>
                  <span className="ob-eq-hint">{tx('yetkazibBeruvchilargaVaOlinganOldindan')}</span>
                </div>
                <span className="ob-eq-op" aria-hidden>=</span>
                <div className="ob-eq-item" data-result="true">
                  <span className="ob-eq-label">{tx('ozKapitali')}</span>
                  <strong className="tabular-nums" style={{ color: totals.totalEquity < 0 ? 'var(--color-error-700)' : undefined }}>
                    {formatCurrency(totals.totalEquity, locale, docCurrency)}
                  </strong>
                  <span className="ob-eq-hint">
                    {totals.enteredEquity !== 0
                      ? tx('shundanUstavKapitali', { value: String(formatCurrency(totals.enteredEquity, locale, docCurrency)) })
                      : tx('oziHisoblanadi')}
                  </span>
                </div>
              </div>
              {hasUsdLines && (
                <p className="ob-field-hint" style={{ margin: 0 }}>
                  {tx('dollardagiSummalarYuqoridagiKursBoyicha')}
                </p>
              )}
              {!totals.hasValidCurrencyRates && !isReadOnly && (
                <p style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-warning-700)' }}>
                  <AlertTriangle size={16} aria-hidden />
                  {tx('valyutasizYokiDollarKursisizQatorlar')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Back / next; the last step posts */}
        <footer className="ob-step-foot">
          {prevStep ? (
            <Button variant="ghost" onClick={() => goTo(prevStep)}>
              <ArrowLeft size={16} aria-hidden />
              <span>{tx('orqaga')}</span>
            </Button>
          ) : (
            <span />
          )}
          <div className="ob-step-foot-end">
            {step === 'review' && !isReadOnly && (currentDoc || lines.length > 0) && (
              <Button variant="danger-ghost" size="sm" onClick={handleClearDraft} disabled={actionLoading}>
                <Trash2 size={14} aria-hidden />
                <span>{tx('hammasiniTozalash')}</span>
              </Button>
            )}
            {nextStep && (
              <Button
                variant={isSectionStep(step) && bySection[step].length === 0 && !isReadOnly ? 'secondary' : 'primary'}
                onClick={() => goTo(nextStep)}
              >
                <span>
                  {isSectionStep(step) && bySection[step].length === 0 && !isReadOnly
                    ? tx('bizdaYoqKeyingisi')
                    : tx('keyingi', { value: String(STEP_INFO[nextStep].label) })}
                </span>
                <ArrowRight size={16} aria-hidden />
              </Button>
            )}
            {step === 'review' && !isReadOnly && (
              <Button variant="primary" size="lg" onClick={handlePost} loading={actionLoading} loadingText={tx('kuting')} disabled={lines.length === 0}>
                <CheckCircle2 size={18} aria-hidden />
                <span>{tx('qoldiqlarniTasdiqlash')}</span>
              </Button>
            )}
          </div>
        </footer>
      </section>

      {quickCreate?.kind === 'product' && (
        <CreateProductDrawer isOpen onClose={() => setQuickCreate(null)} onSuccess={(created) => void handleQuickCreated(created.id)} />
      )}
      {quickCreate?.kind === 'counterparty' && (
        <CreateCounterpartyDrawer
          isOpen
          defaultType={quickCreate.type}
          onClose={() => setQuickCreate(null)}
          onSuccess={(created) => void handleQuickCreated(created.id)}
        />
      )}
      {quickCreate?.kind === 'fixedAsset' && (
        <NewFixedAssetModal
          openingDate={openingDate}
          requestOptions={requestOptions}
          onClose={() => setQuickCreate(null)}
          onCreated={handleAssetCreated}
        />
      )}

      {/* Excel import (template download included) */}
      <Modal icon={<FileSpreadsheet size={20} />} isOpen={showImportModal} title={tx('qoldiqlarniExceldanYuklash')} onClose={closeImportModal}
        footer={
          <>
            <Button data-dialog-cancel variant="secondary" onClick={closeImportModal}>
              {tx('bekorQilish')}
            </Button>
            {importSummary?.canCommit ? (
              <Button variant="primary" onClick={handleCommitImport} disabled={importing}>
                <Save size={16} aria-hidden />
                <span>{importing ? (tx('saqlanmoqda')) : tx('sahifagaYuklash')}</span>
              </Button>
            ) : (
              <Button variant="primary" onClick={handlePreviewImport} disabled={!importFile || importing}>
                <Upload size={16} aria-hidden />
                <span>{importing ? (tx('tekshirilmoqda')) : tx('faylniTekshirish')}</span>
              </Button>
            )}
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', padding: 'var(--space-1)' }}>
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                style={{ background: 'none', border: 'none', padding: 0, minHeight: 32, color: 'var(--color-primary-600)', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Download size={14} aria-hidden />
                {tx('shablonniYuklabOling')}
              </button>
            </li>
            <li>{tx('varaqlarniToldiringPulTovarMijozlar')}</li>
            <li>{tx('faylniTanlangVaFaylniTekshirish')}</li>
          </ol>

          <div style={{ border: '2px dashed var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-6)', textAlign: 'center', backgroundColor: 'var(--color-bg-subtle)' }}>
            <FileSpreadsheet size={36} color="var(--color-primary-600)" style={{ margin: '0 auto 8px' }} aria-hidden />
            <input
              type="file"
              accept=".xlsx"
              aria-label={tx('excelFayl')}
              onChange={(e) => {
                resetImport();
                setImportFile(e.target.files?.[0] ?? null);
              }}
              style={{ display: 'block', margin: '0 auto', fontSize: 'var(--text-sm)' }}
            />
          </div>

          {importErrors.length > 0 && (
            <div role="alert" style={{ backgroundColor: 'var(--color-error-50)', border: '1px solid var(--color-error-100)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', maxHeight: '180px', overflowY: 'auto' }}>
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-error-700)', display: 'block', marginBottom: '4px' }}>
                {tx('fayldaXatolarBorTuzatibFaylni')}
              </span>
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: 'var(--text-xs)', color: 'var(--color-error-700)' }}>
                {importErrors.map((err, idx) => (
                  <li key={idx}>
                    <strong>
                      [{err.sheetName}, {tx('qator')} {err.rowNumber}]:
                    </strong>{' '}
                    {err.errorMessage}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {importSummary && importPreview && (
            <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', fontSize: 'var(--text-sm)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <div>
                {tx('fayldagiQatorlar')}: <strong>{importPreview.totalRows}</strong>
                {' · '}
                {tx('tayyor')}: <strong>{importSummary.lineCount}</strong>
                {' · '}
                {tx('xatolar')}: <strong>{importPreview.errors.length}</strong>
              </div>
              {importSummary.byCategory.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {importSummary.byCategory.map(({ category, count }) => (
                    <Badge key={category} variant="info">
                      {IMPORT_CATEGORY_LABELS[category][locale]}: {count}
                    </Badge>
                  ))}
                </div>
              )}
              {importSummary.canCommit && lines.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', color: 'var(--color-warning-700)' }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden />
                  <span>
                    {tx('sahifadagiQatorlarFayldagiQatorlarBilan')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Fix a posted balance (rollback invariant) */}
      <Modal icon={<LockOpen size={20} />} tone="warning" isOpen={showUnpostModal} title={tx('qoldiqlarniTuzatish')} onClose={() => setShowUnpostModal(false)}
        footer={
          <>
            <Button data-dialog-cancel variant="secondary" onClick={() => setShowUnpostModal(false)}>
              {tx('bekorQilish')}
            </Button>
            <Button variant="danger" onClick={handleUnpost} disabled={actionLoading}>
              {actionLoading ? (tx('kuting2')) : tx('tuzatishUchunOchish')}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', padding: 'var(--space-1)' }}>
          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-warning-50)', border: '1px solid var(--color-warning-100)', display: 'flex', gap: '10px' }}>
            <AlertTriangle size={20} color="var(--color-warning-700)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden />
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-warning-700)' }}>
              {tx('qoldiqlarKassaOmborVaHisob')}
            </p>
          </div>
          <div>
            <label htmlFor="ob-unpost-reason" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
              {tx('nimaniTuzatmoqchisizIxtiyoriy')}
            </label>
            <Input
              id="ob-unpost-reason"
              type="text"
              placeholder={tx('masalanTovarMiqdoriNotogri')}
              value={unpostReason}
              onChange={(e) => setUnpostReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Building blocks
// ─────────────────────────────────────────────────────────────────────────────

/** Saved / saving / what is missing — always next to the date, in plain words. */
function SaveStatus({ state, blocker, error, hasDraft, onRetry }: {
  state: SaveState;
  blocker: string;
  error: string;
  hasDraft: boolean;
  onRetry: () => void;
}) {
  const tx = useTranslations('screens.openingBalancesPage');
  const style: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-sm)' };
  let content: React.ReactNode;
  if (state === 'saving') {
    content = (
      <span style={{ ...style, color: 'var(--color-text-secondary)' }}>
        <Loader2 size={14} className="app-spinner" aria-hidden /> {tx('saqlanmoqda2')}
      </span>
    );
  } else if (state === 'blocked' && blocker) {
    content = (
      <span style={{ ...style, color: 'var(--color-warning-700)' }}>
        <AlertTriangle size={14} aria-hidden /> {tx('saqlanmadi', { blocker: String(blocker) })}
      </span>
    );
  } else if (state === 'error') {
    content = (
      <span style={{ ...style, color: 'var(--color-error-700)', flexWrap: 'wrap' }}>
        <AlertTriangle size={14} aria-hidden /> {tx('saqlanmadi2', { error: String(error) })}
        <Button variant="secondary" size="sm" onClick={onRetry}>{tx('qaytaUrinish')}</Button>
      </span>
    );
  } else if (hasDraft) {
    content = (
      <span style={{ ...style, color: 'var(--color-success-700)' }}>
        <Check size={14} aria-hidden /> {tx('saqlandi')}
      </span>
    );
  } else {
    content = <span style={{ ...style, color: 'var(--color-text-tertiary)' }}>{tx('avtomatikSaqlanadi')}</span>;
  }
  return <div aria-live="polite">{content}</div>;
}

/** Where a posted opening balance can be seen, and the way to fix it. */
function PostedLinks({ onFix }: { onFix: () => void }) {
  const tx = useTranslations('screens.openingBalancesPage');
  const links = [
    { href: '/finance', label: tx('kassaVaBank') },
    { href: '/inventory', label: tx('omborQoldiqlari') },
    { href: '/counterparties', label: tx('kontragentlarHisobKitobi') },
    { href: '/accounting/journal', label: tx('buxgalteriyaJurnali') },
  ];
  return (
    <div role="note" data-testid="opening-balance-posted-links" className="ob-posted">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'flex-start' }}>
          <CheckCircle2 size={18} color="var(--color-success-700)" style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
          {tx('qoldiqlarTasdiqlanganBuYerdaFaqat')}
        </span>
        <Button variant="secondary" size="sm" onClick={onFix}>
          <RotateCcw size={14} aria-hidden />
          <span>{tx('tuzatish')}</span>
        </Button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
        <span>{tx('qayerdaKorinadi')}</span>
        {links.map((link) => (
          <Link key={link.href} href={link.href} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600, color: 'var(--color-primary-600)' }}>
            {link.label}
            <ArrowRight size={14} aria-hidden />
          </Link>
        ))}
      </div>
    </div>
  );
}

// ─── Money ─────────────────────────────────────────────────────────────────

function CashTable({ lines, isReadOnly, accounts, locale, onUpdate, onRemove }: SubledgerTableProps & { accounts: CashAccount[] }) {
  const tx = useTranslations('screens.openingBalancesPage');
  const filtered = linesWhere(lines, (l) => CASH_CATEGORIES.has(String(l.category)));
  const usable = accounts.filter((account) => isCashAccountCurrencyValid(account));

  return (
    <table style={tableStyle}>
      <thead style={theadStyle}>
        <tr>
          <th style={th({ minWidth: '260px' })}>{tx('kassaHisob')}</th>
          <th style={th({ minWidth: '220px', textAlign: 'right' })}>{tx('qanchaPul')}</th>
          {!isReadOnly && <th style={th({ width: '50px' })}></th>}
        </tr>
      </thead>
      <tbody>
        {filtered.map(({ line, index }) => (
            <tr key={index} style={rowStyle}>
              <td style={td}>
                <Select
                  value={line.accountId || ''}
                  disabled={isReadOnly}
                  onChange={(value) => {
                    const account = accounts.find((item) => item.id === value);
                    onUpdate(index, 'accountId', value);
                    if (account) {
                      // The kassa decides the currency and whether it is a bank line.
                      onUpdate(index, 'currency', account.currency);
                      onUpdate(index, 'category', account.accountType === 'BANK' ? 'BANK' : 'CASH');
                    }
                  }}
                  style={{ width: '100%', minWidth: 240 }}
                  options={[
                    { value: '', label: tx('kassaYokiBankniTanlang') },
                    ...usable.map((account) => ({
                      value: account.id,
                      label: (() => {
                        const name = localized(account.name, locale, 'Kassa');
                        return name.includes(account.currency) ? name : `${name} (${account.currency})`;
                      })(),
                    })),
                  ]}
                />
              </td>
              <td style={{ ...td, textAlign: 'right' }}>
                <CurrencyInput
                  value={line.amount || ''}
                  disabled={isReadOnly}
                  onChange={(value) => onUpdate(index, 'amount', value)}
                  min={0}
                  decimals={2}
                  placeholder="0"
                  className="tabular-nums"
                  aria-label={tx('summa')}
                  style={field('180px', { fontWeight: 600, textAlign: 'right' })}
                />
                <span style={{ display: 'inline-block', minWidth: 36, marginLeft: 8, color: 'var(--color-text-secondary)', textAlign: 'left' }}>{line.currency || ''}</span>
              </td>
              <RemoveCell isReadOnly={isReadOnly} onClick={() => onRemove(index)} />
            </tr>
          ))}
      </tbody>
    </table>
  );
}

// ─── Goods ─────────────────────────────────────────────────────────────────

function InventoryTable({
  lines,
  isReadOnly,
  products,
  warehouses,
  locale,
  onUpdate,
  onRemove,
  onCreateProduct,
}: SubledgerTableProps & { products: Product[]; warehouses: Warehouse[]; onCreateProduct: (index: number) => void }) {
  const tx = useTranslations('screens.openingBalancesPage');
  const filtered = linesWhere(lines, (l) => l.category === 'INVENTORY');

  return (
    <table style={tableStyle}>
      <thead style={theadStyle}>
        <tr>
          <th style={th({ minWidth: '240px' })}>{tx('tovar')}</th>
          {warehouses.length > 1 && <th style={th({ minWidth: '180px' })}>{tx('ombor')}</th>}
          <th style={th({ width: '120px', textAlign: 'right' })}>{tx('miqdor')}</th>
          <th style={th({ width: '140px', textAlign: 'right' })}>{tx('n1DonasiTannarx')}</th>
          <th style={th({ width: '110px' })}>{tx('valyuta')}</th>
          <th style={th({ width: '160px', textAlign: 'right' })}>{tx('summa')}</th>
          {!isReadOnly && <th style={th({ width: '50px' })}></th>}
        </tr>
      </thead>
      <tbody>
        {filtered.map(({ line, index }) => (
            <tr key={index} style={rowStyle}>
              <td style={td}>
                <Select
                  value={line.productId || ''}
                  disabled={isReadOnly}
                  searchable
                  onChange={(value) => onUpdate(index, 'productId', value)}
                  onCreateNew={!isReadOnly ? () => onCreateProduct(index) : undefined}
                  createNewLabel={tx('yangiTovarQoshish')}
                  style={{ width: '100%' }}
                  options={[
                    { value: '', label: tx('tovarniTanlang') },
                    ...products.map((product) => ({
                      value: product.id,
                      label: `${product.sku ? `[${product.sku}] ` : ''}${localized(product.name, locale, 'Tovar')}`,
                    })),
                  ]}
                />
              </td>
              {warehouses.length > 1 && (
                <td style={td}>
                  <Select
                    value={line.warehouseId || ''}
                    disabled={isReadOnly}
                    onChange={(value) => onUpdate(index, 'warehouseId', value)}
                    style={{ width: '100%' }}
                    options={[
                      { value: '', label: tx('omborniTanlang') },
                      ...warehouses.map((warehouse) => ({ value: warehouse.id, label: localized(warehouse.name, locale, 'Ombor') })),
                    ]}
                  />
                </td>
              )}
              <td style={{ ...td, textAlign: 'right' }}>
                <QuantityInput
                  unit={products.find((product) => product.id === line.productId)?.unitOfMeasure}
                  value={line.quantity || ''}
                  disabled={isReadOnly}
                  onValueChange={(value) => onUpdate(index, 'quantity', Number(value) || 0)}
                  aria-label={tx('miqdor')}
                  style={field('130px', { textAlign: 'right' })}
                />
              </td>
              <td style={{ ...td, textAlign: 'right' }}>
                <CurrencyInput
                  value={line.unitCost || ''}
                  disabled={isReadOnly}
                  onChange={(value) => onUpdate(index, 'unitCost', value)}
                  min={0}
                  decimals={2}
                  placeholder="0"
                  className="tabular-nums"
                  style={field('120px', { textAlign: 'right' })}
                />
              </td>
              <td style={td}>
                <Select
                  options={CURRENCY_OPTIONS}
                  value={line.currency || ''}
                  placeholder={tx('valyuta')}
                  disabled={isReadOnly}
                  onChange={(value) => onUpdate(index, 'currency', value)}
                  aria-label={tx('tannarxValyutasi')}
                />
              </td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 600, color: 'var(--color-text-primary)' }} className="tabular-nums">
                {formatCurrencyIfAvailable(Number(line.amount || 0), locale, line.currency) ?? '—'}
              </td>
              <RemoveCell isReadOnly={isReadOnly} onClick={() => onRemove(index)} />
            </tr>
          ))}
      </tbody>
    </table>
  );
}

// ─── Debts & advances (one table) ──────────────────────────────────────────

function DebtsTable({
  lines,
  isReadOnly,
  counterparties,
  locale,
  onUpdate,
  onRemove,
  onCreateCounterparty,
}: SubledgerTableProps & {
  counterparties: Counterparty[];
  onCreateCounterparty: (index: number, type: 'CUSTOMER' | 'SUPPLIER') => void;
}) {
  const tx = useTranslations('screens.openingBalancesPage');
  const filtered = linesWhere(lines, (l) => isCounterpartyLineKind(l.category));
  const kindOptions = (Object.keys(COUNTERPARTY_LINE_KINDS) as CounterpartyLineKind[]).map((kind) => ({
    value: kind,
    label: COUNTERPARTY_LINE_KINDS[kind].label[locale],
  }));

  return (
    <table style={tableStyle}>
      <thead style={theadStyle}>
        <tr>
          <th style={th({ width: '240px' })}>{tx('kimKimgaQarz2')}</th>
          <th style={th({ minWidth: '240px' })}>{tx('mijozYokiYetkazibBeruvchi')}</th>
          <th style={th({ minWidth: '180px', textAlign: 'right' })}>{tx('summa')}</th>
          <th style={th({ width: '110px' })}>{tx('valyuta')}</th>
          {!isReadOnly && <th style={th({ width: '50px' })}></th>}
        </tr>
      </thead>
      <tbody>
        {filtered.map(({ line, index }) => {
            const kind = line.category as CounterpartyLineKind;
            const side = COUNTERPARTY_LINE_KINDS[kind].side;
            const isAsset = kind === 'CUSTOMER_DEBT' || kind === 'SUPPLIER_ADVANCE';
            return (
              <tr key={index} style={rowStyle}>
                <td style={td}>
                  <Select value={kind} disabled={isReadOnly} onChange={(value) => onUpdate(index, 'category', value)} style={{ width: '100%' }} options={kindOptions} />
                </td>
                <td style={td}>
                  <Select
                    value={line.counterpartyId || ''}
                    disabled={isReadOnly}
                    searchable
                    onChange={(value) => onUpdate(index, 'counterpartyId', value)}
                    onCreateNew={!isReadOnly ? () => onCreateCounterparty(index, side) : undefined}
                    createNewLabel={tx('yangiKontragentQoshish')}
                    style={{ width: '100%', maxWidth: '300px' }}
                    options={[
                      { value: '', label: tx('kontragentniTanlang') },
                      ...counterpartiesForKind(kind, counterparties).map((counterparty) => ({
                        value: counterparty.id,
                        label: counterparty.name,
                        description: counterparty.inn ? `STIR: ${counterparty.inn}` : undefined,
                      })),
                    ]}
                  />
                </td>
                <td style={{ ...td, textAlign: 'right' }}>
                  <CurrencyInput
                    value={line.amount || ''}
                    disabled={isReadOnly}
                    onChange={(value) => onUpdate(index, 'amount', value)}
                    min={0}
                    decimals={2}
                    placeholder="0"
                    className="tabular-nums"
                    style={field('180px', { fontWeight: 600, textAlign: 'right', color: isAsset ? 'var(--color-success-700)' : 'var(--color-error-700)' })}
                  />
                </td>
                <td style={td}>
                  <Select
                    options={CURRENCY_OPTIONS}
                    value={line.currency || ''}
                    placeholder={tx('valyuta')}
                    disabled={isReadOnly}
                    onChange={(currency) => onUpdate(index, 'currency', currency)}
                  />
                </td>
                <RemoveCell isReadOnly={isReadOnly} onClick={() => onRemove(index)} />
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}

// ─── Fixed assets ──────────────────────────────────────────────────────────

function FixedAssetsTable({
  lines,
  isReadOnly,
  locale,
  currency,
  fixedAssets,
  onUpdate,
  onRemove,
  onCreateAsset,
}: SubledgerTableProps & { fixedAssets: FixedAsset[]; currency?: string; onCreateAsset: (index: number) => void }) {
  const tx = useTranslations('screens.openingBalancesPage');
  const filtered = linesWhere(lines, (l) => l.category === 'FIXED_ASSET');

  return (
    <>
    {/* B6 / D6: depreciation is not computed by the system after posting. */}
    <p
      data-testid="fixed-asset-depreciation-notice"
      style={{ margin: '0 0 var(--space-3)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--color-warning-50)', color: 'var(--color-warning-700)', fontSize: 'var(--text-sm)' }}
    >
      {tx('royxatdanTanlangYokiYangiAsosiy')}
    </p>
    <table style={tableStyle}>
      <thead style={theadStyle}>
        <tr>
          <th style={th({ minWidth: '260px' })}>{tx('nima')}</th>
          <th style={th({ width: '140px' })}>{tx('invRaqam')}</th>
          <th style={th({ width: '160px', textAlign: 'right' })}>{tx('olinganNarxi')}</th>
          <th style={th({ width: '160px', textAlign: 'right' })}>{tx('eskirganQismi')}</th>
          <th style={th({ width: '160px', textAlign: 'right' })}>{tx('hozirgiQiymati')}</th>
          {!isReadOnly && <th style={th({ width: '50px' })}></th>}
        </tr>
      </thead>
      <tbody>
        {filtered.map(({ line, index }) => {
            const initCost = Number(line.amount || 0);
            const accDep = Number(line.accumulatedDepreciation || 0);
            const netBookValue = Math.max(0, initCost - accDep);
            // Rejected by the server as well (B6): never clamp silently.
            const overDepreciated = accDep > initCost;
            return (
              <tr key={index} style={rowStyle}>
                <td style={td}>
                  <div data-testid="fixed-asset-register-select">
                    <Select
                      value={line.fixedAssetId || ''}
                      disabled={isReadOnly}
                      onChange={(value) => onUpdate(index, 'fixedAssetId', value)}
                      onCreateNew={!isReadOnly ? () => onCreateAsset(index) : undefined}
                      createNewLabel={tx('yangiAsosiyVosita')}
                      searchable
                      style={{ width: '100%' }}
                      options={[
                        { value: '', label: tx('vositaniTanlang') },
                        ...fixedAssets.map((asset) => ({ value: asset.id, label: asset.name, description: asset.inventoryNumber })),
                      ]}
                    />
                  </div>
                </td>
                <td style={{ ...td, color: 'var(--color-text-secondary)' }}>{line.contractNumber || '—'}</td>
                {/* Values come from the register (D6): shown, not typed. */}
                <td style={{ ...td, textAlign: 'right' }} className="tabular-nums">
                  {line.fixedAssetId ? formatCurrency(initCost, locale, LEDGER_CURRENCY) : '—'}
                </td>
                <td style={{ ...td, textAlign: 'right', color: 'var(--color-error-700)' }} className="tabular-nums">
                  {line.fixedAssetId ? formatCurrency(accDep, locale, LEDGER_CURRENCY) : '—'}
                </td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: overDepreciated ? 'var(--color-error-700)' : 'var(--color-success-700)' }} className="tabular-nums">
                  {overDepreciated ? (
                    <span data-testid="fixed-asset-over-depreciated">{tx('eskirishQiymatdanKatta')}</span>
                  ) : line.fixedAssetId ? (
                    formatCurrencyIfAvailable(netBookValue, locale, line.currency, currency) ?? '—'
                  ) : (
                    '—'
                  )}
                </td>
                <RemoveCell isReadOnly={isReadOnly} onClick={() => onRemove(index)} />
              </tr>
            );
          })}
      </tbody>
    </table>
    </>
  );
}

/**
 * Adds an asset to the fixed-asset register from the opening-balance page
 * (there is no separate register screen yet) and puts it on the line.
 * Accumulated depreciation can be suggested by the straight-line method at
 * the opening date (B6, owner option c); the user may change it.
 */
function NewFixedAssetModal({
  openingDate,
  requestOptions,
  onClose,
  onCreated,
}: {
  openingDate: string;
  requestOptions: { token?: string; tenantId?: string; locale: Locale };
  onClose: () => void;
  onCreated: (asset: FixedAsset) => void;
}) {
  const tx = useTranslations('screens.openingBalancesPage');
  const [name, setName] = useState('');
  const [inventoryNumber, setInventoryNumber] = useState('');
  const [acquisitionDate, setAcquisitionDate] = useState('');
  const [initialCost, setInitialCost] = useState<number | ''>('');
  const [usefulLifeMonths, setUsefulLifeMonths] = useState('60');
  const [accumulatedDepreciation, setAccumulatedDepreciation] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);

  const suggestion = suggestedStraightLineDepreciation({
    cost: Number(initialCost),
    acquisitionDate,
    usefulLifeMonths: Number(usefulLifeMonths),
    asOf: openingDate,
  });
  const overDepreciated = Number(accumulatedDepreciation || 0) > Number(initialCost || 0);

  const label = (text: string) => (
    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 6 }}>{text}</label>
  );

  const submit = async () => {
    if (!name.trim() || !inventoryNumber.trim() || !(Number(initialCost) > 0)) {
      toast.error(tx('nomiInventarRaqamiVaQiymatini'));
      return;
    }
    if (overDepreciated) {
      toast.error(tx('eskirishQiymatdanKattaBolishiMumkin'));
      return;
    }
    setSaving(true);
    try {
      const asset = await apiFetch<FixedAsset>('/fixed-assets', {
        ...requestOptions,
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          inventoryNumber: inventoryNumber.trim(),
          acquisitionDate: acquisitionDate || undefined,
          initialCost: Number(initialCost),
          accumulatedDepreciation: Number(accumulatedDepreciation || 0),
          usefulLifeMonths: Number(usefulLifeMonths) > 0 ? Math.round(Number(usefulLifeMonths)) : undefined,
          depreciationMethod: 'STRAIGHT_LINE',
        }),
      });
      toast.success(tx('vositaReyestrgaQoshildi'));
      onCreated(asset);
    } catch (e) {
      toast.error(errorMessage(e) || (tx('vositaniYaratibBolmadi')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal icon={<Building2 size={20} />} isOpen title={tx('yangiAsosiyVosita2')} onClose={onClose}
      footer={
        <>
          <Button data-dialog-cancel variant="secondary" onClick={onClose}>
            {tx('bekorQilish')}
          </Button>
          <Button variant="primary" onClick={submit} disabled={saving}>
            {saving ? (tx('saqlanmoqda')) : tx('qoshish')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', padding: 'var(--space-1)' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          {label(tx('nomi'))}
          <Input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={tx('masalanLazerliKesishStanogi')} />
        </div>
        <div>
          {label(tx('inventarRaqami'))}
          <Input type="text" value={inventoryNumber} onChange={(e) => setInventoryNumber(e.target.value)} />
        </div>
        <div>
          {label(tx('olinganSana'))}
          <DatePicker value={acquisitionDate} onChange={setAcquisitionDate} />
        </div>
        <div>
          {label(tx('boshlangichQiymatUzs'))}
          <CurrencyInput value={initialCost} onChange={(v) => setInitialCost(v)} min={0} decimals={2} placeholder="0" style={field('100%', { textAlign: 'right' })} />
        </div>
        <div>
          {label(tx('foydalanishMuddatiOy'))}
          <QuantityInput
            unit={tx('oy')}
            value={usefulLifeMonths}
            onValueChange={setUsefulLifeMonths}
            decimals={0}
            aria-label={tx('foydalanishMuddati')}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          {label(tx('holatigaJamgarilganEskirishUzs', { openingDate: String(openingDate) }))}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <CurrencyInput
              value={accumulatedDepreciation}
              onChange={(v) => setAccumulatedDepreciation(v)}
              min={0}
              decimals={2}
              placeholder="0"
              style={field('100%', { textAlign: 'right', borderColor: overDepreciated ? 'var(--color-error-500)' : 'var(--color-border)' })}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={suggestion === null}
              onClick={() => suggestion !== null && setAccumulatedDepreciation(suggestion)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
              title={tx('chiziqliUsulQiymatFoydalanilganOylar')}
            >
              <Calculator size={14} />
              {tx('hisoblash')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ─── Capital & other ───────────────────────────────────────────────────────

function OtherTable({ lines, isReadOnly, onUpdate, onRemove }: SubledgerTableProps) {
  const tx = useTranslations('screens.openingBalancesPage');
  const filtered = linesWhere(lines, (l) => OTHER_CATEGORIES.has(String(l.category)));

  return (
    <table style={tableStyle}>
      <thead style={theadStyle}>
        <tr>
          <th style={th({ width: '240px' })}>{tx('nima')}</th>
          <th style={th({ minWidth: '220px' })}>{tx('tavsif')}</th>
          <th style={th({ minWidth: '180px', textAlign: 'right' })}>{tx('summaUzs')}</th>
          {!isReadOnly && <th style={th({ width: '50px' })}></th>}
        </tr>
      </thead>
      <tbody>
        {filtered.map(({ line, index }) => (
            <tr key={index} style={rowStyle}>
              <td style={td}>
                <Select
                  value={line.category ?? ''}
                  disabled={isReadOnly}
                  onChange={(value) => onUpdate(index, 'category', value)}
                  style={{ width: '100%' }}
                  options={[
                    { value: 'EQUITY', label: tx('ustavKapitali') },
                    { value: 'OTHER_ASSET', label: tx('kompaniyadaBorBoshqaNarsa'), description: tx('masalanSoliqOrtiqchaTolovi') },
                    { value: 'OTHER_LIABILITY', label: tx('kompaniyaningBoshqaQarzi'), description: tx('masalanTolanmaganIshHaqiYoki') },
                  ]}
                />
              </td>
              <td style={td}>
                <NotesInput
                  line={line}
                  index={index}
                  isReadOnly={isReadOnly}
                  onUpdate={onUpdate}
                  placeholder={tx('masalanSoliqOrtiqchaTolovi2')}
                />
              </td>
              <td style={{ ...td, textAlign: 'right' }}>
                <CurrencyInput
                  value={line.amount || ''}
                  disabled={isReadOnly}
                  onChange={(value) => onUpdate(index, 'amount', value)}
                  min={0}
                  decimals={2}
                  placeholder="0"
                  className="tabular-nums"
                  style={field('180px', { fontWeight: 600, textAlign: 'right' })}
                />
              </td>
              <RemoveCell isReadOnly={isReadOnly} onClick={() => onRemove(index)} />
            </tr>
          ))}
      </tbody>
    </table>
  );
}
