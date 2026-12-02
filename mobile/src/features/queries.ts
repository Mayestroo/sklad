import { useQuery } from '@tanstack/react-query';
import type { FullDashboard } from '@shared/types/dashboard';
import type { CashAccount, FinanceTransaction } from '@shared/types/finance';
import type { Product } from '@shared/types/inventory';
import type { PurchaseReceipt } from '@shared/types/purchases';
import type { Counterparty, SalesInvoice } from '@shared/types/sales';
import { api } from '@/lib/api';
import { listOf } from '@/lib/api-url';

export interface Warehouse {
  id: string;
  name: { uz?: string; ru?: string } | string;
  isActive?: boolean;
}

export interface ProductDetail extends Product {
  stockLevels?: {
    id: string;
    warehouseId: string;
    quantity: number;
    reservedQuantity: number;
    warehouse?: Warehouse;
  }[];
}

export interface SalesOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderDate: string;
  deliveryDate?: string | null;
  currency: string;
  totalAmount: number;
  paidAmount: number;
  comment?: string | null;
  warehouseId?: string | null;
  warehouse?: { id: string; name: string } | null;
  counterpartyId?: string;
  counterparty?: { id: string; name: string } | null;
  items?: {
    id: string;
    quantity: number;
    shippedQty?: number | null;
    unitPrice: number;
    totalPrice?: number;
    totalAmount?: number;
    product?: Product;
  }[];
}

export const keys = {
  dashboard: (from: string, to: string) => ['dashboard', from, to] as const,
  products: (search: string) => ['products', search] as const,
  product: (id: string) => ['product', id] as const,
  lowStock: ['products', 'low'] as const,
  invoices: (search: string, status: string, counterpartyId = '') => ['invoices', search, status, counterpartyId] as const,
  invoice: (id: string) => ['invoice', id] as const,
  orders: (search: string) => ['orders', search] as const,
  order: (id: string) => ['order', id] as const,
  counterparties: (search: string, filter: string, type: string) => ['counterparties', search, filter, type] as const,
  counterparty: (id: string) => ['counterparty', id] as const,
  accounts: ['cash-accounts'] as const,
  transactions: (accountId: string) => ['transactions', accountId] as const,
  warehouses: ['warehouses'] as const,
  purchases: (search: string, status: string, counterpartyId = '') => ['purchases', search, status, counterpartyId] as const,
  purchase: (id: string) => ['purchase', id] as const,
};

export function useDashboard(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: keys.dashboard(from, to),
    queryFn: () => api<FullDashboard>('/dashboard', { query: { date_from: from, date_to: to } }),
    enabled,
  });
}

export function useProducts(search: string) {
  return useQuery({
    queryKey: keys.products(search),
    queryFn: async () => listOf(await api<Product[] | { data: Product[] }>('/inventory/products', { query: { search } })),
    placeholderData: (prev) => prev,
  });
}

export function useProduct(id: string) {
  return useQuery({
    queryKey: keys.product(id),
    queryFn: () => api<ProductDetail>(`/inventory/products/${encodeURIComponent(id)}`),
  });
}

export function useLowStock(enabled = true) {
  return useQuery({
    queryKey: keys.lowStock,
    queryFn: async () => listOf(await api<Product[] | { data: Product[] }>('/inventory/products/low-stock')),
    enabled,
  });
}

export function useInvoices(search: string, status: string, counterpartyId = '') {
  return useQuery({
    queryKey: keys.invoices(search, status, counterpartyId),
    queryFn: async () =>
      listOf(
        await api<SalesInvoice[] | { data: SalesInvoice[] }>('/sales/invoices', {
          query: { search, status: status === 'ALL' ? undefined : status, counterpartyId: counterpartyId || undefined },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useInvoice(id: string) {
  return useQuery({
    queryKey: keys.invoice(id),
    queryFn: () => api<SalesInvoice>(`/sales/invoices/${encodeURIComponent(id)}`),
  });
}

export function useOrders(search: string, enabled = true) {
  return useQuery({
    queryKey: keys.orders(search),
    queryFn: async () =>
      listOf(await api<SalesOrder[] | { data: SalesOrder[] }>('/sales/orders', { query: { search, limit: 50 } })),
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: keys.order(id),
    queryFn: () => api<SalesOrder>(`/sales/orders/${encodeURIComponent(id)}`),
  });
}

export function useCounterparties(search: string, balanceFilter: 'all' | 'receivables' | 'payables', type = '') {
  return useQuery({
    queryKey: keys.counterparties(search, balanceFilter, type),
    queryFn: async () =>
      listOf(
        await api<Counterparty[] | { data: Counterparty[] }>('/sales/counterparties', {
          query: { search, balanceFilter: balanceFilter === 'all' ? undefined : balanceFilter, type: type || undefined },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useCounterparty(id: string) {
  return useQuery({
    queryKey: keys.counterparty(id),
    queryFn: () => api<Counterparty>(`/sales/counterparties/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

export function useCashAccounts(enabled = true) {
  return useQuery({
    queryKey: keys.accounts,
    queryFn: async () => listOf(await api<CashAccount[] | { data: CashAccount[] }>('/finance/accounts')),
    enabled,
  });
}

export function useTransactions(accountId = '', enabled = true) {
  return useQuery({
    queryKey: keys.transactions(accountId),
    queryFn: async () =>
      listOf(
        await api<{ data: FinanceTransaction[] }>('/finance/transactions', {
          query: { accountId: accountId || undefined, limit: 50, page: 1 },
        }),
      ),
    enabled,
  });
}

export function useWarehouses() {
  return useQuery({
    queryKey: keys.warehouses,
    queryFn: async () => listOf(await api<Warehouse[] | { data: Warehouse[] }>('/tenants/warehouses')),
    staleTime: 5 * 60_000,
  });
}

export function usePurchases(search: string, status: string, counterpartyId = '') {
  return useQuery({
    queryKey: keys.purchases(search, status, counterpartyId),
    queryFn: async () =>
      listOf(
        await api<PurchaseReceipt[] | { data: PurchaseReceipt[] }>('/purchases/receipts', {
          query: { search, status: status === 'ALL' ? undefined : status, counterpartyId: counterpartyId || undefined },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function usePurchase(id: string) {
  return useQuery({
    queryKey: keys.purchase(id),
    queryFn: () => api<PurchaseReceipt>(`/purchases/receipts/${encodeURIComponent(id)}`),
  });
}
