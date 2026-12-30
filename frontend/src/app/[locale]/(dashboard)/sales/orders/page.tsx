'use client';

import { useState, useMemo } from 'react';
import {
  localeText,
  PAYMENT_STATUS_LABELS,
  SHIPPING_STATUS_LABELS,
} from '@/lib/constants/statuses';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import {
  formatCurrency,
  formatDate,
  errorMessage,
  getLocalizedName,
  CURRENCY_OPTIONS,
} from '@/lib/utils';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Drawer } from '@/components/ui/Drawer';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import {
  ClipboardList,
  Plus,
  CreditCard,
  ExternalLink,
  PackageCheck,
  FileText,
  Trash2,
  Clock,
  CircleDollarSign,
  Package,
  AlertTriangle,
  CheckCircle2,
  ArrowUpCircle,
  Truck,
} from 'lucide-react';
import { ORDER_STATUS_LABELS } from '@/components/sales/SalesOrderForm';
import { PaySalesOrderModal } from '@/components/sales/PaySalesOrderModal';
import { PartialDispatchModal } from '@/components/sales/PartialDispatchModal';
import { CancelOrderModal } from '@/components/sales/CancelOrderModal';
import { OrderPickListModal } from '@/components/sales/OrderPickListModal';
import { OrderDeliveryNoteModal } from '@/components/sales/OrderDeliveryNoteModal';
import { invalidateApiCache } from '@/lib/cache';
import { apiFetch } from '@/lib/api';
import { toast } from '@/context/ToastContext';
import { usePersistentState } from '@/lib/usePersistentState';
import { totalsByCurrency } from '@/lib/currency-totals';
import { CurrencyTotals } from '@/components/ui/list/ListKit';
import {
  ColumnChooser,
  FilterBar,
  periodRange,
  useFilterState,
  type FilterDef,
} from '@/components/ui/filters';
import { StatCard, StatCardGrid } from '@/components/ui/stats/StatCard';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/components/ui/list/DataTable';
import { Facts, PaidProgress, PreviewHead } from '@/components/ui/list/Preview';
import {
  computeOrderPaymentMetrics,
  computeOrderShippingMetrics,
  computeDeliveryOverdue,
  isOrderTerminalStatus,
} from '@shared/sales/order-status';
import type { SalesOrderDetail } from '@/components/sales/order-form/types';

const ORDERS_PAGE_SIZE = 50;

interface CounterpartyItem {
  id: string;
  name: string;
}

interface SellerItem {
  id: string;
  firstName: string;
  lastName: string;
}

interface OrderItemSummary {
  id: string;
  orderNumber: string;
  counterpartyId: string;
  counterparty?: { id: string; name: string; phone?: string } | null;
  status: string;
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERPAID';
  shippingStatus?: 'NOT_SHIPPED' | 'PARTIALLY_SHIPPED' | 'SHIPPED';
  paymentCondition?: 'PREPAID_100' | 'PARTIAL' | 'CREDIT' | null;
  requiredPaymentPercent?: number | null;
  currency: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount?: number;
  debtAmount?: number;
  overpaidAmount?: number;
  totalQty?: number;
  totalShippedQty?: number;
  deliveryDate?: string | null;
  isOverdue?: boolean;
  daysOverdue?: number;
  daysUntilDue?: number | null;
  createdAt: string;
  assignedSeller?: { id: string; firstName: string; lastName: string } | null;
  items?: Array<{
    id: string;
    quantity: number | string;
    readyQty?: number | string;
    shippedQty?: number | string;
  }>;
  orderItems?: Array<{
    id: string;
    quantity: number;
    readyQty?: number;
    isReady?: boolean;
  }>;
}

interface OrderStatsSummary {
  new?: number;
  pendingApproval?: number;
  accepted?: number;
  processing?: number;
  readyToShip?: number;
  partiallyShipped?: number;
  shipped?: number;
  completed?: number;
  cancelled?: number;
  activeOrders?: number;
  overdueCount?: number;
  pendingPaymentCount?: number;
  pendingPaymentByCurrency?: Array<{
    currency: string;
    count: number;
    remainingAmount: number;
  }>;
  [key: string]: unknown;
}

const STAGES = [
  'DRAFT',
  'NEW',
  'PENDING_APPROVAL',
  'APPROVED',
  'ACCEPTED',
  'PROCESSING',
  'READY_TO_SHIP',
  'READY_FOR_SHIPMENT',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
] as const;

