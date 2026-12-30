'use client';

import { productTypeLabel, semiFinishedLabel } from '@/lib/product-types';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { type ComponentProps, useState, useEffect, useMemo, useRef } from 'react';
import { useDocumentShortcuts } from '@/lib/useDocumentShortcuts';
import { useLocale } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { invalidateApiCache } from '@/lib/cache';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DocChecklist, linesKeyDown } from '@/components/ui/DocChecklist';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { SelectOption } from '@/components/ui/Select';
import { formatCurrency, getLocalizedName, errorMessage, LEDGER_CURRENCY } from '@/lib/utils';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIPPING_STATUS_LABELS,
  localeText,
} from '@/lib/constants/statuses';
import {
  computeOrderPaymentMetrics,
  computeOrderShippingMetrics,
} from '@shared/sales/order-status';
import {
  ArrowLeft,
  Save,
  CheckCircle2,
  Send,
  Truck,
  Printer,
  CreditCard,
  AlertCircle,
  Factory,
  PackageCheck,
  CheckCheck,
  XCircle,
  Trash2,
  Clock,
  CircleDollarSign,
  Package,
  History,
} from 'lucide-react';
import { PaySalesOrderModal } from './PaySalesOrderModal';
import { PartialDispatchModal } from './PartialDispatchModal';
import { CancelOrderModal } from './CancelOrderModal';
import { OrderPickListModal } from './OrderPickListModal';
import { OrderDeliveryNoteModal } from './OrderDeliveryNoteModal';
import { Link } from '@/i18n/navigation';
import { CreateCounterpartyDrawer } from '@/components/counterparties/CreateCounterpartyDrawer';
import { CreateWarehouseDrawer } from '@/components/warehouses/CreateWarehouseDrawer';
import { useDocumentDropdowns, CounterpartyDropdownItem, ProductDropdownItem, WarehouseDropdownItem } from '@/hooks/useDocumentDropdowns';
import { useInvalidateApi } from '@/lib/query/useApiQuery';
import { CreateProductDrawer } from '@/components/products/CreateProductDrawer';
import { OrderGeneralInfo } from './order-form/OrderGeneralInfo';
import { OrderItemsTable, OrderItemRow } from './order-form/OrderItemsTable';
import { OrderTotalsSummary } from './order-form/OrderTotalsSummary';
import type { SalesOrderDetail } from './order-form/types';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { useSalesDefaultCurrency } from '@/hooks/useSalesDefaultCurrency';
import { initialDocumentCurrency } from '@/lib/sales-currency';
import { convertSalePriceToDocumentCurrency } from '@/lib/sales-pricing';
import { useSyncOnChange } from '@/lib/useSyncOnChange';

// Re-export ORDER_STATUS_LABELS for backward compatibility
export { ORDER_STATUS_LABELS };

export interface SalesOrderFormProps {
  initialData?: SalesOrderDetail | null;
  mode: 'create' | 'edit';
}

