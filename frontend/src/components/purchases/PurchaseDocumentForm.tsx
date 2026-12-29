'use client';

import { QuantityInput } from '@/components/ui/QuantityInput';
import { useState, useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { readRemembered, remember } from '@/lib/usePersistentState';
import { useDocumentShortcuts } from '@/lib/useDocumentShortcuts';
import { DocChecklist, linesKeyDown } from '@/components/ui/DocChecklist';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { useTranslations } from 'next-intl';
import { useLocale } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiDownload, apiFetch } from '@/lib/api';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select, SelectOption } from '@/components/ui/Select';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatCurrency, formatDate, formatNumber, CURRENCY_OPTIONS, LEDGER_CURRENCY, type SupportedCurrency } from '@/lib/utils';
import { documentUnitPriceFromProductCost } from '@/lib/inventory-cost';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  RotateCcw,
  Printer,
  CreditCard,
  Receipt,
  ChevronDown,
  ChevronUp,
  Barcode,
  Search,
  AlertCircle,
  AlertTriangle,
  Pencil,
  PackagePlus,
  FileSpreadsheet,
  Download,
  ExternalLink,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { PurchaseReceipt, type BatchConsumerType, type PurchaseReceiptDependencies } from '@shared/types';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { PayPurchaseModal } from './PayPurchaseModal';
import { CreateReturnModal } from './CreateReturnModal';
import { CreateCounterpartyDrawer } from '@/components/counterparties/CreateCounterpartyDrawer';
import { CreateProductDrawer } from '@/components/products/CreateProductDrawer';
import { isPurchasable } from '@/lib/product-types';
import { CreateWarehouseDrawer } from '@/components/warehouses/CreateWarehouseDrawer';
import { localIsoDate } from '@/lib/date-range';

interface CounterpartyOption {
  id: string;
  name: string;
  type: string;
  balancesByCurrency?: Array<{ currency: string; customerDebt: number; supplierDebt: number; netBalance: number }>;
  inn?: string;
}

interface WarehouseOption {
  id: string;
  name: string | Record<string, string>;
}

interface ProductOption {
  id: string;
  name: string | Record<string, string>;
  sku: string;
  barcode?: string;
  costPrice: number;
  costPriceCurrency?: SupportedCurrency;
  costPriceExchangeRate?: number;
  unitOfMeasure?: string;
  type?: string;
}

interface ItemRow {
  productId: string;
  quantity: number;
  unitPrice: number;
  /** Discount percentage (0–100). Converted to currency amount for the API. */
  discount: number;
  vatRate: number;
}

const clampPercent = (val: number) => Math.max(0, Math.min(100, Number.isFinite(val) ? val : 0));
const percentToAmount = (subtotal: number, percent: number) =>
  Math.round(((subtotal * clampPercent(percent)) / 100) * 100) / 100;
const amountToPercent = (subtotal: number, amount: number) =>
  subtotal > 0 && amount > 0 ? Math.round((amount / subtotal) * 10000) / 100 : 0;

interface PurchaseDocumentFormProps {
  initialData?: PurchaseReceipt | null;
  mode: 'create' | 'edit';
}