const STAGE_STAT: Record<string, string> = {
  DRAFT: 'draft',
  NEW: 'new',
  PENDING_APPROVAL: 'pendingApproval',
  APPROVED: 'approved',
  ACCEPTED: 'accepted',
  PROCESSING: 'processing',
  READY_TO_SHIP: 'readyToShip',
  READY_FOR_SHIPMENT: 'readyToShip',
  PARTIALLY_SHIPPED: 'partiallyShipped',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

const FILTER_DEFAULTS = {
  status: '',
  statuses: '',
  paymentStatus: '',
  shippingStatus: '',
  counterpartyId: '',
  assignedSellerId: '',
  currency: '',
  deliveryDue: '',
  activeOnly: '',
  period: '',
  overdue: '',
};

export default function SalesOrdersPage() {
  const tr = useTranslations('screens.salesOrdersPage');
  const { token, company, hasRole, hasPermission } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const router = useRouter();
  const tl = useTranslations('rd.list');
  const td = useTranslations('rd.doc');
  const to = useTranslations('rd.orders');

  // Filters live in the URL and are remembered per user.
  const lf = useFilterState('orders.list', FILTER_DEFAULTS);
  const filters = lf.values;
  const debouncedSearch = lf.debouncedSearch;
  const overdueOnly = filters.overdue === '1';
  const [pageSize, setPageSize] = useState(ORDERS_PAGE_SIZE);
  const [hiddenCols, setHiddenCols] = usePersistentState<string[]>(
    'orders.list.hidden',
    ['condition'],
  );
  const [sort, setSort] = usePersistentState<SortState | null>(
    'orders.list.sort',
    null,
  );
  const range = periodRange(filters.period);

  // Modals
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [payOrder, setPayOrder] = useState<OrderItemSummary | null>(null);
  const [dispatchOrder, setDispatchOrder] = useState<SalesOrderDetail | null>(
    null,
  );
  const [cancelOrder, setCancelOrder] = useState<OrderItemSummary | null>(null);
  const [recalculating, setRecalculating] = useState(false);
  const [pickListOrder, setPickListOrder] = useState<SalesOrderDetail | null>(
    null,
  );
  const [deliveryNoteOrder, setDeliveryNoteOrder] =
    useState<SalesOrderDetail | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  // Delete modal state
  const [deleteConfirmOrder, setDeleteConfirmOrder] =
    useState<OrderItemSummary | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const invalidateApi = useInvalidateApi();
  const handleDeleteOrder = async () => {
    if (!token || !company || !deleteConfirmOrder) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/sales/orders/${deleteConfirmOrder.id}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      if (previewId === deleteConfirmOrder.id) setPreviewId(null);
      setDeleteConfirmOrder(null);
      refresh();
    } catch (err) {
      setDeleteError(errorMessage(err) || tr('buyurtmaniOchirishdaXatolik'));
    } finally {
      setDeleteLoading(false);
    }
  };

  const isWarehouseOperator = Boolean(
    hasRole('super_admin') ||
      hasRole('company_admin') ||
      hasRole('warehouse_manager') ||
      hasPermission('inventory:create'),
  );
  const canDelete =
    hasPermission('sales:delete') ||
    hasRole('super_admin') ||
    hasRole('company_admin');

  const handleQuickStatusChange = async (
    orderId: string,
    newStatus: string,
  ) => {
    if (!token) return;
    setUpdatingOrderId(orderId);
    try {
      await apiFetch(`/sales/orders/${orderId}/status`, {
        method: 'PATCH',
        token,
        tenantId: company?.id,
        body: JSON.stringify({ status: newStatus }),
      });
      invalidateApiCache('/sales/orders*');
      toast.success(tr('buyurtmaStatusiYangilandi'));
      void invalidateApi('/sales/orders');
    } catch (err) {
      toast.error(
        errorMessage(err) || tr('statusniOzgartirishdaXatolikYuzBerdi'),
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const getNextStatuses = (
    currentStatus: string,
  ): Array<{ status: string }> => {
    if (!isWarehouseOperator) {
      if (currentStatus === 'NEW' || currentStatus === 'PENDING_APPROVAL') {
        return [{ status: 'CANCELLED' }];
      }
      return [];
    }
    switch (currentStatus) {
      case 'NEW':
        return [
          { status: 'ACCEPTED' },
          { status: 'PROCESSING' },
          { status: 'CANCELLED' },
        ];
      case 'ACCEPTED':
        return [
          { status: 'PROCESSING' },
          { status: 'READY_FOR_SHIPMENT' },
          { status: 'SHIPPED' },
          { status: 'CANCELLED' },
        ];
      case 'PROCESSING':
        return [
          { status: 'READY_FOR_SHIPMENT' },
          { status: 'SHIPPED' },
          { status: 'CANCELLED' },
        ];
      case 'READY_FOR_SHIPMENT':
      case 'READY_TO_SHIP':
      case 'PARTIALLY_SHIPPED':
        return [{ status: 'SHIPPED' }, { status: 'CANCELLED' }];
      default:
        return [];
    }
  };

  const runStatus = async (ord: OrderItemSummary, next: string) => {
    if (next === 'CANCELLED') {
      setCancelOrder(ord);
    } else if (next === 'DELIVERED') {
      try {
        await apiFetch(`/sales/orders/${ord.id}/deliver`, {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify({}),
        });
        invalidateApiCache('/sales/orders*');
        toast.success(tr('buyurtmaStatusiYangilandi'));
        void invalidateApi('/sales/orders');
      } catch (err) {
        toast.error(errorMessage(err) || tr('statusniOzgartirishdaXatolikYuzBerdi'));
      }
    } else if (next === 'SHIPPED') {
      // TZ §7: open full dispatch confirmation modal with items, quantities, warehouse & impact note
      if (!ord.items || ord.items.length === 0) {
        try {
          const full = await apiFetch<SalesOrderDetail>(
            `/sales/orders/${ord.id}`,
            { token: token || undefined, tenantId: company?.id, locale },
          );
          if (full) {
            setDispatchOrder(full);
            return;
          }
        } catch (err) {
          toast.error(
            errorMessage(err) || tr('statusniOzgartirishdaXatolikYuzBerdi'),
          );
          return;
        }
      }
      setDispatchOrder(ord as unknown as SalesOrderDetail);
    } else {
      void handleQuickStatusChange(ord.id, next);
    }
  };

  // Reference data
  const { data: rawCp } = useApiQuery<
    CounterpartyItem[] | { data: CounterpartyItem[] }
  >('/sales/counterparties', { staleTime: 5 * 60 * 1000 });
  const counterparties: CounterpartyItem[] = useMemo(
    () => (!rawCp ? [] : Array.isArray(rawCp) ? rawCp : rawCp.data || []),
    [rawCp],
  );
  const { data: rawUsers } = useApiQuery<
    SellerItem[] | { data: SellerItem[] }
  >('/users', { staleTime: 5 * 60 * 1000 });
  const sellers: SellerItem[] = useMemo(() => {
    if (!rawUsers) return [];
    const list = Array.isArray(rawUsers) ? rawUsers : rawUsers.data || [];
    return list.map((u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
    }));
  }, [rawUsers]);

  const statsQuery = useApiQuery<OrderStatsSummary>('/sales/orders/stats');
  const stats = statsQuery.data ?? {};

  // The endpoint string carries the active filters (omitting empty ones).
  const ordersEndpoint = useMemo(() => {
    const query = new URLSearchParams();
    if (debouncedSearch) query.append('search', debouncedSearch);
    if (filters.counterpartyId)
      query.append('counterpartyId', filters.counterpartyId);
    if (filters.status) {
      query.append('status', filters.status);
    } else if (filters.statuses) {
      query.append('statuses', filters.statuses);
    } else if (filters.activeOnly === '1') {
      query.append('activeOnly', 'true');
    }
    if (filters.paymentStatus)
      query.append('paymentStatus', filters.paymentStatus);
    if (filters.shippingStatus)
      query.append('shippingStatus', filters.shippingStatus);
    if (filters.assignedSellerId)
      query.append('assignedSellerId', filters.assignedSellerId);
    if (filters.currency) query.append('currency', filters.currency);
    if (filters.deliveryDue) query.append('deliveryDue', filters.deliveryDue);
    if (filters.overdue === '1') query.append('overdue', 'true');
    if (range.from) query.append('dateFrom', range.from);
    if (range.to) query.append('dateTo', range.to);
    query.append('take', String(pageSize));
    return `/sales/orders?${query.toString()}`;
  }, [
    debouncedSearch,
    filters.counterpartyId,
    filters.status,
    filters.statuses,
    filters.activeOnly,
    filters.paymentStatus,
    filters.shippingStatus,
    filters.assignedSellerId,
    filters.currency,
    filters.deliveryDue,
    filters.overdue,
    range.from,
    range.to,
    pageSize,
  ]);

  const ordersQuery = useApiQuery<{ data: OrderItemSummary[]; total: number }>(
    ordersEndpoint,
    { staleTime: 10000, keepPrevious: true },
  );
  const orders = useMemo(
    () => ordersQuery.data?.data ?? [],
    [ordersQuery.data],
  );
  const totalOrders = ordersQuery.data?.total ?? 0;
  const refresh = () => {
    void statsQuery.refetch();
    void ordersQuery.refetch();
  };

  // Single-source-of-truth helpers (TZ §2.1, §3, §5, §6.3)
  const getPaymentMetrics = (o: OrderItemSummary) =>
    computeOrderPaymentMetrics({
      totalAmount: o.totalAmount,
      paidAmount: o.paidAmount,
      currency: o.currency,
    });

  const getShippingMetrics = (o: OrderItemSummary) => {
    if (o.items && o.items.length > 0) {
      return computeOrderShippingMetrics(o.items);
    }
    const status =
      o.shippingStatus ||
      (o.status === 'SHIPPED' || o.status === 'COMPLETED'
        ? 'SHIPPED'
        : o.status === 'PARTIALLY_SHIPPED'
          ? 'PARTIALLY_SHIPPED'
          : 'NOT_SHIPPED');
    return {
      totalQty: Number(o.totalQty ?? 0),
      totalShippedQty: Number(o.totalShippedQty ?? 0),
      remainingQty: Math.max(
        0,
        Number(o.totalQty ?? 0) - Number(o.totalShippedQty ?? 0),
      ),
      shippingStatus: status,
    };
  };

  const getDeliveryInfo = (o: OrderItemSummary) =>
    o.isOverdue !== undefined
      ? {
          isOverdue: Boolean(o.isOverdue),
          daysOverdue: Number(o.daysOverdue ?? 0),
          daysUntilDue: o.daysUntilDue ?? null,
        }
      : computeDeliveryOverdue(o.deliveryDate, o.status);

  const preview = orders.find((o) => o.id === previewId) ?? null;

  const statusMeta = (st: string) =>
    ORDER_STATUS_LABELS[st] || { uz: st, ru: st, variant: 'neutral' };
  const statusBadge = (st: string) => {
    const m = statusMeta(st);
    return (
      <Badge
        variant={
          (m.variant as 'success' | 'warning' | 'error' | 'info' | 'neutral') ||
          'neutral'
        }
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Clock size={12} aria-hidden />
          {localeText(m, locale)}
        </span>
      </Badge>
    );
  };

  const paymentBadge = (o: OrderItemSummary) => {
    const pm = getPaymentMetrics(o);
    const meta =
      PAYMENT_STATUS_LABELS[pm.paymentStatus] || PAYMENT_STATUS_LABELS.UNPAID;
    const Icon =
      pm.paymentStatus === 'PAID'
        ? CheckCircle2
        : pm.paymentStatus === 'OVERPAID'
          ? ArrowUpCircle
          : pm.paymentStatus === 'PARTIALLY_PAID'
            ? CircleDollarSign
            : AlertTriangle;
    return (
      <Badge variant={meta.variant}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon size={12} aria-hidden />
          {localeText(meta, locale)}
        </span>
      </Badge>
    );
  };

  const shippingBadge = (o: OrderItemSummary) => {
    const sm = getShippingMetrics(o);
    const meta =
      SHIPPING_STATUS_LABELS[sm.shippingStatus] ||
      SHIPPING_STATUS_LABELS.NOT_SHIPPED;
    const Icon =
      sm.shippingStatus === 'SHIPPED'
        ? Truck
        : sm.shippingStatus === 'PARTIALLY_SHIPPED'
          ? PackageCheck
          : Package;
    return (
      <div className="rd-status-stack">
        <Badge variant={meta.variant}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon size={12} aria-hidden />
            {localeText(meta, locale)}
          </span>
        </Badge>
        {sm.shippingStatus === 'PARTIALLY_SHIPPED' && sm.totalQty > 0 && (
          <span className="rd-sub tabular-nums">
            {to('qtyProgress', {
              shipped: sm.totalShippedQty,
              total: sm.totalQty,
            })}
          </span>
        )}
      </div>
    );
  };

  const conditionText = (o: OrderItemSummary) =>
    o.paymentCondition === 'PREPAID_100'
      ? to('prepaid')
      : o.paymentCondition === 'PARTIAL'
        ? to('advance', { pct: o.requiredPaymentPercent ?? 0 })
        : to('credit');

  const nextStep = (o: OrderItemSummary) =>
    getNextStatuses(o.status).find((s) => s.status !== 'CANCELLED');

  const rowMenu = (o: OrderItemSummary) => {
    const pm = getPaymentMetrics(o);
    return (
      <ActionsMenu
        label={tl('rowActions')}
        actions={[
          {
            label: tl('open'),
            onSelect: () => router.push(`/sales/orders/${o.id}`),
          },
          {
            label: locale === 'ru' ? 'Копировать' : 'Nusxa olish',
            onSelect: async () => {
              try {
                const copy = await apiFetch<{ id: string }>(
                  `/sales/orders/${o.id}/duplicate`,
                  {
                    method: 'POST',
                    token: token || undefined,
                    tenantId: company?.id,
                    locale,
                  },
                );
                if (copy?.id) {
                  toast.success(
                    locale === 'ru'
                      ? 'Копия заказа создана (черновик)'
                      : 'Buyurtma nusxasi yaratildi (qoralama)',
                  );
                  router.push(`/sales/orders/${copy.id}`);
                }
              } catch (err) {
                toast.error(errorMessage(err) || tr('statusniOzgartirishdaXatolikYuzBerdi'));
              }
            },
          },
          {
            label: locale === 'ru' ? 'Печать' : 'Chop etish',
            onSelect: () => router.push(`/sales/orders/${o.id}`),
          },
          {
            label: td('takePayment'),
            onSelect: () => setPayOrder(o),
            hidden:
              o.status === 'CANCELLED' ||
              o.status === 'COMPLETED' ||
              pm.remainingAmount <= 0,
          },
          {
            label: to('pickList'),
            onSelect: () => setPickListOrder(o as unknown as SalesOrderDetail),
          },
          {
            label: to('deliveryNote'),
            onSelect: () =>
              setDeliveryNoteOrder(o as unknown as SalesOrderDetail),
            hidden: o.status !== 'SHIPPED' && o.status !== 'COMPLETED',
          },
          ...getNextStatuses(o.status)
            .filter((s) => s.status !== nextStep(o)?.status)
            .map((s) => ({
              label: tr(`action.${s.status}`),
              onSelect: () => void runStatus(o, s.status),
              danger: s.status === 'CANCELLED',
            })),
          {
            label: tl('delete'),
            onSelect: () => {
              setDeleteConfirmOrder(o);
              setDeleteError(null);
            },
            danger: true,
            hidden:
              !canDelete || o.status === 'SHIPPED' || o.status === 'COMPLETED',
          },
        ]}
      />
    );
  };

  const totals = (amount: (r: OrderItemSummary) => number) => (
    <CurrencyTotals
      totals={totalsByCurrency(orders, (r) => r.currency, amount)}
      locale={locale}
    />
  );

  const columns: Column<OrderItemSummary>[] = [
    {
      key: 'number',
      label: tIn('sana'),
      primary: true,
      locked: true,
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <div>
          <div className="rd-doc-no">{r.orderNumber}</div>
          <div className="rd-sub">{formatDate(r.createdAt)}</div>
        </div>
      ),
      footer: (
        <span>
          {tl('total')} · {tl('results', { count: orders.length })}
        </span>
      ),
    },
    {
      key: 'customer',
      label: to('customer'),
      sortValue: (r) => r.counterparty?.name ?? '',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 'var(--font-medium)' }}>
            {r.counterparty?.name || '—'}
          </div>
          {r.counterparty?.phone ? (
            <div className="rd-sub">{r.counterparty.phone}</div>
          ) : (
            r.assignedSeller && (
              <div className="rd-sub">
                {r.assignedSeller.firstName} {r.assignedSeller.lastName}
              </div>
            )
          )}
        </div>
      ),
    },
    {
      key: 'delivery',
      label: to('delivery'),
      sortValue: (r) => r.deliveryDate ?? '9999',
      render: (r) => {
        if (!r.deliveryDate) {
          return (
            <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>
          );
        }
        const info = getDeliveryInfo(r);
        return (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <span className={info.isOverdue ? 'rd-due' : undefined}>
              {formatDate(r.deliveryDate)}
            </span>
            {info.isOverdue ? (
              <span
                className="rd-sub rd-due"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  marginTop: 0,
                  color: 'inherit',
                }}
              >
                <AlertTriangle size={11} aria-hidden />
                {to('daysOverdue', { days: info.daysOverdue })}
              </span>
            ) : (
              info.daysUntilDue !== null &&
              !isOrderTerminalStatus(r.status) && (
                <span className="rd-sub" style={{ marginTop: 0 }}>
                  {info.daysUntilDue === 0
                    ? to('dueToday')
                    : to('daysUntilDue', { days: info.daysUntilDue })}
                </span>
              )
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      label: to('stage'),
      sortValue: (r) => STAGES.indexOf(r.status as (typeof STAGES)[number]),
      render: (r) => statusBadge(r.status),
    },
    {
      key: 'shipping',
      label: to('shipping'),
      sortValue: (r) => getShippingMetrics(r).shippingStatus,
      render: (r) =>
        r.status === 'CANCELLED' ? (
          <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>
        ) : (
          shippingBadge(r)
        ),
    },
    {
      key: 'condition',
      label: to('condition'),
      render: (r) => (
        <span className="rd-sub" style={{ marginTop: 0 }}>
          {conditionText(r)}
        </span>
      ),
    },
    {
      key: 'amount',
      label: tl('amount'),
      numeric: true,
      sortValue: (r) => Number(r.totalAmount || 0),
      render: (r) => (
        <strong>
          {formatCurrency(Number(r.totalAmount || 0), locale, r.currency)}
        </strong>
      ),
      footer: totals((r) => Number(r.totalAmount || 0)),
    },
    {
      key: 'paid',
      label: to('payment'),
      numeric: true,
      sortValue: (r) => Number(r.paidAmount || 0),
      render: (r) => {
        const pm = getPaymentMetrics(r);
        return (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 3,
            }}
          >
            {r.status !== 'CANCELLED' && paymentBadge(r)}
            <span className="tabular-nums" style={{ fontSize: 'var(--text-xs)' }}>
              {pm.paymentStatus === 'PAID'
                ? formatCurrency(pm.paidAmount, locale, r.currency)
                : pm.paymentStatus === 'OVERPAID'
                  ? to('advanceBalance', {
                      amount: formatCurrency(
                        pm.overpaidAmount,
                        locale,
                        r.currency,
                      ),
                    })
                  : `${formatCurrency(pm.paidAmount, locale, r.currency)} / ${formatCurrency(pm.totalAmount, locale, r.currency)}`}
            </span>
            {r.status !== 'CANCELLED' &&
              pm.paymentStatus === 'PARTIALLY_PAID' &&
              pm.remainingAmount > 0 && (
                <span className="rd-sub rd-due" style={{ marginTop: 0 }}>
                  {to('remainingBalance', {
                    amount: formatCurrency(
                      pm.remainingAmount,
                      locale,
                      r.currency,
                    ),
                  })}
                </span>
              )}
          </div>
        );
      },
      footer: (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 2,
          }}
        >
          {totals((r) => getPaymentMetrics(r).paidAmount)}
          <span className="rd-sub" style={{ marginTop: 0 }}>
            {totals((r) =>
              r.status === 'CANCELLED' ? 0 : getPaymentMetrics(r).remainingAmount,
            )}
          </span>
        </div>
      ),
    },
    {
      key: 'seller',
      label: locale === 'ru' ? 'Ответственный' : 'Mas’ul',
      sortValue: (r) =>
        r.assignedSeller
          ? `${r.assignedSeller.firstName} ${r.assignedSeller.lastName}`
          : '',
      render: (r) =>
        r.assignedSeller ? (
          <span style={{ fontSize: 'var(--text-xs)' }}>
            {r.assignedSeller.firstName} {r.assignedSeller.lastName}
          </span>
        ) : (
          <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>
        ),
    },
    {
      key: 'actions',
      label: tIn('amallar'),
      locked: true,
      render: (r) => {
        const step = nextStep(r);
        const pm = getPaymentMetrics(r);
        return (
          <div className="rd-row-actions">
            {step ? (
              <button
                type="button"
                className="rd-next-btn"
                disabled={updatingOrderId === r.id}
                onClick={() => void runStatus(r, step.status)}
              >
                {tr(`action.${step.status}`)}
              </button>
            ) : (
              r.status !== 'CANCELLED' &&
              r.status !== 'COMPLETED' &&
              pm.remainingAmount > 0 && (
                <button
                  type="button"
                  className="rd-next-btn"
                  onClick={() => setPayOrder(r)}
                >
                  {td('takePayment')}
                </button>
              )
            )}
            {rowMenu(r)}
          </div>
        );
      },
    },
  ];

  const filterDefs: FilterDef[] = [
    {
      key: 'status',
      kind: 'select',
      label: to('stage'),
      options: STAGES.map((st) => ({
        value: st as string,
        label: localeText(statusMeta(st), locale),
        count:
          typeof stats[STAGE_STAT[st]] === 'number'
            ? (stats[STAGE_STAT[st]] as number)
            : undefined,
      })),
    },
    {
      key: 'paymentStatus',
      kind: 'select',
      label: to('payment'),
      options: [
        { value: 'PENDING', label: to('pendingPayment') },
        { value: 'UNPAID', label: td('unpaid') },
        { value: 'PARTIALLY_PAID', label: td('partial') },
        { value: 'PAID', label: td('paid') },
        { value: 'OVERPAID', label: to('overpaid') },
      ],
    },
    {
      key: 'shippingStatus',
      kind: 'select',
      label: to('shipping'),
      options: [
        {
          value: 'NOT_SHIPPED',
          label: localeText(SHIPPING_STATUS_LABELS.NOT_SHIPPED, locale),
        },
        {
          value: 'PARTIALLY_SHIPPED',
          label: localeText(SHIPPING_STATUS_LABELS.PARTIALLY_SHIPPED, locale),
        },
        {
          value: 'SHIPPED',
          label: localeText(SHIPPING_STATUS_LABELS.SHIPPED, locale),
        },
      ],
    },
    {
      key: 'counterpartyId',
      kind: 'select',
      label: to('customer'),
      searchable: true,
      options: counterparties.map((c) => ({ value: c.id, label: c.name })),
    },
    {
      key: 'assignedSellerId',
      kind: 'select',
      label: to('seller'),
      searchable: true,
      options: sellers.map((sl) => ({
        value: sl.id,
        label: `${sl.firstName} ${sl.lastName}`,
      })),
    },
    {
      key: 'currency',
      kind: 'select',
      label: to('currency'),
      options: CURRENCY_OPTIONS,
    },
    {
      key: 'deliveryDue',
      kind: 'select',
      label: to('delivery'),
      options: [
        { value: 'today', label: locale === 'ru' ? 'Сегодня' : 'Bugun' },
        { value: 'this_week', label: locale === 'ru' ? 'Эта неделя' : 'Bu hafta' },
        { value: 'overdue', label: to('sigOverdue') },
      ],
    },
    { key: 'activeOnly', kind: 'toggle', label: to('activeOnly') },
    { key: 'overdue', kind: 'toggle', label: to('sigOverdue') },
    { key: 'period', kind: 'period', label: tl('period') },
  ];
  const anyFilter = Boolean(debouncedSearch || lf.activeCount > 0);
  const clearAll = lf.reset;

  // Clickable KPI card helper (TZ §6.1: card count == filtered list count)
  const cardButtonStyle = (active: boolean): React.CSSProperties => ({
    all: 'unset',
    display: 'block',
    cursor: 'pointer',
    borderRadius: 'var(--radius-lg)',
    outline: active ? '2px solid var(--color-primary)' : 'none',
    outlineOffset: 2,
  });

  const applyCardFilter = (patch: Partial<typeof FILTER_DEFAULTS>) => {
    lf.set({ ...FILTER_DEFAULTS, ...patch });
  };

  const isNewCardActive = filters.statuses === 'NEW,PENDING_APPROVAL';
  const isReadyCardActive =
    filters.statuses === 'READY_TO_SHIP,READY_FOR_SHIPMENT';
  const isOverdueCardActive = overdueOnly;
  const isPendingPayCardActive = filters.paymentStatus === 'PENDING';

  const pendingPaySecondary =
    stats.pendingPaymentByCurrency && stats.pendingPaymentByCurrency.length > 0
      ? stats.pendingPaymentByCurrency
          .map((row) =>
            formatCurrency(row.remainingAmount, locale, row.currency),
          )
          .join(' · ')
      : to('sigActiveHint');

  return (
    <div className="rd-page">
      <PageHeader
        title={tr('buyurtmalar')}
        subtitle={to('subtitle')}
        actions={
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
            {canDelete && (
              <Button
                variant="secondary"
                loading={recalculating}
                onClick={async () => {
                  setRecalculating(true);
                  try {
                    const res = await apiFetch<{
                      total: number;
                      fixedCount: number;
                      unchangedCount: number;
                    }>('/sales/orders/recalculate', {
                      method: 'POST',
                      token: token || undefined,
                      tenantId: company?.id,
                      locale,
                    });
                    toast.success(
                      locale === 'ru'
                        ? `Пересчитано: ${res.total}, исправлено: ${res.fixedCount}`
                        : `Qayta hisoblandi: ${res.total}, tuzatildi: ${res.fixedCount}`,
                    );
                    refresh();
                  } catch (err) {
                    toast.error(errorMessage(err) || tr('statusniOzgartirishdaXatolikYuzBerdi'));
                  } finally {
                    setRecalculating(false);
                  }
                }}
              >
                {locale === 'ru' ? 'Пересчитать' : 'Qayta hisoblash'}
              </Button>
            )}
            <Link href="/sales/orders/new" style={buttonStyle('primary')}>
              <Plus size={18} aria-hidden /> {to('newOrder')}
            </Link>
          </div>
        }
      />

      <StatCardGrid label={tl('summary')} count={4}>
        <button
          type="button"
          aria-label={to('sigNew')}
          style={cardButtonStyle(isNewCardActive)}
          onClick={() =>
            applyCardFilter(
              isNewCardActive ? {} : { statuses: 'NEW,PENDING_APPROVAL' },
            )
          }
        >
          <StatCard
            label={to('sigNew')}
            loading={statsQuery.isPending}
            value={(stats.new ?? 0) + (stats.pendingApproval ?? 0)}
            secondary={to('sigNewHint')}
          />
        </button>

        <button
          type="button"
          aria-label={to('sigReady')}
          style={cardButtonStyle(isReadyCardActive)}
          onClick={() =>
            applyCardFilter(
              isReadyCardActive
                ? {}
                : { statuses: 'READY_TO_SHIP,READY_FOR_SHIPMENT' },
            )
          }
        >
          <StatCard
            label={to('sigReady')}
            loading={statsQuery.isPending}
            value={stats.readyToShip ?? 0}
            secondary={to('sigReadyHint')}
          />
        </button>

        <button
          type="button"
          aria-label={to('sigOverdue')}
          style={cardButtonStyle(isOverdueCardActive)}
          onClick={() =>
            applyCardFilter(isOverdueCardActive ? {} : { overdue: '1' })
          }
        >
          <StatCard
            label={to('sigOverdue')}
            loading={statsQuery.isPending}
            value={stats.overdueCount ?? 0}
            secondary={to('sigOverdueHint')}
            negative={(stats.overdueCount ?? 0) > 0}
          />
        </button>

        <button
          type="button"
          aria-label={to('sigActive')}
          style={cardButtonStyle(isPendingPayCardActive)}
          onClick={() =>
            applyCardFilter(
              isPendingPayCardActive ? {} : { paymentStatus: 'PENDING' },
            )
          }
        >
          <StatCard
            label={to('sigActive')}
            loading={statsQuery.isPending}
            value={stats.pendingPaymentCount ?? 0}
            secondary={pendingPaySecondary}
          />
        </button>
      </StatCardGrid>

      <FilterBar
        state={lf}
        defs={filterDefs}
        searchPlaceholder={to('searchPh')}
        resultCount={ordersQuery.isPending ? null : totalOrders}
        columns={
          <ColumnChooser
            columns={columns.map((col) => ({
              key: col.key,
              label: col.label,
              locked: col.locked,
            }))}
            hidden={hiddenCols}
            onChange={setHiddenCols}
          />
        }
      />

      <div className="rd-table-card">
        {ordersQuery.isError ? (
          <LoadError
            error={ordersQuery.error}
            onRetry={() => void ordersQuery.refetch()}
            retrying={ordersQuery.isFetching}
          />
        ) : (
          <DataTable
            rows={orders}
            columns={columns}
            rowKey={(r) => r.id}
            hidden={hiddenCols}
            sort={sort}
            onSortChange={setSort}
            onRowClick={(r) => setPreviewId(r.id)}
            selectedKey={previewId}
            loading={ordersQuery.isPending}
            caption={tl('clickRowHint')}
            empty={
              anyFilter ? (
                <EmptyState
                  icon={ClipboardList}
                  title={tl('nothingFound')}
                  description={tl('nothingFoundHint')}
                  action={
                    <Button variant="secondary" onClick={clearAll}>
                      {tl('clearFilters')}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={ClipboardList}
                  title={to('noOrders')}
                  description={to('noOrdersHint')}
                  action={
                    <Link
                      href="/sales/orders/new"
                      style={buttonStyle('primary')}
                    >
                      <Plus size={16} aria-hidden /> {to('newOrder')}
                    </Link>
                  }
                />
              )
            }
          />
        )}
        {orders.length < totalOrders && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 'var(--space-3)',
              padding: 'var(--space-4)',
              borderTop: '1px solid var(--color-border-light)',
            }}
          >
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--color-text-secondary)',
              }}
            >
              {to('shownOf', { shown: orders.length, total: totalOrders })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPageSize((n) => n + ORDERS_PAGE_SIZE)}
            >
              {to('showMore')}
            </Button>
          </div>
        )}
      </div>

      {preview &&
        (() => {
          const pm = getPaymentMetrics(preview);
          const sm = getShippingMetrics(preview);
          const delivery = getDeliveryInfo(preview);
          return (
            <Drawer
              icon={<FileText size={20} />}
              isOpen
              onClose={() => setPreviewId(null)}
              title={to('previewTitle', { number: preview.orderNumber })}
              description={`${preview.counterparty?.name ?? '—'} · ${formatDate(preview.createdAt)}`}
              size="md"
              footer={
                <div
                  style={{
                    display: 'flex',
                    gap: 'var(--space-2)',
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    width: '100%',
                  }}
                >
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setPickListOrder(preview as unknown as SalesOrderDetail)
                    }
                  >
                    <PackageCheck size={16} aria-hidden /> {to('pickList')}
                  </Button>
                  <Link
                    href={`/sales/orders/${preview.id}`}
                    style={buttonStyle('secondary')}
                  >
                    <ExternalLink size={16} aria-hidden /> {tl('openFull')}
                  </Link>
                  {preview.status !== 'CANCELLED' &&
                    preview.status !== 'COMPLETED' &&
                    pm.remainingAmount > 0 && (
                      <Button onClick={() => setPayOrder(preview)}>
                        <CreditCard size={16} aria-hidden /> {td('takePayment')}
                      </Button>
                    )}
                </div>
              }
            >
              <PreviewHead
                badges={
                  <>
                    {statusBadge(preview.status)}
                    {preview.status !== 'CANCELLED' && paymentBadge(preview)}
                    {preview.status !== 'CANCELLED' && shippingBadge(preview)}
                  </>
                }
                amount={formatCurrency(pm.totalAmount, locale, preview.currency)}
                caption={
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                  >
                    <PaidProgress
                      paid={pm.paidAmount}
                      total={pm.totalAmount}
                      label={tl('paidShare')}
                    />
                    <span>
                      {tl('paid')}:{' '}
                      {formatCurrency(pm.paidAmount, locale, preview.currency)}
                      {pm.remainingAmount > 0 && (
                        <>
                          {' · '}
                          <span className="rd-due">
                            {tl('due')}:{' '}
                            {formatCurrency(
                              pm.remainingAmount,
                              locale,
                              preview.currency,
                            )}
                          </span>
                        </>
                      )}
                      {pm.overpaidAmount > 0 && (
                        <>
                          {' · '}
                          <span>
                            {to('advanceBalance', {
                              amount: formatCurrency(
                                pm.overpaidAmount,
                                locale,
                                preview.currency,
                              ),
                            })}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                }
              />
              <Facts
                items={[
                  {
                    label: to('customer'),
                    value: preview.counterparty?.name ?? '—',
                  },
                  {
                    label: to('phone'),
                    value: preview.counterparty?.phone,
                    hidden: !preview.counterparty?.phone,
                  },
                  {
                    label: to('delivery'),
                    value: preview.deliveryDate
                      ? `${formatDate(preview.deliveryDate)}${
                          delivery.isOverdue
                            ? ` · ${to('daysOverdue', { days: delivery.daysOverdue })}`
                            : ''
                        }`
                      : '—',
                  },
                  { label: to('condition'), value: conditionText(preview) },
                  {
                    label: to('seller'),
                    value: preview.assignedSeller
                      ? `${preview.assignedSeller.firstName} ${preview.assignedSeller.lastName}`
                      : '—',
                  },
                  {
                    label: to('items'),
                    value:
                      sm.totalQty > 0
                        ? to('qtyProgress', {
                            shipped: sm.totalShippedQty,
                            total: sm.totalQty,
                          })
                        : String(preview.items?.length ?? 0),
                  },
                ]}
              />
              {nextStep(preview) && (
                <Button
                  variant="secondary"
                  style={{ width: '100%' }}
                  disabled={updatingOrderId === preview.id}
                  onClick={() =>
                    void runStatus(preview, nextStep(preview)!.status)
                  }
                >
                  {tr(`action.${nextStep(preview)!.status}`)}
                </Button>
              )}
            </Drawer>
          );
        })()}

      {payOrder && (
        <PaySalesOrderModal
          isOpen
          onClose={() => setPayOrder(null)}
          order={payOrder}
          onSuccess={refresh}
        />
      )}
      {dispatchOrder && (
        <PartialDispatchModal
          isOpen
          onClose={() => setDispatchOrder(null)}
          order={dispatchOrder}
          onSuccess={refresh}
        />
      )}
      {cancelOrder && (
        <CancelOrderModal
          isOpen
          onClose={() => setCancelOrder(null)}
          order={cancelOrder}
          onSuccess={refresh}
        />
      )}
      {pickListOrder && (
        <OrderPickListModal
          isOpen
          onClose={() => setPickListOrder(null)}
          order={pickListOrder}
        />
      )}
      {deliveryNoteOrder && (
        <OrderDeliveryNoteModal
          isOpen
          onClose={() => setDeliveryNoteOrder(null)}
          companyName={
            company?.name ? getLocalizedName(company.name, locale) : undefined
          }
          order={deliveryNoteOrder}
        />
      )}

      {/* Delete confirmation */}
      <Modal
        icon={<Trash2 size={20} />}
        tone="error"
        isOpen={Boolean(deleteConfirmOrder)}
        onClose={() => {
          if (!deleteLoading) setDeleteConfirmOrder(null);
        }}
        title={tr('buyurtmaniOchirish')}
        size="sm"
        footer={
          <>
            <Button
              data-dialog-cancel
              type="button"
              variant="secondary"
              onClick={() => setDeleteConfirmOrder(null)}
              disabled={deleteLoading}
            >
              {tr('bekorQilish2')}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteOrder}
              loading={deleteLoading}
              loadingText={tr('ochirilmoqda')}
            >
              {tr('haOchirish')}
            </Button>
          </>
        }
      >
        {deleteError && (
          <div
            role="alert"
            className="doc-banner is-error"
            style={{ marginBottom: 'var(--space-4)' }}
          >
            {deleteError}
          </div>
        )}
        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-text-secondary)',
            lineHeight: 1.5,
          }}
        >
          {deleteConfirmOrder &&
            tr('noBuyurtmaOchiriladiTovarlarVa', {
              orderNumber: String(deleteConfirmOrder.orderNumber),
            })}
        </p>
      </Modal>
    </div>
  );
}