export function SalesOrderForm({ initialData, mode }: SalesOrderFormProps) {
  const tr = useTranslations('screens.SalesOrderForm');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const tf = useTranslations('rd.docForm');
  const { token, company, hasPermission } = useAuth();
  // New documents start in the tenant sales default, or blank (never a guessed USD).
  const salesDefault = useSalesDefaultCurrency();
  const defaultCurrency = initialDocumentCurrency(undefined, salesDefault);
  const router = useRouter();
  const confirm = useConfirm();

  const isPriceOverrideAllowed =
    hasPermission('sales:override_price') ||
    company?.settings?.sales?.allowSellerPriceOverride !== false;

  // Cached Dropdown Hook
  const invalidateApi = useInvalidateApi();
  const {
    counterparties: initialCounterparties,
    products: initialProducts,
    sellers,
    warehouses: initialWarehouses,
  } = useDocumentDropdowns();

  // Local state for dynamically added counterparties/warehouses/products from drawers
  const [addedCounterparties, setAddedCounterparties] = useState<CounterpartyDropdownItem[]>([]);
  const [addedWarehouses, setAddedWarehouses] = useState<WarehouseDropdownItem[]>([]);
  const [addedProducts, setAddedProducts] = useState<ProductDropdownItem[]>([]);
  const products = useMemo(
    () => [...addedProducts.filter((a) => !initialProducts.some((p) => p.id === a.id)), ...initialProducts],
    [addedProducts, initialProducts],
  );
  const counterparties = useMemo(
    () => [...addedCounterparties.filter((a) => !initialCounterparties.some((c) => c.id === a.id)), ...initialCounterparties],
    [addedCounterparties, initialCounterparties],
  );
  const warehouses = useMemo(
    () => [...addedWarehouses.filter((a) => !initialWarehouses.some((w) => w.id === a.id)), ...initialWarehouses],
    [addedWarehouses, initialWarehouses],
  );

  // Order state
  const [orderId] = useState<string | null>(initialData?.id || null);
  const [orderNumber] = useState<string>(initialData?.orderNumber || '');
  const [orderStatus, setOrderStatus] = useState<string>(initialData?.status || 'NEW');
  const [counterpartyId, setCounterpartyId] = useState(initialData?.counterpartyId || '');
  // Stock is reserved and shipped from this warehouse (ADR 0018)
  const [warehouseId, setWarehouseId] = useState<string>(initialData?.warehouseId || '');
  const [currency, setCurrency] = useState(initialDocumentCurrency(initialData?.currency, salesDefault));
  const [exchangeRate, setExchangeRate] = useState<number | string>(
    initialData?.exchangeRate !== undefined
      ? Number(initialData.exchangeRate)
      : initialDocumentCurrency(initialData?.currency, salesDefault) === LEDGER_CURRENCY ? 1 : '',
  );
  const [paymentCondition, setPaymentCondition] = useState<'PREPAID_100' | 'PARTIAL' | 'CREDIT'>(
    initialData?.paymentCondition || 'PREPAID_100'
  );
  const [requiredPaymentPercent, setRequiredPaymentPercent] = useState<number>(
    Number(initialData?.requiredPaymentPercent) || 50
  );
  const [assignedSellerId, setAssignedSellerId] = useState(initialData?.assignedSellerId || '');
  const [deliveryDate, setDeliveryDate] = useState(
    initialData?.deliveryDate ? initialData.deliveryDate.slice(0, 10) : ''
  );
  const [deliveryAddress, setDeliveryAddress] = useState(initialData?.deliveryAddress || '');
  const [comment, setComment] = useState(initialData?.comment || '');

  // Line items
  const [items, setItems] = useState<OrderItemRow[]>(
    initialData?.items && initialData.items.length > 0
      ? initialData.items.map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          discount: Number(i.discount) || 0,
          vatRate: Number(i.vatRate) || 0,
          readyQty: Number(i.readyQty || 0),
        }))
      : [{ productId: '', quantity: 1, unitPrice: 0, discount: 0, vatRate: 0, readyQty: 0 }]
  );
  const [additionalChargeAmount, setAdditionalChargeAmount] = useState<number | string>(Number(initialData?.additionalChargeAmount || 0));
  const [additionalChargeVatRate, setAdditionalChargeVatRate] = useState<number | string>(Number(initialData?.additionalChargeVatRate ?? 12));

  // States
  const [currentOrderData, setCurrentOrderData] = useState<SalesOrderDetail | null>(initialData || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  useSyncOnChange([defaultCurrency, mode, isDirty], () => {
    if (mode === 'create' && !isDirty) {
      setCurrency(defaultCurrency);
      setExchangeRate(defaultCurrency === LEDGER_CURRENCY ? 1 : '');
    }
  });

  // Quick Add Drawers
  const [isQuickCustomerOpen, setIsQuickCustomerOpen] = useState(false);
  const [isQuickWarehouseOpen, setIsQuickWarehouseOpen] = useState(false);
  const [quickProductRow, setQuickProductRow] = useState<number | null>(null);

  // Modals
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [isDispatchOpen, setIsDispatchOpen] = useState(false);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [isPickListOpen, setIsPickListOpen] = useState(false);
  const [isDeliveryNoteOpen, setIsDeliveryNoteOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<'payments' | 'shipments' | 'history'>('payments');

  const isLocked = orderStatus !== 'DRAFT' && orderStatus !== 'NEW' && orderStatus !== 'PENDING_APPROVAL';

  const markDirty = () => {
    if (!isDirty) setIsDirty(true);
  };

  // Preselect the first warehouse in create mode (visible and changeable, like the invoice form)
  const effectiveWarehouseId =
    warehouseId || (mode === 'create' ? (warehouses[0]?.id ?? '') : '');

  // The customer is always chosen by the user: a silent default puts the order on the wrong client.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);

  // Drawer handlers
  const handleCustomerAdded = (newCustomer: { id: string; name: string; type: string; balancesByCurrency?: CounterpartyDropdownItem['balancesByCurrency'] }) => {
    markDirty();
    setAddedCounterparties((prev) => [newCustomer, ...prev]);
    setCounterpartyId(newCustomer.id);
  };

  const handleWarehouseAdded = (newWarehouse: { id: string; name: string | Record<string, string> }) => {
    markDirty();
    setAddedWarehouses((prev) => [newWarehouse, ...prev]);
    setWarehouseId(newWarehouse.id);
  };

  /** A product created from a row's dropdown is loaded and put on that row. */
  const handleProductAdded = async (newProduct: { id: string }) => {
    const row = quickProductRow;
    setQuickProductRow(null);
    let created: ProductDropdownItem | null = null;
    if (token && company?.id) {
      try {
        created = await apiFetch<ProductDropdownItem>(`/inventory/products/${newProduct.id}`, {
          token,
          tenantId: company.id,
          locale,
        });
      } catch {
        created = null;
      }
    }
    if (created) {
      const added = created;
      setAddedProducts((prev) => [added, ...prev.filter((p) => p.id !== added.id)]);
    }
    await invalidateApi('/inventory/products');
    if (row === null) return;
    markDirty();
    const unitPrice = created
      ? convertSalePriceToDocumentCurrency(
          Number(created.salePrice) || 0,
          created.salePriceCurrency,
          currency,
          Number(exchangeRate),
        ) ?? 0
      : 0;
    setItems((prev) =>
      prev.map((item, i) =>
        i === row ? { ...item, productId: newProduct.id, unitPrice, vatRate: 0 } : item,
      ),
    );
  };

  // Calculations
  const calculations = useMemo(() => {
    let subtotal = 0;
    let totalDiscount = 0;
    let totalVat = 0;

    items.forEach((i) => {
      const raw = i.quantity * i.unitPrice;
      const disc = (raw * i.discount) / 100;
      const vat = ((raw - disc) * Number(i.vatRate || 0)) / 100;
      subtotal += raw;
      totalDiscount += disc;
      totalVat += vat;
    });

    const extraCharge = Number(additionalChargeAmount || 0);
    const extraChargeVat = (extraCharge * Number(additionalChargeVatRate || 0)) / 100;
    totalVat += extraChargeVat;
    const grandTotal = subtotal - totalDiscount + totalVat + extraCharge;
    const paid = Number(currentOrderData?.paidAmount || 0);
    const remaining = Math.max(0, grandTotal - paid);

    const minRequired =
      paymentCondition === 'PARTIAL'
        ? (grandTotal * requiredPaymentPercent) / 100
        : paymentCondition === 'PREPAID_100'
        ? grandTotal
        : 0;

    const minNeededForDispatch = Math.max(0, minRequired - paid);

    return {
      subtotal,
      totalDiscount,
      totalVat,
      additionalCharge: extraCharge,
      additionalChargeVat: extraChargeVat,
      grandTotal,
      paid,
      remaining,
      minRequired,
      minNeededForDispatch,
    };
  }, [items, currentOrderData, paymentCondition, requiredPaymentPercent, additionalChargeAmount, additionalChargeVatRate]);

  const getProductPriceInDocumentCurrency = (
    pId: string,
    overrideRate?: number | string,
    overrideCurrency?: string,
  ): number | null => {
    const prd = products.find((p) => p.id === pId);
    if (!prd) return null;
    const docCurrency = overrideCurrency || currency;
    const rate = Number(overrideRate !== undefined ? overrideRate : exchangeRate);
    return convertSalePriceToDocumentCurrency(
      Number(prd.salePrice) || 0,
      prd.salePriceCurrency,
      docCurrency,
      rate,
    );
  };

  const handleCurrencyChange = (newCurr: string) => {
    markDirty();
    setCurrency(newCurr);
    const newRate = newCurr === LEDGER_CURRENCY ? 1 : currency === LEDGER_CURRENCY ? '' : exchangeRate;
    setExchangeRate(newRate);
    setItems((prev) =>
      prev.map((row) => {
        if (!row.productId) return row;
        const unitPrice = getProductPriceInDocumentCurrency(row.productId, newRate, newCurr);
        return { ...row, unitPrice: unitPrice ?? 0 };
      })
    );
  };

  const handleExchangeRateChange = (newRate: number | string) => {
    markDirty();
    setExchangeRate(newRate);
    setItems((prev) =>
      prev.map((row) => {
        if (!row.productId) return row;
        const unitPrice = getProductPriceInDocumentCurrency(row.productId, newRate, currency);
        return { ...row, unitPrice: unitPrice ?? 0 };
      })
    );
  };

  const handleCounterpartySelect = (cpId: string) => {
    markDirty();
    setCounterpartyId(cpId);
    const cp = counterparties.find((c) => c.id === cpId);
    if (cp) {
      const custDiscount = Number(cp.discountPercent || 0);

      // Recalculate existing rows
      setItems((prev) =>
        prev.map((row) => {
          if (!row.productId) return row;
          const unitPrice = getProductPriceInDocumentCurrency(row.productId);
          return {
            ...row,
            unitPrice: unitPrice ?? 0,
            discount: custDiscount > 0 ? custDiscount : row.discount,
          };
        })
      );
    }
  };

  const handleItemChange = (index: number, field: keyof OrderItemRow, val: OrderItemRow[keyof OrderItemRow]) => {
    markDirty();
    if (field === 'productId') {
      const selected = products.find((product) => product.id === val);
      setError(selected && Number(selected.salePrice) > 0 && !selected.salePriceCurrency
        ? (tr('tanlanganTovarSotuvNarxiValyutasi'))
        : null);
    } else if (field === 'unitPrice') {
      setError(null);
    }
    setItems((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: val };
      if (field === 'productId') {
        const selectedProduct = products.find((product) => product.id === val);
        const unitPrice = getProductPriceInDocumentCurrency(String(val));
        const cp = counterparties.find((c) => c.id === counterpartyId);
        const custDiscount = Number(cp?.discountPercent || 0);
        updated[index].unitPrice = unitPrice ?? 0;
        updated[index].vatRate = Number(selectedProduct?.vatRate ?? 0);
        if (custDiscount > 0 && (!updated[index].discount || updated[index].discount === 0)) {
          updated[index].discount = custDiscount;
        }
      }
      return updated;
    });
  };

  const addItemRow = (productId = '') => {
    markDirty();
    const unitPrice = productId ? getProductPriceInDocumentCurrency(productId) ?? 0 : 0;
    const cp = counterparties.find((c) => c.id === counterpartyId);
    const custDiscount = Number(cp?.discountPercent || 0);
    setItems((prev) => [
      ...prev,
      {
        productId,
        quantity: 1,
        unitPrice,
        discount: custDiscount > 0 ? custDiscount : 0,
        vatRate: Number(products.find((product) => product.id === productId)?.vatRate ?? 0),
        readyQty: 0,
      },
    ]);
  };

  const removeItemRow = (index: number) => {
    markDirty();
    if (items.length <= 1) {
      setItems([{ productId: '', quantity: 1, unitPrice: 0, discount: 0, vatRate: 0, readyQty: 0 }]);
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Save Order
  const handleSave = async () => {
    setError(null);
    if (!counterpartyId) {
      setError(tr('mijozniTanlang'));
      return;
    }
    if (!effectiveWarehouseId) {
      setError(tr('omborniTanlang'));
      return;
    }
    if (!currency) {
      setError(tr('valyutaniTanlang'));
      return;
    }
    if (currency !== LEDGER_CURRENCY) {
      const rateNum = Number(exchangeRate);
      if (exchangeRate === '' || !Number.isFinite(rateNum) || rateNum <= 0) {
        setError(tr('valyutaKursi0DanKatta'));
        return;
      }
    }

    const validItems = items.filter((i) => i.productId && Number(i.quantity) > 0);
    if (validItems.length === 0) {
      setError(tr('kamidaBittaTovarKiriting'));
      return;
    }

    for (const i of validItems) {
      if (isNaN(Number(i.quantity)) || Number(i.quantity) <= 0) {
        setError(tr('tovarMiqdori0DanKatta'));
        return;
      }
      if (isNaN(Number(i.unitPrice)) || Number(i.unitPrice) < 0) {
        setError(tr('tovarNarxiManfiyBolishiMumkin'));
        return;
      }
      const product = products.find((item) => item.id === i.productId);
      if (product && Number(product.salePrice) > 0 && !product.salePriceCurrency && Number(i.unitPrice) === 0) {
        setError(tr('tanlanganTovarSotuvNarxiValyutasi2'));
        return;
      }
    }

    setLoading(true);

    try {
      const payload = {
        counterpartyId,
        warehouseId: effectiveWarehouseId,
        currency,
        exchangeRate: currency === LEDGER_CURRENCY ? 1 : Number(exchangeRate),
        paymentCondition,
        requiredPaymentPercent: paymentCondition === 'PARTIAL' ? Number(requiredPaymentPercent) : undefined,
        deliveryDate: deliveryDate ? new Date(deliveryDate).toISOString() : undefined,
        deliveryAddress: deliveryAddress.trim() || undefined,
        comment: comment.trim() || undefined,
        assignedSellerId: assignedSellerId || undefined,
        items: validItems.map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          discount: Number(i.discount) || 0,
          vatRate: Number(i.vatRate || 0),
        })),
        additionalChargeAmount: Number(additionalChargeAmount || 0),
        additionalChargeVatRate: Number(additionalChargeVatRate || 0),
      };

      if (mode === 'create' || !orderId) {
        const res = await apiFetch<{ id: string }>('/sales/orders', {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });

        if (res && res.id) {
          invalidateApiCache('/sales/orders*');
          setIsDirty(false);
          router.push(`/sales/orders/${res.id}`);
        }
      } else {
        const res = await apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}`, {
          method: 'PATCH',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });
        if (res) {
          invalidateApiCache('/sales/orders*');
          setCurrentOrderData(res);
          setIsDirty(false);
        }
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : '';
      setError(errMsg || (tr('buyurtmaniSaqlashdaXatolik')));
    } finally {
      setLoading(false);
    }
  };

  // State Transition Action
  const handleTransition = async (action: string) => {
    if (!orderId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}/transition`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({ action }),
      });

      if (res) {
        invalidateApiCache('/sales/orders*');
        setOrderStatus(res.status);
        setCurrentOrderData(res);
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : '';
      setError(errMsg || (tr('holatniOzgartirishdaXatolikYuzBerdi')));
    } finally {
      setLoading(false);
    }
  };

  // Complete Order
  const handleComplete = async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}/complete`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
      });

      if (res) {
        invalidateApiCache('/sales/orders*');
        setOrderStatus(res.status);
        setCurrentOrderData(res);
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : '';
      setError(errMsg || (tr('buyurtmaniYakunlashdaXatolik')));
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (newStatus: string) => {
    if (!orderId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}/status`, {
        method: 'PATCH',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({ status: newStatus }),
      });

      if (res) {
        invalidateApiCache('/sales/orders*');
        setOrderStatus(res.status);
        setCurrentOrderData(res);
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : '';
      setError(errMsg || (tr('statusniYangilashdaXatolikYuzBerdi')));
    } finally {
      setLoading(false);
    }
  };

  const handleBackNavigation = async () => {
    if (isDirty) {
      const confirmed = await confirm({
        title: tr('saqlanmaganOzgarishlar'),
        description: tr('sizdaSaqlanmaganOzgarishlarBorHaqiqatan'),
        variant: 'warning',
        confirmText: tr('chiqish'),
        cancelText: tr('qolish'),
      });
      if (!confirmed) return;
    }
    setIsDirty(false);
    router.push('/sales/orders');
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
              title: tr('saqlanmaganOzgarishlar'),
              description: tr('sizdaSaqlanmaganOzgarishlarBorHaqiqatan'),
              variant: 'warning',
              confirmText: tr('chiqish'),
              cancelText: tr('qolish'),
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
  }, [isDirty, tr, confirm, router]);

  const handleDeleteOrder = async () => {
    if (!initialData?.id || !token || !company) return;
    const confirmed = await confirm({
      title: tr('buyurtmaniOchirish'),
      description: tr('haqiqatanHamBuBuyurtmaniButunlay'),
      variant: 'danger',
      confirmText: tr('ochirish'),
      cancelText: tr('bekorQilish'),
    });
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    try {
      await apiFetch(`/sales/orders/${initialData.id}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      setIsDirty(false);
      toast.success(tr('buyurtmaMuvaffaqiyatliOchirildi'));
      router.push('/sales/orders');
    } catch (err) {
      const msg = errorMessage(err) || (tr('buyurtmaniOchirishdaXatolik'));
      setError(msg);
      toast.error(msg);
      setLoading(false);
    }
  };

  const statusMeta = ORDER_STATUS_LABELS[orderStatus] || { uz: orderStatus, ru: orderStatus, variant: 'neutral' };
  const paymentMetrics = computeOrderPaymentMetrics({
    totalAmount: currentOrderData?.totalAmount ?? calculations.grandTotal,
    paidAmount: currentOrderData?.paidAmount ?? calculations.paid,
    currency: currency || currentOrderData?.currency,
  });
  const shippingMetrics = computeOrderShippingMetrics(
    currentOrderData?.items ?? items.map((i) => ({ quantity: i.quantity, shippedQty: 0 })),
  );
  const paymentBadgeMeta = PAYMENT_STATUS_LABELS[paymentMetrics.paymentStatus] || PAYMENT_STATUS_LABELS.UNPAID;
  const shippingBadgeMeta = SHIPPING_STATUS_LABELS[shippingMetrics.shippingStatus] || SHIPPING_STATUS_LABELS.NOT_SHIPPED;

  const warehouseOptions: SelectOption[] = warehouses.map((w) => ({
    value: w.id,
    label: getLocalizedName(w.name, locale),
  }));

  const customerOptions: SelectOption[] = counterparties.map((c) => ({
    value: c.id,
    label: c.name,
    description: (() => {
      const balance = c.balancesByCurrency?.find((item) => item.currency === currency)?.customerDebt ?? 0;
      const position = balance > 0
        ? `${tr('qarz')}: ${formatCurrency(balance, locale, currency)}`
        : balance < 0
          ? `${tr('avans')}: ${formatCurrency(Math.abs(balance), locale, currency)}`
          : '';
      return [c.phone, position].filter(Boolean).join(' · ') || undefined;
    })(),
  }));

  const productOptions: SelectOption[] = products.map((p) => ({
    value: p.id,
    label: `${getLocalizedName(p.name, locale)} ${p.sku ? `(${p.sku})` : ''}`,
    // TZ "Ishlab chiqarish" 3.1: the type is shown and searchable.
    description: `${productTypeLabel(p.type, locale)}${p.isSemiFinished ? ` · ${semiFinishedLabel(locale)}` : ''}`,
  }));

  // Ctrl+S saves the order while it can be edited.
  useDocumentShortcuts({ enabled: !isLocked && !loading, onSave: () => void handleSave() });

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBackNavigation}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <ArrowLeft size={18} /> {tr('buyurtmalarRoyxatiga')}
          </Button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2) var(--space-3)', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
                {mode === 'create' && !orderNumber
                  ? tr('yangiXaridorBuyurtmasi')
                  : `${tr('xaridorBuyurtmasi')} ${orderNumber}`}
              </h1>
              <Badge variant={statusMeta.variant as ComponentProps<typeof Badge>['variant']}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} aria-hidden />
                  {localeText(statusMeta, locale)}
                </span>
              </Badge>
              {mode === 'edit' && orderStatus !== 'CANCELLED' && (
                <>
                  <Badge variant={paymentBadgeMeta.variant as ComponentProps<typeof Badge>['variant']}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <CircleDollarSign size={12} aria-hidden />
                      {localeText(paymentBadgeMeta, locale)}
                    </span>
                  </Badge>
                  <Badge variant={shippingBadgeMeta.variant as ComponentProps<typeof Badge>['variant']}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Package size={12} aria-hidden />
                      {localeText(shippingBadgeMeta, locale)}
                    </span>
                  </Badge>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {orderStatus !== 'CANCELLED' && orderStatus !== 'COMPLETED' && (
            <Button
              variant="secondary"
              onClick={() => setIsPayOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <CreditCard size={16} /> {tr('tolovQabulQilish')}
            </Button>
          )}

          {orderStatus === 'NEW' && (
            <Button
              onClick={() => handleTransition('SUBMIT')}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Send size={16} /> {tr('tasdiqlashgaYuborish')}
            </Button>
          )}

          {orderStatus === 'PENDING_APPROVAL' && (
            <>
              <Button
                onClick={() => handleTransition('APPROVE')}
                disabled={loading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <CheckCircle2 size={16} /> {tr('tasdiqlash')}
              </Button>
              <Button
                variant="danger-outline"
                onClick={() => handleTransition('REJECT')}
                disabled={loading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <XCircle size={16} /> {tr('radEtish')}
              </Button>
            </>
          )}

          {orderStatus === 'APPROVED' && (
            <Button
              onClick={() => handleTransition('SEND_TO_PRODUCTION')}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Factory size={16} /> {tr('ishlabChiqarishga')}
            </Button>
          )}

          {/* Warehouse workflow buttons */}
          {orderStatus === 'NEW' && mode === 'edit' && (
            <Button
              onClick={() => handleStatusUpdate('ACCEPTED')}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <CheckCircle2 size={16} /> {tr('omborgaQabulQilish')}
            </Button>
          )}

          {orderStatus === 'ACCEPTED' && (
            <Button
              onClick={() => handleStatusUpdate('PROCESSING')}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <PackageCheck size={16} /> {tr('yiguvgaOlish')}
            </Button>
          )}

          {orderStatus === 'PROCESSING' && (
            <Button
              onClick={() => handleStatusUpdate('READY_FOR_SHIPMENT')}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <CheckCircle2 size={16} /> {tr('jonatishgaTayyor')}
            </Button>
          )}

          {(orderStatus === 'READY_TO_SHIP' || orderStatus === 'READY_FOR_SHIPMENT' || orderStatus === 'PARTIALLY_SHIPPED' || orderStatus === 'PROCESSING') && (
            <Button
              onClick={() => setIsDispatchOpen(true)}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Truck size={16} /> {orderStatus === 'PARTIALLY_SHIPPED' ? tr('shipMore') : tr('ship')}
            </Button>
          )}

          {/* Pick list print button */}
          {mode === 'edit' && (
            <Button
              variant="secondary"
              onClick={() => setIsPickListOpen(true)}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <PackageCheck size={16} /> {tr('yiguvVaraqasi')}
            </Button>
          )}

          {/* Delivery Note print button */}
          {(orderStatus === 'SHIPPED' || orderStatus === 'COMPLETED') && (
            <Button
              variant="secondary"
              onClick={() => setIsDeliveryNoteOpen(true)}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Printer size={16} /> {tr('yukXati')}
            </Button>
          )}

          {orderStatus === 'SHIPPED' && (
            <>
              <Button
                variant="secondary"
                onClick={async () => {
                  if (!orderId) return;
                  setLoading(true);
                  setError(null);
                  try {
                    const res = await apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}/deliver`, {
                      method: 'POST',
                      token: token || undefined,
                      tenantId: company?.id,
                      locale,
                      body: JSON.stringify({}),
                    });
                    if (res) {
                      invalidateApiCache('/sales/orders*');
                      setOrderStatus(res.status);
                      setCurrentOrderData(res);
                    }
                  } catch (err) {
                    setError(errorMessage(err) || tr('holatniOzgartirishdaXatolikYuzBerdi'));
                  } finally {
                    setLoading(false);
                  }
                }}
                disabled={loading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <CheckCircle2 size={16} /> {locale === 'ru' ? 'Доставлен' : 'Yetkazildi'}
              </Button>
              <Button
                onClick={handleComplete}
                disabled={loading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <CheckCheck size={16} /> {tr('yakunlash')}
              </Button>
            </>
          )}

          {orderStatus === 'DELIVERED' && (
            <Button
              onClick={handleComplete}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <CheckCheck size={16} /> {tr('yakunlash')}
            </Button>
          )}

          {orderStatus !== 'COMPLETED' && orderStatus !== 'CANCELLED' && orderStatus !== 'SHIPPED' && orderStatus !== 'DELIVERED' && (
            <Button
              variant="danger-outline"
              onClick={() => setIsCancelOpen(true)}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <XCircle size={16} /> {tr('bekorQilish2')}
            </Button>
          )}

          {!isLocked && (
            <Button
              variant="secondary"
              onClick={handleSave}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Save size={16} /> {tr('saqlash')}
            </Button>
          )}

          {mode === 'edit' && (orderStatus === 'NEW' || orderStatus === 'PENDING_APPROVAL' || orderStatus === 'CANCELLED') && (
            <Button
              variant="danger-ghost"
              onClick={handleDeleteOrder}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              title={tr('buyurtmaniOchirish2')}
            >
              <Trash2 size={16} /> {tr('ochirish2')}
            </Button>
          )}

          <Button
            variant="ghost"
            onClick={() => window.print()}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Printer size={16} /> {tr('chopEtish')}
          </Button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div ref={errorRef} role="alert" tabIndex={-1} className="doc-banner is-error">
          <AlertCircle size={20} aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="doc-layout">
      <div className="doc-main">
      {/* Primary General Info */}
      <OrderGeneralInfo
        isLocked={isLocked}
        counterpartyId={counterpartyId}
        onCounterpartyChange={handleCounterpartySelect}
        customerOptions={customerOptions}
        onQuickCustomerOpen={() => setIsQuickCustomerOpen(true)}
        warehouseId={effectiveWarehouseId}
        onWarehouseChange={(val) => { markDirty(); setWarehouseId(val); }}
        warehouseOptions={warehouseOptions}
        onQuickWarehouseOpen={() => setIsQuickWarehouseOpen(true)}
        paymentCondition={paymentCondition}
        onPaymentConditionChange={(val) => { markDirty(); setPaymentCondition(val); }}
        requiredPaymentPercent={requiredPaymentPercent}
        onRequiredPaymentPercentChange={(val) => { markDirty(); setRequiredPaymentPercent(val); }}
        assignedSellerId={assignedSellerId}
        onAssignedSellerChange={(val) => { markDirty(); setAssignedSellerId(val); }}
        sellers={sellers}
        deliveryDate={deliveryDate}
        onDeliveryDateChange={(val) => { markDirty(); setDeliveryDate(val); }}
        currency={currency}
        onCurrencyChange={handleCurrencyChange}
        exchangeRate={exchangeRate}
        onExchangeRateChange={handleExchangeRateChange}
        deliveryAddress={deliveryAddress}
        onDeliveryAddressChange={(val) => { markDirty(); setDeliveryAddress(val); }}
        comment={comment}
        onCommentChange={(val) => { markDirty(); setComment(val); }}
      />

      {/* Items Table Card — Enter moves down / adds a row */}
      <div onKeyDown={linesKeyDown({ rowCount: items.length, addRow: () => addItemRow(), disabled: isLocked })}>
      <OrderItemsTable
        locale={locale}
        currency={currency}
        isLocked={isLocked}
        orderStatus={orderStatus}
        isPriceOverrideAllowed={isPriceOverrideAllowed}
        items={items}
        products={products}
        productOptions={productOptions}
        onItemChange={handleItemChange}
        onAddItem={addItemRow}
        onRemoveItem={removeItemRow}
        onQuickProductOpen={(rowIdx) => setQuickProductRow(rowIdx)}
      />
      </div>

      <Card style={{ padding: 'var(--space-4) var(--space-5)' }}>
        <details className="doc-more" style={{ borderTop: 'none', paddingTop: 0 }} open={Number(additionalChargeAmount) > 0 || undefined}>
        <summary>{tIn('mijozga_qoshimcha_summa')}</summary>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 'var(--space-4)', alignItems: 'end', paddingTop: 'var(--space-3)' }}>
          <MoneyInput
            label={tr('qoshimchaSumma', { currency: String(currency) })}
            value={additionalChargeAmount}
            onValueChange={(value) => { markDirty(); setAdditionalChargeAmount(value); }}
          />
          <Input
            label={tr('qoshimchaQqs')}
            type="text"
            inputMode="decimal"
            value={additionalChargeVatRate}
            onChange={(event) => { markDirty(); setAdditionalChargeVatRate(event.target.value); }}
          />
        </div>
        </details>
      </Card>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
        * {tIn('bilan_belgilangan_maydonlar_told')}
      </div>

      {/* Linked Payments, Shipments, and Status History (TZ §9) */}
      {mode === 'edit' && currentOrderData && (
        <Card style={{ padding: 'var(--space-4) var(--space-5)' }}>
          <div
            role="tablist"
            style={{
              display: 'flex',
              gap: 'var(--space-2)',
              borderBottom: '1px solid var(--color-border-light)',
              paddingBottom: 'var(--space-3)',
              marginBottom: 'var(--space-4)',
              flexWrap: 'wrap',
            }}
          >
            <Button
              type="button"
              role="tab"
              aria-selected={detailTab === 'payments'}
              size="sm"
              variant={detailTab === 'payments' ? 'primary' : 'secondary'}
              onClick={() => setDetailTab('payments')}
            >
              <CircleDollarSign size={14} aria-hidden />{' '}
              {locale === 'ru' ? 'Оплаты' : 'To‘lovlar'} ({currentOrderData.payments?.length ?? 0})
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={detailTab === 'shipments'}
              size="sm"
              variant={detailTab === 'shipments' ? 'primary' : 'secondary'}
              onClick={() => setDetailTab('shipments')}
            >
              <Truck size={14} aria-hidden />{' '}
              {locale === 'ru' ? 'Отгрузки' : 'Jo‘natishlar'} ({currentOrderData.salesInvoices?.length ?? 0})
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={detailTab === 'history'}
              size="sm"
              variant={detailTab === 'history' ? 'primary' : 'secondary'}
              onClick={() => setDetailTab('history')}
            >
              <History size={14} aria-hidden />{' '}
              {locale === 'ru' ? 'История' : 'Tarix'} ({currentOrderData.auditLogs?.length ?? 0})
            </Button>
          </div>

          {detailTab === 'payments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {(!currentOrderData.payments || currentOrderData.payments.length === 0) ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                  {locale === 'ru' ? 'Оплат пока нет' : 'Hali to‘lov olinmagan'}
                </div>
              ) : (
                currentOrderData.payments.map((p) => {
                  const payCurr = p.currency || currentOrderData.currency;
                  const isCancelled = Boolean(p.cancelledAt);
                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--color-border-light)',
                        opacity: isCancelled ? 0.6 : 1,
                        fontSize: 'var(--text-sm)',
                        gap: 'var(--space-3)',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          <Link href="/finance" style={{ color: 'var(--color-primary)' }}>
                            {p.paymentNumber || '—'}
                          </Link>{' '}
                          {isCancelled && (
                            <Badge variant="error">{locale === 'ru' ? 'Отменён' : 'Bekor qilingan'}</Badge>
                          )}
                        </div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                          {p.paymentDate ? new Date(p.paymentDate).toLocaleDateString(locale) : '—'}
                          {p.method ? ` · ${p.method}` : ''}
                          {p.comment ? ` · ${p.comment}` : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }} className="tabular-nums">
                        <div style={{ fontWeight: 600, textDecoration: isCancelled ? 'line-through' : undefined }}>
                          {formatCurrency(Number(p.amount), locale, payCurr)}
                        </div>
                        {p.appliedAmount !== null && p.appliedAmount !== undefined && payCurr !== currentOrderData.currency && (
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                            = {formatCurrency(Number(p.appliedAmount), locale, currentOrderData.currency)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {detailTab === 'shipments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {(!currentOrderData.salesInvoices || currentOrderData.salesInvoices.length === 0) ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                  {locale === 'ru' ? 'Документов отгрузки пока нет' : 'Hali jo‘natish hujjati yo‘q'}
                </div>
              ) : (
                currentOrderData.salesInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border-light)',
                      fontSize: 'var(--text-sm)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        <Link href={`/sales/${inv.id}`} style={{ color: 'var(--color-primary)' }}>
                          {inv.invoiceNumber}
                        </Link>
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                        {inv.createdAt ? new Date(inv.createdAt).toLocaleDateString(locale) : '—'}
                      </div>
                    </div>
                    <div style={{ fontWeight: 600 }} className="tabular-nums">
                      {formatCurrency(Number(inv.totalAmount), locale, currentOrderData.currency)}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {detailTab === 'history' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {(!currentOrderData.auditLogs || currentOrderData.auditLogs.length === 0) ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                  {locale === 'ru' ? 'Истории изменений пока нет' : 'Hali holat o‘zgarishlari yo‘q'}
                </div>
              ) : (
                currentOrderData.auditLogs.map((log) => {
                  const fromStatus = typeof log.oldValue?.status === 'string' ? log.oldValue.status : null;
                  const toStatus = typeof log.newValue?.status === 'string' ? log.newValue.status : null;
                  const logComment = typeof log.newValue?.comment === 'string' ? log.newValue.comment : null;
                  const fromLabel = fromStatus ? localeText(ORDER_STATUS_LABELS[fromStatus] || { uz: fromStatus, ru: fromStatus, variant: 'neutral' }, locale) : null;
                  const toLabel = toStatus ? localeText(ORDER_STATUS_LABELS[toStatus] || { uz: toStatus, ru: toStatus, variant: 'neutral' }, locale) : null;
                  return (
                    <div
                      key={log.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--color-border-light)',
                        fontSize: 'var(--text-xs)',
                        gap: 'var(--space-3)',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <span style={{ fontWeight: 600 }}>
                          {log.user ? `${log.user.firstName} ${log.user.lastName}` : 'Tizim'}
                        </span>
                        {fromLabel && toLabel ? (
                          <span> · {fromLabel} → <strong>{toLabel}</strong></span>
                        ) : toLabel ? (
                          <span> · <strong>{toLabel}</strong></span>
                        ) : (
                          <span> · {log.action}</span>
                        )}
                        {logComment && <span style={{ color: 'var(--color-text-secondary)' }}> — {logComment}</span>}
                      </div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>
                        {new Date(log.createdAt).toLocaleString(locale)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </Card>
      )}
      </div>

      {/* Side panel: totals, dispatch gate, linked invoices, what is missing */}
      <aside className="doc-aside" aria-label={tf('sidePanel')}>
      {/* Customer overall balance (TZ §9) */}
      {mode === 'edit' && currentOrderData?.counterpartyBalancesByCurrency && currentOrderData.counterpartyBalancesByCurrency.length > 0 && (
        <Card style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
            {locale === 'ru' ? 'Общий баланс клиента' : 'Mijozning umumiy qarzi / avansi'}
          </div>
          {currentOrderData.counterpartyBalancesByCurrency.map((bal) => {
            const debt = Number(bal.customerDebt || 0);
            return (
              <div key={bal.currency} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }} className="tabular-nums">
                <span>{debt > 0 ? (locale === 'ru' ? 'Долг' : 'Qarz') : debt < 0 ? (locale === 'ru' ? 'Аванс' : 'Avans') : (locale === 'ru' ? 'Расчёт' : 'Balans')} ({bal.currency})</span>
                <strong style={{ color: debt > 0 ? 'var(--color-error-700)' : debt < 0 ? 'var(--color-success-700)' : undefined }}>
                  {formatCurrency(Math.abs(debt), locale, bal.currency)}
                </strong>
              </div>
            );
          })}
        </Card>
      )}
      {/* Totals Summary and Linked Invoices */}
      <OrderTotalsSummary
        locale={locale}
        currency={currency}
        calculations={calculations}
        paymentCondition={paymentCondition}
        requiredPaymentPercent={requiredPaymentPercent}
        salesInvoices={currentOrderData?.salesInvoices}
      />
      {!isLocked && (
        <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <DocChecklist
            items={[
              { label: tf('ckCustomer'), done: Boolean(counterpartyId) },
              { label: tf('ckWarehouse'), done: Boolean(effectiveWarehouseId) },
              { label: currency && currency !== LEDGER_CURRENCY ? tf('ckCurrencyRate') : tf('ckCurrency'), done: Boolean(currency) && (currency === LEDGER_CURRENCY || Number(exchangeRate) > 0) },
              { label: tf('ckLines'), done: items.some((i) => i.productId) },
              { label: tf('ckQty'), done: items.some((i) => i.productId) && items.filter((i) => i.productId).every((i) => Number(i.quantity) > 0) },
              { label: tf('ckPrice'), done: items.some((i) => i.productId) && items.filter((i) => i.productId).every((i) => Number(i.unitPrice) > 0) },
            ]}
          />
          <Button onClick={handleSave} loading={loading} style={{ width: '100%' }}>
            {!loading && <Save size={16} aria-hidden />} {tr('saqlash')}
          </Button>
          <p className="doc-aside-hint">{tf('orderHint')}</p>
        </Card>
      )}
      </aside>
      </div>

      {/* Drawers */}
      <CreateCounterpartyDrawer
        isOpen={isQuickCustomerOpen}
        onClose={() => setIsQuickCustomerOpen(false)}
        onSuccess={handleCustomerAdded}
        defaultType="CUSTOMER"
      />

      <CreateWarehouseDrawer
        isOpen={isQuickWarehouseOpen}
        onClose={() => setIsQuickWarehouseOpen(false)}
        onSuccess={handleWarehouseAdded}
      />

      {quickProductRow !== null && (
        <CreateProductDrawer
          isOpen={quickProductRow !== null}
          onClose={() => setQuickProductRow(null)}
          onSuccess={(created) => {
            void handleProductAdded(created);
          }}
        />
      )}

      {currentOrderData && (
        <>
          <PaySalesOrderModal
            isOpen={isPayOpen}
            onClose={() => setIsPayOpen(false)}
            order={currentOrderData}
            onSuccess={() => {
              if (orderId) {
                apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}`, { token: token || undefined, tenantId: company?.id, locale }).then((res) => {
                  if (res) setCurrentOrderData(res);
                });
              }
            }}
          />

          <PartialDispatchModal
            isOpen={isDispatchOpen}
            onClose={() => setIsDispatchOpen(false)}
            order={currentOrderData}
            onSuccess={() => {
              if (orderId) {
                apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}`, { token: token || undefined, tenantId: company?.id, locale }).then((res) => {
                  if (res) {
                    setCurrentOrderData(res);
                    setOrderStatus(res.status);
                  }
                });
              }
            }}
          />

          <OrderPickListModal
            isOpen={isPickListOpen}
            onClose={() => setIsPickListOpen(false)}
            order={currentOrderData}
          />

          <OrderDeliveryNoteModal
            isOpen={isDeliveryNoteOpen}
            onClose={() => setIsDeliveryNoteOpen(false)}
            companyName={company?.name ? getLocalizedName(company.name, locale) : undefined}
            order={currentOrderData}
          />

          <CancelOrderModal
            isOpen={isCancelOpen}
            onClose={() => setIsCancelOpen(false)}
            order={currentOrderData}
            onSuccess={() => {
              if (orderId) {
                apiFetch<SalesOrderDetail>(`/sales/orders/${orderId}`, { token: token || undefined, tenantId: company?.id, locale }).then((res) => {
                  if (res) {
                    setCurrentOrderData(res);
                    setOrderStatus(res.status);
                  }
                });
              }
            }}
          />
        </>
      )}
    </div>
  );
}