export function PurchaseDocumentForm({ initialData, mode }: PurchaseDocumentFormProps) {
  const tx = useTranslations('screens.PurchaseDocumentForm');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const tf = useTranslations('rd.docForm');
  const { token, company } = useAuth();
  const router = useRouter();
  const confirm = useConfirm();
  const searchParams = useSearchParams();
  const isEditRequested = searchParams?.get('edit') === 'true';

  // Dropdowns state
  const [counterparties, setCounterparties] = useState<CounterpartyOption[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);

  // Document Form State
  const [receiptId, setReceiptId] = useState<string | null>(initialData?.id || null);
  const [docNumber, setDocNumber] = useState<string>(initialData?.docNumber || '');
  const [docStatus, setDocStatus] = useState<string>(initialData?.status || 'DRAFT');
  const [paymentStatus, setPaymentStatus] = useState<string>(initialData?.paymentStatus || 'UNPAID');

  const [counterpartyId, setCounterpartyId] = useState(initialData?.counterpartyId || '');
  const [warehouseId, setWarehouseId] = useState(initialData?.warehouseId || '');
  const [docDate, setDocDate] = useState(
    initialData?.docDate ? initialData.docDate.slice(0, 10) : localIsoDate(new Date())
  );
  const [currency, setCurrency] = useState(initialData?.currency || '');
  const [exchangeRate, setExchangeRate] = useState(Number(initialData?.exchangeRate) || 1);
  const [contractNumber, setContractNumber] = useState(initialData?.contractNumber || '');
  const [contractDate, setContractDate] = useState(
    initialData?.contractDate ? initialData.contractDate.slice(0, 10) : ''
  );
  const [comment, setComment] = useState(initialData?.comment || '');

  // GTD fields
  const [showGtd, setShowGtd] = useState(
    Boolean(initialData?.gtdNumber || initialData?.customsPost || initialData?.gtdDate)
  );
  const [gtdNumber, setGtdNumber] = useState(initialData?.gtdNumber || '');
  const [gtdDate, setGtdDate] = useState(initialData?.gtdDate ? initialData.gtdDate.slice(0, 10) : '');
  const [customsPost, setCustomsPost] = useState(initialData?.customsPost || '');

  // Items
  const [items, setItems] = useState<ItemRow[]>(
    initialData?.items && initialData.items.length > 0
      ? initialData.items.map((i) => {
          const qty = Number(i.quantity);
          const price = Number(i.unitPrice);
          return {
            productId: i.productId,
            quantity: qty,
            unitPrice: price,
            discount: amountToPercent(qty * price, Number(i.discount) || 0),
            vatRate: Number(i.vatRate) || 0,
          };
        })
      : [{ productId: '', quantity: 1, unitPrice: 0, discount: 0, vatRate: 0 }]
  );

  // Barcode input
  const [barcodeSearch, setBarcodeSearch] = useState('');

  // Execution states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Action Modals (for POSTED docs)
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [isReturnOpen, setIsReturnOpen] = useState(false);
  const [currentReceiptData, setCurrentReceiptData] = useState<PurchaseReceipt | null>(initialData || null);
  const [dependencies, setDependencies] = useState<PurchaseReceiptDependencies | null>(null);
  const [metaDirty, setMetaDirty] = useState(false);
  const [metaSaving, setMetaSaving] = useState(false);

  // Quick Add Drawers (for DRAFT creation)
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false);
  const [isQuickWarehouseOpen, setIsQuickWarehouseOpen] = useState(false);
  const [isQuickProductOpen, setIsQuickProductOpen] = useState(false);
  const [quickProductType, setQuickProductType] = useState<'PRODUCT' | 'RAW_MATERIAL' | 'SERVICE'>('PRODUCT');
  const [isCreateDropdownOpen, setIsCreateDropdownOpen] = useState(false);
  const [quickProductSearch, setQuickProductSearch] = useState('');
  const [activeRowIndexForNewProduct, setActiveRowIndexForNewProduct] = useState<number | null>(null);

  const isReadOnly = docStatus === 'POSTED' || docStatus === 'CANCELLED';
  const isMetaReadOnly = docStatus === 'CANCELLED';
  const markMetaDirty = () => {
    if (docStatus === 'POSTED') {
      setMetaDirty(true);
    } else {
      markDirty();
    }
  };

  const fetchDependencies = async (id: string) => {
    if (!token || !company) return;
    try {
      const deps = await apiFetch<PurchaseReceiptDependencies>(`/purchases/receipts/${id}/dependencies`, {
        token,
        tenantId: company.id,
        locale,
      });
      setDependencies(deps);
    } catch {
      // Non-blocking: unpost still validates on the server
    }
  };

  useEffect(() => {
    if (docStatus !== 'POSTED' || !receiptId || !token || !company) return;
    let cancelled = false;
    apiFetch<PurchaseReceiptDependencies>(`/purchases/receipts/${receiptId}/dependencies`, {
      token,
      tenantId: company.id,
      locale,
    })
      .then((deps) => {
        if (!cancelled) setDependencies(deps);
      })
      .catch(() => {
        // Non-blocking: unpost still validates on the server
      });
    return () => {
      cancelled = true;
    };
  }, [docStatus, receiptId, token, company, locale]);

  const activeDependencies = docStatus === 'POSTED' && receiptId ? dependencies : null;

  const consumerTypeLabel = (type: BatchConsumerType, consumerDocType?: string | null) => {
    switch (type) {
      case 'SALES_INVOICE':
        return tx('bogliqHujjatSotuv');
      case 'PRODUCTION':
        return tx('bogliqHujjatIshlabChiqarish');
      case 'STOCK_TRANSFER':
        return tx('bogliqHujjatKochirish');
      case 'INVENTORY_DOCUMENT':
        return consumerDocType === 'STOCKTAKING'
          ? tx('bogliqHujjatInventarizatsiya')
          : tx('bogliqHujjatOmborChiqimi');
      case 'PURCHASE_RETURN':
        return tx('bogliqHujjatQaytarish');
      default:
        return tx('bogliqHujjatBoshqa');
    }
  };

  const handleSaveMetadata = async () => {
    if (!receiptId || !token || !company) return;
    setMetaSaving(true);
    setError(null);
    try {
      const updated = await apiFetch<PurchaseReceipt>(`/purchases/receipts/${receiptId}/metadata`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          contractNumber,
          contractDate,
          comment,
          gtdNumber,
          gtdDate,
          customsPost,
        }),
      });
      if (updated) {
        setCurrentReceiptData(updated);
      }
      setMetaDirty(false);
      toast.success(tx('rekvizitlarSaqlandi'));
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      setError(errMsg || tx('hujjatniSaqlashdaXatolikYuzBerdi'));
    } finally {
      setMetaSaving(false);
    }
  };
  /** Set on the first save/post attempt: missing required fields are then marked next to the field. */
  const [attempted, setAttempted] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  // Bring a new error into view: the save buttons are in the sticky header, the message may be off-screen.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);

  // Mark form as dirty on modification
  const markDirty = () => {
    if (!isDirty) setIsDirty(true);
  };

  const handleSupplierAdded = (newSupplier: { id: string; name: string; type: string; balancesByCurrency?: CounterpartyOption['balancesByCurrency'] }) => {
    markDirty();
    setCounterparties((prev) => [newSupplier, ...prev]);
    setCounterpartyId(newSupplier.id);
  };

  const handleWarehouseAdded = (newWarehouse: { id: string; name: string | Record<string, string> }) => {
    markDirty();
    setWarehouses((prev) => [newWarehouse, ...prev]);
    setWarehouseId(newWarehouse.id);
  };

  const handleProductAdded = (
    newProduct: {
      id: string;
      name: Record<string, string> | string;
      sku: string;
      barcode?: string;
      costPrice: number;
      costPriceCurrency?: SupportedCurrency;
      costPriceExchangeRate?: number;
      salePrice?: number;
      unitOfMeasure?: string;
    },
    initialQuantity?: number
  ) => {
    markDirty();
    setProducts((prev) => [newProduct, ...prev]);

    const qty = Number(initialQuantity) || 1;
    const price = documentUnitPriceFromProductCost(newProduct, currency, Number(exchangeRate));

    if (activeRowIndexForNewProduct !== null && items[activeRowIndexForNewProduct]) {
      const targetIdx = activeRowIndexForNewProduct;
      handleItemChange(targetIdx, 'productId', newProduct.id);
      handleItemChange(targetIdx, 'quantity', qty);
      if (price > 0) {
        handleItemChange(targetIdx, 'unitPrice', price);
      }
      setActiveRowIndexForNewProduct(null);
    } else {
      const emptyIndex = items.findIndex((i) => !i.productId);
      if (emptyIndex !== -1) {
        handleItemChange(emptyIndex, 'productId', newProduct.id);
        handleItemChange(emptyIndex, 'quantity', qty);
        if (price > 0) {
          handleItemChange(emptyIndex, 'unitPrice', price);
        }
      } else {
        setItems((prev) => [
          ...prev,
          {
            productId: newProduct.id,
            quantity: qty,
            unitPrice: price,
            discount: 0,
            vatRate: 0,
          },
        ]);
      }
    }
    setQuickProductSearch('');
  };

  // Fetch reference lists (Suppliers, Warehouses, Products)
  useEffect(() => {
    if (!token || !company) return;

    Promise.all([
      apiFetch<CounterpartyOption[]>('/sales/counterparties', { token: token || undefined, tenantId: company.id, locale }),
      apiFetch<WarehouseOption[]>('/tenants/warehouses', { token: token || undefined, tenantId: company.id, locale }),
      apiFetch<ProductOption[]>('/inventory/products', { token: token || undefined, tenantId: company.id, locale }),
    ])
      .then(([suppliersRes, warehousesRes, productsRes]) => {
        const suppliers = (suppliersRes || []).filter((c) => c.type === 'SUPPLIER' || c.type === 'BOTH');
        setCounterparties(suppliers);
        // The supplier is always chosen by the user: a silent default books the debt to the wrong supplier.

        setWarehouses(warehousesRes || []);
        if (warehousesRes && warehousesRes.length > 0 && !warehouseId && !initialData) {
          // Last warehouse used for a receipt on this browser, else the first one.
          const last = readRemembered<string>('purchases.warehouseId', '');
          setWarehouseId(warehousesRes.some((w) => w.id === last) ? last : warehousesRes[0].id);
        }

        // TZ "Ishlab chiqarish" 7: a finished product is never bought.
        setProducts((productsRes || []).filter(isPurchasable));
      })
      .catch((err) => console.error('Data load error:', err));
  }, [token, company, locale, counterpartyId, warehouseId, initialData]);


  const getProductName = (name: Record<string, string> | string | null | undefined) => {
    if (!name) return '—';
    if (typeof name === 'string') return name;
    return name[locale] || name.ru || name.uz || Object.values(name)[0] || '—';
  };

  // Add Item Row
  const handleAddItem = () => {
    markDirty();
    setItems((prev) => [
      ...prev,
      { productId: '', quantity: 1, unitPrice: 0, discount: 0, vatRate: 0 },
    ]);
  };

  // Remove Item Row
  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    markDirty();
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Item field change
  const handleItemChange = (index: number, field: keyof ItemRow, value: string | number) => {
    markDirty();
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };

      if (field === 'productId') {
        const p = products.find((prod) => prod.id === value);
        if (p) {
          next[index].unitPrice = documentUnitPriceFromProductCost(p, currency, Number(exchangeRate));
        }
      }
      return next;
    });
  };

  // Barcode / SKU Add Product with auto-increment and quick-add fallback
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeSearch.trim()) return;

    const term = barcodeSearch.trim().toLowerCase();
    const matched = products.find(
      (p) =>
        (p.sku && p.sku.toLowerCase() === term) ||
        (p.barcode && p.barcode.toLowerCase() === term) ||
        getProductName(p.name).toLowerCase().includes(term)
    );

    if (matched) {
      markDirty();
      // Check if product already exists in item list to increment quantity
      const existingIdx = items.findIndex((i) => i.productId === matched.id);
      if (existingIdx !== -1) {
        handleItemChange(existingIdx, 'quantity', items[existingIdx].quantity + 1);
      } else {
        const emptyIndex = items.findIndex((i) => !i.productId);
        if (emptyIndex !== -1) {
          handleItemChange(emptyIndex, 'productId', matched.id);
        } else {
          setItems((prev) => [
            ...prev,
            {
              productId: matched.id,
              quantity: 1,
              unitPrice: documentUnitPriceFromProductCost(matched, currency, Number(exchangeRate)),
              discount: 0,
              vatRate: 0,
            },
          ]);
        }
      }
      setBarcodeSearch('');
    } else {
      setQuickProductSearch(barcodeSearch.trim());
      setIsQuickProductOpen(true);
    }
  };

  // Calculations
  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let vatTotal = 0;

    items.forEach((item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const discPct = clampPercent(Number(item.discount) || 0);
      const vatR = clampPercent(Number(item.vatRate) || 0);

      const lineSubtotal = qty * price;
      const lineDiscount = percentToAmount(lineSubtotal, discPct);
      const lineAfterDiscount = Math.max(0, lineSubtotal - lineDiscount);
      const lineVat = (lineAfterDiscount * vatR) / 100;

      subtotal += lineSubtotal;
      discountTotal += lineDiscount;
      vatTotal += lineVat;
    });

    const grandTotal = Math.max(0, subtotal - discountTotal) + vatTotal;
    return { subtotal, discount: discountTotal, vat: vatTotal, grandTotal };
  }, [items]);

  // Save Document API call
  const saveDocument = async (): Promise<PurchaseReceipt | null> => {
    if (!token || !company) return null;
    setAttempted(true);
    if (!counterpartyId) {
      setError(tx('kontragentniTanlang'));
      return null;
    }
    if (!warehouseId) {
      setError(tx('omborniTanlang'));
      return null;
    }
    if (!currency) {
      setError(tx('valyutaniTanlang'));
      return null;
    }

    if (currency !== LEDGER_CURRENCY) {
      const rateNum = Number(exchangeRate);
      if (!exchangeRate || isNaN(rateNum) || rateNum <= 0) {
        setError(tx('valyutaKursi0DanKatta'));
        return null;
      }
    }

    if (items.some((i) => !i.productId || Number(i.quantity) <= 0 || isNaN(Number(i.quantity)))) {
      setError(
        tx('barchaQatorlardaNomenklaturaTanlanishiVa')
      );
      return null;
    }

    if (items.some((i) => Number(i.unitPrice) < 0 || isNaN(Number(i.unitPrice)))) {
      setError(
        tx('tovarNarxiManfiyBolishiMumkin')
      );
      return null;
    }

    setLoading(true);
    setError(null);

    const payload = {
      counterpartyId,
      warehouseId,
      docDate,
      currency,
      exchangeRate: currency === LEDGER_CURRENCY ? 1 : Number(exchangeRate),
      contractNumber: contractNumber || undefined,
      contractDate: contractDate || undefined,
      comment: comment || undefined,
      gtdNumber: gtdNumber || undefined,
      gtdDate: gtdDate || undefined,
      customsPost: customsPost || undefined,
      items: items.map((i) => {
        const qty = Number(i.quantity);
        const unitPrice = Number(i.unitPrice);
        return {
          productId: i.productId,
          quantity: qty,
          unitPrice,
          discount: percentToAmount(qty * unitPrice, Number(i.discount) || 0),
          vatRate: clampPercent(Number(i.vatRate) || 0),
        };
      }),
    };

    try {
      let saved: PurchaseReceipt;
      if (receiptId) {
        // Update existing receipt
        saved = await apiFetch<PurchaseReceipt>(`/purchases/receipts/${receiptId}`, {
          method: 'PUT',
          token: token || undefined,
          tenantId: company.id,
          locale,
          body: JSON.stringify(payload),
        });
      } else {
        // Create new receipt
        saved = await apiFetch<PurchaseReceipt>('/purchases/receipts', {
          method: 'POST',
          token: token || undefined,
          tenantId: company.id,
          locale,
          body: JSON.stringify(payload),
        });
      }

      if (saved && saved.id) {
        setReceiptId(saved.id);
        setDocNumber(saved.docNumber);
        setCurrentReceiptData(saved);
        setIsDirty(false);
      }
      return saved;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      setError(errMsg || (tx('hujjatniSaqlashdaXatolikYuzBerdi')));
      return null;
    } finally {
      setLoading(false);
    }
  };

  // Action Handler: Save Draft
  const handleSaveDraft = async () => {
    const saved = await saveDocument();
    if (saved && mode === 'create') {
      router.push(`/purchases/${saved.id}`);
    }
  };

  // Action Handler: Post Document
  const handlePost = async (andClose: boolean) => {
    const saved = await saveDocument();
    if (!saved) return;

    setLoading(true);
    setError(null);
    try {
      const posted = await apiFetch<PurchaseReceipt>(`/purchases/receipts/${saved.id}/post`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id ? company.id : undefined,
        locale,
      });

      setDocStatus('POSTED');
      if (posted) setCurrentReceiptData(posted);
      setIsDirty(false);

      if (andClose) {
        router.push('/purchases');
      } else {
        router.push(`/purchases/${saved.id}`);
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      setError(errMsg || (tx('hujjatniTasdiqlashdaXatolikYuzBerdi')));
    } finally {
      setLoading(false);
    }
  };

  // Action Handler: Unpost Document
  const handleUnpost = async () => {
    if (!receiptId || !token || !company) return;

    setLoading(true);
    setError(null);
    try {
      const unposted = await apiFetch<PurchaseReceipt>(`/purchases/receipts/${receiptId}/unpost`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company.id,
        locale,
      });

      setDocStatus('DRAFT');
      if (unposted) setCurrentReceiptData(unposted);
      setDependencies(null);
      setIsDirty(false);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      setError(errMsg || (tx('tasdiqniBekorQilishdaXatolikYuz')));
      if (receiptId) void fetchDependencies(receiptId);
    } finally {
      setLoading(false);
    }
  };

  // Action Handler: Unpost to enable full editing
  const handleUnpostToEdit = async () => {
    if (!receiptId || !token || !company) return;
    const confirmed = await confirm({
      title: tx('tasdiqniBekorQilish'),
      description: tx('hujjatniTahrirlashUchunUningTasdiqlanish'),
      variant: 'warning',
      confirmText: tx('davomEtish'),
      cancelText: tx('bekorQilish'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      const unposted = await apiFetch<PurchaseReceipt>(`/purchases/receipts/${receiptId}/unpost`, {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
      });

      setDocStatus('DRAFT');
      if (unposted) setCurrentReceiptData(unposted);
      setDependencies(null);
      setMetaDirty(false);
      setIsDirty(true);
      toast.success(tx('hujjatQoralamagaQaytarildi'));
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      const finalMsg = errMsg || (tx('tasdiqniBekorQilishdaXatolikYuz'));
      setError(finalMsg);
      toast.error(finalMsg);
      if (receiptId) void fetchDependencies(receiptId);
    } finally {
      setLoading(false);
    }
  };

  // Action Handler: Delete Receipt (Draft, Cancelled, or Posted with unpost)
  const handleDeleteReceipt = async () => {
    if (!receiptId || !token || !company || mode !== 'edit') return;
    const confirmed = await confirm({
      title: tx('hujjatniOchirish'),
      description:
        docStatus === 'POSTED'
          ? tx('hujjatTasdiqlanganOtkazilganOchirishOmbo')
          : tx('ushbuHujjatniOchirishgaIshonchingizKomil'),
      variant: 'danger',
      confirmText: tx('ochirish'),
      cancelText: tx('bekorQilish'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      if (docStatus === 'POSTED') {
        await apiFetch(`/purchases/receipts/${receiptId}/unpost`, {
          method: 'POST',
          token,
          tenantId: company.id,
          locale,
        });
      }
      await apiFetch(`/purchases/receipts/${receiptId}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      setIsDirty(false);
      toast.success(tx('hujjatMuvaffaqiyatliOchirildi'));
      router.push('/purchases');
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      const finalMsg = errMsg || (tx('hujjatniOchirishdaXatolik'));
      setError(finalMsg);
      toast.error(finalMsg);
      if (receiptId) void fetchDependencies(receiptId);
    } finally {
      setLoading(false);
    }
  };

  // ?edit=true (the list's "Edit" on a posted document): offer to unpost once, when the document has loaded.
  const editPromptShown = useRef(false);
  const promptUnpostToEdit = useEffectEvent(() => {
    void handleUnpostToEdit();
  });
  useEffect(() => {
    if (editPromptShown.current || !isEditRequested || docStatus !== 'POSTED' || !receiptId || loading) return;
    editPromptShown.current = true;
    promptUnpostToEdit();
  }, [isEditRequested, docStatus, receiptId, loading]);

  // Back navigation guard
  const handleBackNavigation = async () => {
    if (isDirty || metaDirty) {
      const confirmed = await confirm({
        title: tx('saqlanmaganOzgarishlar'),
        description: tx('sizdaSaqlanmaganOzgarishlarBorHaqiqatan'),
        variant: 'warning',
        confirmText: tx('chiqish'),
        cancelText: tx('qolish'),
      });
      if (!confirmed) return;
    }
    setIsDirty(false);
    setMetaDirty(false);
    router.push('/purchases');
  };

  // Intercept internal link clicks when isDirty to show custom modal instead of losing changes
  useEffect(() => {
    if (!isDirty) return;

    const handleAnchorClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('a');
      if (target && target.href && !target.href.startsWith('javascript:')) {
        try {
          const url = new URL(target.href, window.location.origin);
          if (url.origin === window.location.origin && url.pathname !== window.location.pathname) {
            e.preventDefault();
            e.stopPropagation();
            confirm({
              title: tx('saqlanmaganOzgarishlar'),
              description: tx('sizdaSaqlanmaganOzgarishlarBorHaqiqatan'),
              variant: 'warning',
              confirmText: tx('chiqish'),
              cancelText: tx('qolish'),
            }).then((confirmed) => {
              if (confirmed) {
                setIsDirty(false);
                router.push(url.pathname + url.search);
              }
            });
          }
        } catch {
          // ignore invalid URLs
        }
      }
    };

    document.addEventListener('click', handleAnchorClick, true);
    return () => document.removeEventListener('click', handleAnchorClick, true);
  }, [isDirty, tx, confirm, router]);

  const supplierOptions: SelectOption[] = counterparties.map((c) => ({
    value: c.id,
    label: c.name,
  }));

  const warehouseOptions: SelectOption[] = warehouses.map((w) => ({
    value: w.id,
    label: getProductName(w.name),
  }));



  const getNomenclatureBadge = (type?: string) => {
    if (type === 'RAW_MATERIAL') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: '10px',
            fontWeight: 600,
            padding: '1px 6px',
            borderRadius: '4px',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            color: 'var(--color-success-700)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            lineHeight: '14px',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {tx('xomashyo')}
        </span>
      );
    }
    if (type === 'SERVICE') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: '10px',
            fontWeight: 600,
            padding: '1px 6px',
            borderRadius: '4px',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            color: 'var(--color-warning-700)',
            border: '1px solid rgba(245, 158, 11, 0.3)',
            lineHeight: '14px',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {tx('xizmat')}
        </span>
      );
    }
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          fontSize: '10px',
          fontWeight: 600,
          padding: '1px 6px',
          borderRadius: '4px',
          backgroundColor: 'rgba(59, 130, 246, 0.12)',
          color: 'var(--color-info-700)',
          border: '1px solid rgba(59, 130, 246, 0.3)',
          lineHeight: '14px',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        {tx('tovar')}
      </span>
    );
  };

  const productOptions: SelectOption[] = products.map((p) => ({
    value: p.id,
    label: `${getProductName(p.name)} ${p.sku ? `(${p.sku})` : ''}`,
    icon: getNomenclatureBadge(p.type),
  }));

  const getDocStatusBadge = (st: string) => {
    switch (st) {
      case 'DRAFT':
        return <Badge variant="warning">{tx('qoralama')}</Badge>;
      case 'POSTED':
        return <Badge variant="success">{tx('tasdiqlangan')}</Badge>;
      case 'CANCELLED':
        return <Badge variant="error">{tx('bekorQilingan')}</Badge>;
      default:
        return <Badge variant="neutral">{st}</Badge>;
    }
  };

  const getPaymentBadge = (pst: string) => {
    switch (pst) {
      case 'UNPAID':
        return <Badge variant="error">{tx('tolanmagan')}</Badge>;
      case 'PARTIALLY_PAID':
        return <Badge variant="warning">{tx('qismanTolangan')}</Badge>;
      case 'PAID':
        return <Badge variant="success">{tx('toliqTolangan')}</Badge>;
      default:
        return null;
    }
  };

  // Ctrl+S saves the draft, Ctrl+Enter posts and closes (only while the document is editable).
  useDocumentShortcuts({ enabled: !isReadOnly && !loading, onSave: handleSaveDraft, onPost: () => handlePost(true) });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', paddingBottom: 'var(--space-12)' }}>
      {/* Sticky Top Header & Toolbar */}
      <div
        style={{
          position: 'sticky',
          top: 'var(--header-height)',
          zIndex: 15,
          backgroundColor: 'var(--color-bg-primary)',
          padding: 'var(--space-4) 0',
          borderBottom: '1px solid var(--color-border-light)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-4)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap', minWidth: 0 }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBackNavigation}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <ArrowLeft size={18} /> {tx('xaridlarRoyxatiga')}
          </Button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2) var(--space-3)', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
                {mode === 'create' && !docNumber
                  ? tx('yangiXaridHujjati')
                  : `${tx('xaridHujjati')} ${docNumber}`}
              </h1>
              {getDocStatusBadge(docStatus)}
              {getPaymentBadge(paymentStatus)}
            </div>
            {currency && totals.grandTotal > 0 && (
              <div className="doc-live-total" aria-live="polite">
                {tx('jami')}: <strong className="tabular-nums">{formatCurrency(totals.grandTotal, locale, currency)}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Action Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {mode === 'create' && !receiptId && (
            <Link
              href="/purchases/import"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text-primary)',
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--font-medium)',
                textDecoration: 'none',
              }}
            >
              <FileSpreadsheet size={16} aria-hidden /> {locale === 'ru' ? 'Импорт из Excel' : 'Excel dan kirim'}
            </Link>
          )}
          {currentReceiptData?.sourceFileName && receiptId && (
            <Button
              variant="secondary"
              onClick={async () => {
                if (!token || !company) return;
                try {
                  const blob = await apiDownload(`/purchases/receipts/${receiptId}/source-file`, {
                    token,
                    tenantId: company.id,
                    locale,
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = currentReceiptData.sourceFileName || 'source.xlsx';
                  a.click();
                  URL.revokeObjectURL(url);
                } catch {
                  toast.error(locale === 'ru' ? 'Не удалось скачать исходный файл' : 'Asl faylni yuklab bo‘lmadi');
                }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Download size={16} aria-hidden /> {currentReceiptData.sourceFileName}
            </Button>
          )}
          {!isReadOnly && (
            <>
              {mode === 'edit' && receiptId && (
                <Button
                  variant="danger-ghost"
                  onClick={handleDeleteReceipt}
                  disabled={loading}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Trash2 size={16} aria-hidden /> {tx('qoralamaniOchirish')}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={handleSaveDraft}
                loading={loading}
                title="Ctrl+S"
                aria-keyshortcuts="Control+S"
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                {!loading && <Save size={16} aria-hidden />} {tx('qoralamaSaqlash')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => handlePost(false)}
                disabled={loading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <CheckCircle2 size={16} aria-hidden /> {tx('tasdiqlash')}
              </Button>
              <Button
                onClick={() => handlePost(true)}
                loading={loading}
                loadingText={tx('saqlanmoqda')}
                title="Ctrl+Enter"
                aria-keyshortcuts="Control+Enter"
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                {!loading && <CheckCircle2 size={16} aria-hidden />} {tx('tasdiqlashVaYopish')}
              </Button>
            </>
          )}

          {docStatus === 'CANCELLED' && mode === 'edit' && receiptId && (
            <Button
              variant="danger"
              onClick={handleDeleteReceipt}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Trash2 size={16} /> {tx('hujjatniOchirish2')}
            </Button>
          )}

          {docStatus === 'POSTED' && (
            <>
              {/* Rare and risky actions behind one menu; the everyday ones stay visible. */}
              <ActionsMenu
                label={tIn('boshqa_amallar')}
                actions={[
                  { label: tx('tahrirlash'), onSelect: handleUnpostToEdit },
                  { label: tx('tasdiqniBekorQilish2'), onSelect: handleUnpost },
                  { label: tx('ochirish'), onSelect: handleDeleteReceipt, danger: true },
                ]}
              />
              {paymentStatus !== 'PAID' && (
                <Button onClick={() => setIsPayOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CreditCard size={16} aria-hidden /> {tx('yetkazibBeruvchigaTolash')}
                </Button>
              )}

              <Button
                variant="secondary"
                // ADR 0008: a posted receipt's cost changes only through an
                // Additional Expense document (own currency and rate).
                onClick={() => router.push(`/purchases/expenses/new?receiptId=${currentReceiptData?.id ?? receiptId}`)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Receipt size={16} /> {tx('qoshimchaXarajat')}
              </Button>

              <Button
                variant="secondary"
                onClick={() => setIsReturnOpen(true)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <RotateCcw size={16} /> {tx('qaytarish')}
              </Button>

            </>
          )}

          <Button
            variant="ghost"
            onClick={() => window.print()}
            className="app-header-hide-sm"
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Printer size={16} /> {tx('chopEtish')}
          </Button>
        </div>
      </div>

      {/* Posted Document Locked Banner */}
      {docStatus === 'POSTED' && (
        <Card style={{ padding: 'var(--space-3) var(--space-4)', backgroundColor: 'rgba(245, 158, 11, 0.08)', borderColor: 'var(--color-warning-500)', color: 'var(--color-warning-700)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertTriangle size={20} color="var(--color-warning-700)" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                  {tx('hujjatTasdiqlanganVaOzgarishlardanQulfla')}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {activeDependencies?.hasUsedBatches
                    ? tx('ishlatilganPartiyalarIzoh')
                    : tx('tovarMiqdorNarxYokiYetkazib')}
                </div>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleUnpostToEdit}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Pencil size={14} /> {tx('tahrirlashgaRuxsatBerish')}
            </Button>
          </div>

          {activeDependencies?.hasUsedBatches && (
            <div
              style={{
                borderTop: '1px solid rgba(245, 158, 11, 0.25)',
                paddingTop: 'var(--space-3)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-warning-700)' }}>
                {tx('ishlatilganPartiyalarSarlavha')} ({activeDependencies.usedItems.map((item) => {
                  const name = typeof item.productName === 'string'
                    ? item.productName
                    : item.productName?.[locale] || item.productName?.uz || item.productName?.ru || item.productId;
                  return `${name}: ${formatNumber(item.usedQuantity)}`;
                }).join(', ')}):
              </div>
              {activeDependencies.consumers.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {activeDependencies.consumers.map((consumer, idx) => {
                    const prodName = typeof consumer.productName === 'string'
                      ? consumer.productName
                      : consumer.productName?.[locale] || consumer.productName?.uz || consumer.productName?.ru || consumer.productId;
                    return (
                      <div
                        key={`${consumer.type}-${consumer.documentId ?? idx}-${consumer.productId}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px',
                          padding: '6px 10px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--color-bg-surface)',
                          border: '1px solid var(--color-border-light)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-text-primary)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <Badge variant="neutral">{consumerTypeLabel(consumer.type, consumer.docType)}</Badge>
                          <strong className="tabular-nums">{consumer.documentNumber || '—'}</strong>
                          {consumer.documentDate && (
                            <span style={{ color: 'var(--color-text-tertiary)' }}>
                              {formatDate(consumer.documentDate, locale)}
                            </span>
                          )}
                          <span style={{ color: 'var(--color-text-secondary)' }}>
                            {prodName} — <strong className="tabular-nums">{formatNumber(consumer.quantity)}</strong>
                          </span>
                        </div>
                        {consumer.href && (
                          <Link
                            href={consumer.href}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              color: 'var(--color-primary-600)',
                              fontWeight: 500,
                              textDecoration: 'none',
                            }}
                          >
                            {tx('hujjatniOchish')} <ExternalLink size={12} aria-hidden />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Error notification banner */}
      {error && (
        <div ref={errorRef} role="alert" tabIndex={-1} className="doc-banner is-error">
          <AlertCircle size={20} aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="doc-layout">
      <div className="doc-main">
      {/* Document Primary Metadata Form Card */}
      <Card style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
          {tx('asosiyMalumotlar')}
        </h3>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
          {/* Supplier / Counterparty */}
          <div style={{ minWidth: '200px', flex: '2 1 220px' }}>
            <Select
              label={tx('kontragent')}
              options={supplierOptions}
              value={counterpartyId}
              onChange={(val) => { markDirty(); setCounterpartyId(val); }}
              placeholder={tx('kontragentniTanlang')}
              error={attempted && !counterpartyId ? (tx('yetkazibBeruvchiniTanlangQarzShunga')) : undefined}
              disabled={isReadOnly}
              onCreateNew={!isReadOnly ? () => setIsQuickSupplierOpen(true) : undefined}
              createNewLabel={tx('kontragentQoshish')}
            />
            {(() => {
              const selectedSupplier = counterparties.find((c) => c.id === counterpartyId);
              if (!selectedSupplier) return null;
              const balance = selectedSupplier.balancesByCurrency?.find((item) => item.currency === currency);
              const payable = Number(balance?.supplierDebt || 0);
              const receivable = Number(balance?.customerDebt || 0);
              const showReceivable = selectedSupplier.type === 'BOTH' || receivable !== 0;
              return (
                <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: 'var(--text-xs)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ color: 'var(--color-text-tertiary)' }}>{tx('bizQarz')}</span>
                    <span
                      style={{
                        fontWeight: 600,
                        color: payable > 0 ? 'var(--color-error-700)' : payable < 0 ? 'var(--color-info-700)' : 'var(--color-text-secondary)',
                      }}
                    >
                      {currency ? `${payable < 0 ? tx('avans') : ''}${formatCurrency(Math.abs(payable), locale, currency)}` : '—'}
                    </span>
                  </span>
                  {showReceivable && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ color: 'var(--color-text-tertiary)' }}>{tx('bizgaQarz')}</span>
                      <span
                        style={{
                          fontWeight: 600,
                          color: receivable > 0 ? 'var(--color-success-700)' : receivable < 0 ? 'var(--color-info-700)' : 'var(--color-text-secondary)',
                        }}
                      >
                        {currency ? `${receivable < 0 ? tx('avans') : ''}${formatCurrency(Math.abs(receivable), locale, currency)}` : '—'}
                      </span>
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Warehouse */}
          <div style={{ minWidth: '150px', flex: '1.5 1 170px' }}>
            <Select
              label={tx('ombor')}
              options={warehouseOptions}
              value={warehouseId}
              onChange={(val) => { markDirty(); setWarehouseId(val); remember('purchases.warehouseId', val); }}
              placeholder={tx('omborniTanlang')}
              error={attempted && !warehouseId ? (tx('omborniTanlang')) : undefined}
              disabled={isReadOnly}
              onCreateNew={!isReadOnly ? () => setIsQuickWarehouseOpen(true) : undefined}
              createNewLabel={tx('yangiOmborQoshish')}
            />
          </div>

          {/* Document Date */}
          <div style={{ minWidth: '140px', flex: '1 1 150px' }}>
            <DatePicker
              label={tx('hujjatSanasi')}
              value={docDate}
              onChange={(val) => { markDirty(); setDocDate(val); }}
              disabled={isReadOnly}
            />
          </div>

          {/* Currency */}
          <div style={{ minWidth: '90px', flex: '0.8 1 100px' }}>
            <Select
              label={tx('valyuta')}
              options={CURRENCY_OPTIONS}
              value={currency}
              placeholder={tx('valyuta2')}
              error={attempted && !currency ? (tx('valyutaniTanlang')) : undefined}
              onChange={(val) => {
                markDirty();
                setCurrency(val);
                if (val === LEDGER_CURRENCY) setExchangeRate(1);
              }}
              disabled={isReadOnly}
            />
          </div>

          {/* Exchange Rate (only needed for foreign currency) */}
          {currency && currency !== LEDGER_CURRENCY && (
            <div style={{ minWidth: '100px', flex: '0.8 1 110px' }}>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tx('valyutaKursi')}
              </label>
              <CurrencyInput
                value={exchangeRate}
                onChange={(val) => { markDirty(); setExchangeRate(val); }}
                disabled={isReadOnly}
              />
            </div>
          )}

          {/* Rare fields: folded unless one is filled */}
          <details className="doc-more" open={Boolean(contractNumber || contractDate || comment || docStatus === 'POSTED') || undefined}>
            <summary>{tIn('qoshimcha_shartnoma_izoh')}</summary>
            <div className="doc-more-body">
          {/* Contract Number */}
          <div style={{ minWidth: '110px', flex: '1 1 120px' }}>
            <Input
              label={tx('shartnomaNo')}
              value={contractNumber}
              onChange={(e) => { markMetaDirty(); setContractNumber(e.target.value); }}
              placeholder="№ 12-A"
              disabled={isMetaReadOnly}
            />
          </div>

          {/* Contract Date */}
          <div style={{ minWidth: '140px', flex: '1 1 150px' }}>
            <DatePicker
              label={tx('shartnomaSanasi')}
              value={contractDate}
              onChange={(val) => { markMetaDirty(); setContractDate(val); }}
              disabled={isMetaReadOnly}
            />
          </div>

          {/* Comment */}
          <div style={{ flex: '2 1 260px' }}>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tx('izohQayd')}
            </label>
            <Input
              value={comment}
              onChange={(e) => { markMetaDirty(); setComment(e.target.value); }}
              placeholder={tx('hujjatUchunIzoh')}
              disabled={isMetaReadOnly}
            />
          </div>
            </div>
            {docStatus === 'POSTED' && (
              <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                {tx('rekvizitlarTahrirlashMumkin')}
              </div>
            )}
          </details>
        </div>

        {/* Collapsible GTD (Customs) Section */}
        <div style={{ borderTop: '1px solid var(--color-border-light)', paddingTop: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <button
              type="button"
              onClick={() => setShowGtd((prev) => !prev)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: 'var(--color-primary-600)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                padding: 0,
              }}
            >
              {showGtd ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              {tx('bojxonaDeklaratsiyasiGtdMalumotlari')}
            </button>
            {docStatus === 'POSTED' && metaDirty && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSaveMetadata}
                loading={metaSaving}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                {!metaSaving && <Save size={14} aria-hidden />} {tx('rekvizitlarniSaqlash')}
              </Button>
            )}
          </div>

          {showGtd && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 'var(--space-4)', marginTop: 'var(--space-3)' }}>
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  {tx('gtdNo')}
                </label>
                <Input
                  value={gtdNumber}
                  onChange={(e) => { markMetaDirty(); setGtdNumber(e.target.value); }}
                  placeholder="10001010/120826/0012345"
                  disabled={isMetaReadOnly}
                />
              </div>

              <div>
                <DatePicker
                  label={tx('gtdSanasi')}
                  value={gtdDate}
                  onChange={(val) => { markMetaDirty(); setGtdDate(val); }}
                  disabled={isMetaReadOnly}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  {tx('bojxonaPosti')}
                </label>
                <Input
                  value={customsPost}
                  onChange={(e) => { markMetaDirty(); setCustomsPost(e.target.value); }}
                  placeholder="Toshkent-Avto"
                  disabled={isMetaReadOnly}
                />
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Items Table Card */}
      <Card style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
            {tx('hujjatTarkibi')} ({items.length})
          </h3>

          {!isReadOnly && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap', flex: '1 1 280px', justifyContent: 'flex-end', minWidth: 0 }}>
              <form onSubmit={handleBarcodeSubmit} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flex: '1 1 240px', maxWidth: 360, minWidth: 0 }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                  <Input
                    value={barcodeSearch}
                    onChange={(e) => setBarcodeSearch(e.target.value)}
                    placeholder={tx('shtrixKodYokiSku')}
                    aria-label={tx('shtrixKodYokiSkuEnter')}
                    autoComplete="off"
                    enterKeyHint="search"
                    style={{ paddingLeft: '32px' }}
                  />
                  <Barcode size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-tertiary)' }} />
                </div>
                <Button type="submit" variant="secondary" size="sm">
                  <Search size={14} /> {tx('qidirish')}
                </Button>
              </form>

              {/* Split-button for creating new nomenclature items */}
              <div style={{ position: 'relative' }}>
                <div style={{ display: 'inline-flex', alignItems: 'stretch' }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuickProductSearch('');
                      setQuickProductType('PRODUCT');
                      setIsQuickProductOpen(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '32px',
                      borderTopRightRadius: 0,
                      borderBottomRightRadius: 0,
                      borderRight: 'none',
                    }}
                  >
                    <PackagePlus size={14} /> {tx('yangiTovar')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsCreateDropdownOpen((prev) => !prev)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      height: '32px',
                      padding: '0 8px',
                      borderTopLeftRadius: 0,
                      borderBottomLeftRadius: 0,
                      borderLeft: '1px solid var(--color-border)',
                    }}
                    aria-label={tx('turiniTanlash')}
                  >
                    <ChevronDown size={14} />
                  </Button>
                </div>

                {isCreateDropdownOpen && (
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 25 }}
                      onClick={() => setIsCreateDropdownOpen(false)}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 'calc(100% + 4px)',
                        zIndex: 30,
                        backgroundColor: 'var(--color-surface, #ffffff)',
                        border: '1px solid var(--color-border-light, #e2e8f0)',
                        borderRadius: 'var(--radius-md, 8px)',
                        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                        minWidth: '180px',
                        padding: '4px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreateDropdownOpen(false);
                          setQuickProductSearch('');
                          setQuickProductType('PRODUCT');
                          setIsQuickProductOpen(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '8px 10px',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 500,
                          color: 'var(--color-text-primary)',
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: 'var(--radius-sm, 6px)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-bg-subtle)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--color-info-600)' }} />
                        {tx('yangiTovar2')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreateDropdownOpen(false);
                          setQuickProductSearch('');
                          setQuickProductType('RAW_MATERIAL');
                          setIsQuickProductOpen(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '8px 10px',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 500,
                          color: 'var(--color-text-primary)',
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: 'var(--radius-sm, 6px)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-bg-subtle)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%' }} />
                        {tx('yangiXomashyo')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreateDropdownOpen(false);
                          setQuickProductSearch('');
                          setQuickProductType('SERVICE');
                          setIsQuickProductOpen(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '8px 10px',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 500,
                          color: 'var(--color-text-primary)',
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: 'var(--radius-sm, 6px)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-bg-subtle)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--color-warning-600)' }} />
                        {tx('yangiXizmat')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Table container */}
        <div role="region" tabIndex={0} aria-label={tx('hujjatQatorlari')} style={{ overflowX: 'auto', minHeight: '260px', paddingBottom: '24px' }}>
          <table className="doc-lines" style={{ width: '100%', minWidth: '820px', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                <th style={{ padding: '10px 8px', textAlign: 'left', width: '36px' }}>#</th>
                <th style={{ padding: '10px 8px', textAlign: 'left', minWidth: '240px' }}>
                  {tx('nomenklaturaMahsulot')}
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right', width: '115px', whiteSpace: 'nowrap' }}>
                  {tx('miqdor')}
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right', width: '140px', whiteSpace: 'nowrap' }}>
                  {tx('birlikNarxi', { value: String(currency ? ` (${currency})` : '') })}
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right', width: '105px', whiteSpace: 'nowrap' }}>
                  {tx('chegirma', { value: '' })}
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right', width: '90px', whiteSpace: 'nowrap' }}>
                  {tx('qqs')}
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right', width: '150px', whiteSpace: 'nowrap' }}>
                  {tx('jamiSumma', { value: String(currency ? ` (${currency})` : '') })}
                </th>
                {!isReadOnly && <th style={{ padding: '10px 8px', textAlign: 'center', width: '40px' }}></th>}
              </tr>
            </thead>
            <tbody onKeyDown={linesKeyDown({ rowCount: items.length, addRow: handleAddItem, disabled: isReadOnly })}>
              {items.map((item, idx) => {
                const qty = Number(item.quantity) || 0;
                const price = Number(item.unitPrice) || 0;
                const discPct = clampPercent(Number(item.discount) || 0);
                const vatR = clampPercent(Number(item.vatRate) || 0);

                const lineSubtotal = qty * price;
                const lineDiscount = percentToAmount(lineSubtotal, discPct);
                const lineAfterDiscount = Math.max(0, lineSubtotal - lineDiscount);
                const lineVat = (lineAfterDiscount * vatR) / 100;
                const lineTotal = lineAfterDiscount + lineVat;

                return (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--color-border-light)', verticalAlign: 'top' }}>
                    <td style={{ padding: '14px 8px 10px', color: 'var(--color-text-tertiary)' }}>{idx + 1}</td>
                    
                    {/* Product select */}
                    <td style={{ padding: '10px 8px' }}>
                      <Select
                        options={productOptions}
                        value={item.productId}
                        onChange={(val) => handleItemChange(idx, 'productId', val)}
                        placeholder={tx('nomenklaturaniTanlang')}
                        disabled={isReadOnly}
                        onCreateNew={
                          !isReadOnly
                            ? (searchQuery) => {
                                setActiveRowIndexForNewProduct(idx);
                                setQuickProductSearch(searchQuery || '');
                                setQuickProductType('PRODUCT');
                                setIsQuickProductOpen(true);
                              }
                            : undefined
                        }
                        createNewLabel={tx('yangiNomenklaturaQoshish')}
                      />
                    </td>

                    {/* Quantity */}
                    <td style={{ padding: '10px 8px' }}>
                      <QuantityInput
                        unit={products.find((product) => product.id === item.productId)?.unitOfMeasure}
                        value={item.quantity}
                        onValueChange={(value) => handleItemChange(idx, 'quantity', Number(value) || 0)}
                        disabled={isReadOnly}
                        aria-label={`${tx('miqdor2')} ${idx + 1}`}
                      />
                    </td>

                    {/* Unit Price */}
                    <td style={{ padding: '10px 8px', textAlign: 'right' }}>
                      <CurrencyInput
                        value={item.unitPrice}
                        onChange={(val) => handleItemChange(idx, 'unitPrice', val)}
                        disabled={isReadOnly}
                        aria-label={tx('birlikNarxi2', { value: String(idx + 1) })}
                      />
                    </td>

                    {/* Discount % */}
                    <td style={{ padding: '10px 8px', textAlign: 'right' }}>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        value={item.discount}
                        aria-label={tx('chegirma2', { value: String(idx + 1) })}
                        onChange={(e) => handleItemChange(idx, 'discount', clampPercent(Number(e.target.value)))}
                        style={{ textAlign: 'right' }}
                        disabled={isReadOnly}
                      />
                      {lineDiscount > 0 && currency && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: 2, whiteSpace: 'nowrap' }} className="tabular-nums">
                          −{formatCurrency(lineDiscount, locale, currency)}
                        </div>
                      )}
                    </td>

                    {/* VAT Rate % */}
                    <td style={{ padding: '10px 8px', textAlign: 'right' }}>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        value={item.vatRate}
                        aria-label={`${tx('qqs2')} ${idx + 1}`}
                        onChange={(e) => handleItemChange(idx, 'vatRate', clampPercent(Number(e.target.value)))}
                        style={{ textAlign: 'right' }}
                        disabled={isReadOnly}
                      />
                      {lineVat > 0 && currency && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: 2, whiteSpace: 'nowrap' }} className="tabular-nums">
                          +{formatCurrency(lineVat, locale, currency)}
                        </div>
                      )}
                    </td>

                    {/* Line Total */}
                    <td style={{ padding: '12px 8px 10px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }} className="tabular-nums">
                      <div style={{ whiteSpace: 'nowrap' }}>{currency ? formatCurrency(lineTotal, locale, currency) : '—'}</div>
                      {currency !== LEDGER_CURRENCY && exchangeRate > 0 && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', fontWeight: 400, whiteSpace: 'nowrap' }}>
                          ≈ {formatCurrency(lineTotal * exchangeRate, locale, LEDGER_CURRENCY)}
                        </div>
                      )}
                    </td>

                    {/* Remove button */}
                    {!isReadOnly && (
                      <td style={{ padding: '12px 8px 10px', textAlign: 'center' }}>
                        <button aria-label={tx('ochirish')} title={tx('ochirish')}
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          disabled={items.length <= 1}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: items.length <= 1 ? 'not-allowed' : 'pointer',
                            color: items.length <= 1 ? 'var(--color-text-tertiary)' : 'var(--color-error-700)',
                            padding: '4px',
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!isReadOnly && (
          <Button
            variant="secondary"
            onClick={handleAddItem}
            style={{ width: 'fit-content', display: 'flex', alignItems: 'center', gap: '6px', marginTop: 'var(--space-2)' }}
          >
            <Plus size={16} /> {tx('qatorQoshish')}
          </Button>
        )}
      </Card>

      </div>

      {/* Side panel: live totals, what is still missing, the next step */}
      <aside className="doc-aside" aria-label={tf('sidePanel')}>
        <Card style={{ padding: 'var(--space-5)', width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }} aria-live="polite">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span>{tx('pozitsiyalarSummasi')}</span>
            <span className="tabular-nums" style={{ fontWeight: 500 }}>{currency ? formatCurrency(totals.subtotal, locale, currency) : '—'}</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span>{tx('umumiyChegirma')}</span>
            <span className="tabular-nums" style={{ fontWeight: 500 }}>{currency ? formatCurrency(totals.discount, locale, currency) : '—'}</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            <span>{tx('qqsSummasi2')}</span>
            <span className="tabular-nums" style={{ fontWeight: 500 }}>{currency ? formatCurrency(totals.vat, locale, currency) : '—'}</span>
          </div>

          <div style={{ borderTop: '2px solid var(--color-border-light)', paddingTop: 'var(--space-3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
              {tx('jamiTolanishiKerak')}
            </span>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-primary-600)' }} className="tabular-nums">
                {currency ? formatCurrency(totals.grandTotal, locale, currency) : '—'}
              </div>
              {currency && currency !== LEDGER_CURRENCY && exchangeRate > 0 && (
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
                  ≈ {formatCurrency(totals.grandTotal * exchangeRate, locale, LEDGER_CURRENCY)} ({tx('kurs')} {formatNumber(exchangeRate, { maximumFractionDigits: 4 })})
                </div>
              )}
            </div>
          </div>
        </Card>
        {!isReadOnly ? (
          <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <DocChecklist
              items={[
                { label: tf('ckSupplier'), done: Boolean(counterpartyId) },
                { label: tf('ckWarehouse'), done: Boolean(warehouseId) },
                { label: currency && currency !== LEDGER_CURRENCY ? tf('ckCurrencyRate') : tf('ckCurrency'), done: Boolean(currency) && (currency === LEDGER_CURRENCY || Number(exchangeRate) > 0) },
                { label: tf('ckLines'), done: items.some((i) => i.productId) },
                { label: tf('ckQty'), done: items.some((i) => i.productId) && items.filter((i) => i.productId).every((i) => Number(i.quantity) > 0) },
                { label: tf('ckPrice'), done: items.some((i) => i.productId) && items.filter((i) => i.productId).every((i) => Number(i.unitPrice) > 0) },
              ]}
            />
            <Button onClick={() => handlePost(true)} loading={loading} loadingText={tx('saqlanmoqda')} style={{ width: '100%' }}>
              {!loading && <CheckCircle2 size={16} aria-hidden />} {tx('tasdiqlashVaYopish')}
            </Button>
            <Button variant="secondary" onClick={handleSaveDraft} loading={loading} style={{ width: '100%' }}>
              {!loading && <Save size={16} aria-hidden />} {tx('qoralamaSaqlash')}
            </Button>
            <p className="doc-aside-hint">{tf('shortcutsHint')}</p>
          </Card>
        ) : docStatus === 'POSTED' ? (
          <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <h3 style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)' }}>{tf('paymentTitle')}</h3>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
              <span>{tIn('tolangan')}</span>
              <span className="tabular-nums">{currency ? formatCurrency(Number(currentReceiptData?.paidAmount || 0), locale, currency) : '—'}</span>
            </div>
            {currency && Number(currentReceiptData?.totalAmount || totals.grandTotal) - Number(currentReceiptData?.paidAmount || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', color: 'var(--color-error-700)' }}>
                <span>{tf('debtLeft')}</span>
                <span className="tabular-nums">{formatCurrency(Number(currentReceiptData?.totalAmount || totals.grandTotal) - Number(currentReceiptData?.paidAmount || 0), locale, currency)}</span>
              </div>
            )}
            {paymentStatus !== 'PAID' && (
              <Button onClick={() => setIsPayOpen(true)} style={{ width: '100%' }}>
                <CreditCard size={16} aria-hidden /> {tx('yetkazibBeruvchigaTolash')}
              </Button>
            )}
          </Card>
        ) : null}
      </aside>
      </div>

      {/* Modals for Quick Actions on POSTED receipt */}
      {isPayOpen && currentReceiptData && (
        <PayPurchaseModal
          isOpen={isPayOpen}
          onClose={() => setIsPayOpen(false)}
          receipt={currentReceiptData}
          onSuccess={() => {
            setIsPayOpen(false);
            if (receiptId) {
              apiFetch<PurchaseReceipt>(`/purchases/receipts/${receiptId}`, { token: token || undefined, tenantId: company?.id, locale })
                .then((res) => {
                  if (res) {
                    setPaymentStatus(res.paymentStatus);
                    setCurrentReceiptData(res);
                  }
                })
                .catch((err) => console.error(err));
            }
          }}
        />
      )}


      {isReturnOpen && currentReceiptData && (
        <CreateReturnModal
          isOpen={isReturnOpen}
          onClose={() => setIsReturnOpen(false)}
          receipt={currentReceiptData}
          onSuccess={() => {
            setIsReturnOpen(false);
          }}
        />
      )}

      {/* In-Flight Quick Add Drawers */}
      {isQuickSupplierOpen && (
        <CreateCounterpartyDrawer
          isOpen={isQuickSupplierOpen}
          onClose={() => setIsQuickSupplierOpen(false)}
          defaultType="SUPPLIER"
          onSuccess={handleSupplierAdded}
        />
      )}

      {isQuickWarehouseOpen && (
        <CreateWarehouseDrawer
          isOpen={isQuickWarehouseOpen}
          onClose={() => setIsQuickWarehouseOpen(false)}
          onSuccess={handleWarehouseAdded}
        />
      )}

      {isQuickProductOpen && (
        <CreateProductDrawer
          isOpen={isQuickProductOpen}
          onClose={() => setIsQuickProductOpen(false)}
          initialSkuOrBarcode={quickProductSearch}
          initialType={quickProductType}
          allowedTypes={['PRODUCT', 'RAW_MATERIAL', 'SERVICE']}
          onSuccess={handleProductAdded}
        />
      )}
    </div>
  );
}
