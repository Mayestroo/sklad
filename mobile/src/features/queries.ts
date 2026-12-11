import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  AccountingReport,
  AccountingReportType,
  AccountingSummary,
  JournalEntry,
  JournalEntryPage,
  TrialBalanceReport,
} from '@shared/types/accounting';
import type {
  CategoryBreakdownItem,
  FinancialRatios,
  KpiSummary,
  SalesTrendDataPoint,
  TopClientItem,
  TopProductItem,
} from '@shared/types/analytics';
import type { FullDashboard } from '@shared/types/dashboard';
import type { CashAccount, FinanceTransaction } from '@shared/types/finance';
import type { Category, InventoryDocument, Product, StockTransfer } from '@shared/types/inventory';
import type { PurchaseReceipt } from '@shared/types/purchases';
import type { Counterparty, SalesInvoice, SalesReturn } from '@shared/types/sales';
import type { ReturnableItem } from '@/lib/sales-return-math';
import { api } from '@/lib/api';
import { listOf } from '@/lib/api-url';
import { type SupportedCurrency } from '@shared/constants/currency';

export interface Warehouse {
  id: string;
  name: { uz?: string; ru?: string } | string;
  isActive?: boolean;
  /** The tenant's warehouse for defective returned goods. */
  isDefect?: boolean;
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
  exchangeRate?: number | null;
  paymentCondition?: string | null;
  requiredPaymentPercent?: number | null;
  totalAmount: number;
  paidAmount: number;
  comment?: string | null;
  warehouseId?: string | null;
  warehouse?: { id: string; name: string } | null;
  counterpartyId?: string;
  counterparty?: { id: string; name: string } | null;
  items?: {
    id: string;
    productId: string;
    quantity: number;
    shippedQty?: number | null;
    unitPrice: number;
    /** Percent, 0..100. */
    discount?: number | null;
    vatRate?: number | null;
    totalPrice?: number;
    totalAmount?: number;
    product?: Product;
  }[];
}

/**
 * Lists load the newest page only; older documents are reached by search
 * (`?limit` is honoured by the API, the web app still gets whole lists).
 */
export const LIST_PAGE = 100;

export const keys = {
  dashboard: (from: string, to: string) => ['dashboard', from, to] as const,
  products: (search: string, all = false) => ['products', search, all] as const,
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
  returns: (search = '', status = 'ALL') => ['sales-returns', search, status] as const,
  salesReturn: (id: string) => ['sales-return', id] as const,
  returnable: (invoiceId: string) => ['returnable', invoiceId] as const,
  priceLists: ['price-lists'] as const,
  priceList: (id: string) => ['price-lists', id] as const,
  transfers: (status: string, search = '') => ['transfers', status, search] as const,
  transfer: (id: string) => ['transfer', id] as const,
  inventoryDocs: (type: string) => ['inventory-docs', type] as const,
  inventoryDoc: (id: string) => ['inventory-doc', id] as const,
  categories: ['categories'] as const,
  deals: (stage: string, search: string) => ['deals', stage, search] as const,
  deal: (id: string) => ['deal', id] as const,
  dealSummary: ['deals', 'summary'] as const,
  serviceActs: (type: string, status: string, search: string) => ['service-acts', type, status, search] as const,
  serviceAct: (id: string) => ['service-act', id] as const,
  productionDocs: (statuses: string, search: string) => ['production-docs', statuses, search] as const,
  productionDoc: (id: string) => ['production-doc', id] as const,
  expenses: (status: string, search: string) => ['purchase-expenses', status, search] as const,
  expense: (id: string) => ['purchase-expense', id] as const,
  recipes: ['production-recipes', 'active'] as const,
  recipePreview: (id: string, qty: number, warehouseId: string) => ['recipe-preview', id, qty, warehouseId] as const,
  analytics: (what: string, range: string) => ['analytics', what, range] as const,
  accountingSummary: (from: string, to: string) => ['accounting', 'summary', from, to] as const,
  trialBalance: (from: string, to: string) => ['accounting', 'trial-balance', from, to] as const,
  accountingReport: (type: string, from: string, to: string) => ['accounting', 'report', type, from, to] as const,
  journal: (filter: JournalFilter) => ['accounting', 'journal', filter] as const,
  journalEntry: (id: string) => ['accounting', 'entry', id] as const,
};

export function useDashboard(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: keys.dashboard(from, to),
    queryFn: () => api<FullDashboard>('/dashboard', { query: { date_from: from, date_to: to } }),
    enabled,
  });
}

/** `all`: the whole catalogue (price-list editing filters priced / unpriced on the phone). */
export function useProducts(search: string, all = false) {
  return useQuery({
    queryKey: keys.products(search, all),
    queryFn: async () =>
      listOf(
        await api<Product[] | { data: Product[] }>('/inventory/products', {
          query: { search: search || undefined, limit: all ? undefined : LIST_PAGE },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useProduct(id: string) {
  return useQuery({
    queryKey: keys.product(id),
    queryFn: () => api<ProductDetail>(`/inventory/products/${encodeURIComponent(id)}`),
    enabled: !!id,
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
          query: {
            search: search || undefined,
            status: status === 'ALL' ? undefined : status,
            counterpartyId: counterpartyId || undefined,
            limit: LIST_PAGE,
          },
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

export function useOrder(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.order(id),
    queryFn: () => api<SalesOrder>(`/sales/orders/${encodeURIComponent(id)}`),
    enabled: enabled && !!id,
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
          query: {
            search: search || undefined,
            status: status === 'ALL' ? undefined : status,
            counterpartyId: counterpartyId || undefined,
            limit: LIST_PAGE,
          },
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

/** Search matches the return number, the customer and the invoice number (server side). */
export function useSalesReturns(search: string, status: string, enabled = true) {
  return useQuery({
    queryKey: keys.returns(search, status),
    queryFn: async () =>
      listOf(
        await api<SalesReturn[] | { data: SalesReturn[] }>('/sales/returns', {
          query: { search: search || undefined, status: status === 'ALL' ? undefined : status, limit: LIST_PAGE },
        }),
      ),
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function useSalesReturn(id: string) {
  return useQuery({
    queryKey: keys.salesReturn(id),
    queryFn: () => api<SalesReturn>(`/sales/returns/${encodeURIComponent(id)}`),
  });
}

export function useReturnableItems(invoiceId: string) {
  return useQuery({
    queryKey: keys.returnable(invoiceId),
    queryFn: () => api<ReturnableItem[]>(`/sales/invoices/${encodeURIComponent(invoiceId)}/returnable-items`),
    enabled: !!invoiceId,
  });
}

export interface PriceList {
  id: string;
  name: { uz?: string; ru?: string } | string;
  currency: string;
  isDefault: boolean;
  isActive: boolean;
  prices?: { id: string; productId: string; price: number }[];
}

/** Active price lists with their prices (the endpoint returns every price of every list). */
export function usePriceLists(enabled = true) {
  return useQuery({
    queryKey: keys.priceLists,
    queryFn: async () => listOf(await api<PriceList[] | { data: PriceList[] }>('/sales/price-lists')),
    enabled,
  });
}

/** Search matches the transfer number or the comment (server side). */
export function useTransfers(status: string, search = '') {
  return useQuery({
    queryKey: keys.transfers(status, search),
    queryFn: async () =>
      listOf(
        await api<StockTransfer[] | { data: StockTransfer[] }>('/inventory/transfers', {
          query: { status, search: search || undefined, limit: LIST_PAGE },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useTransfer(id: string) {
  return useQuery({
    queryKey: keys.transfer(id),
    queryFn: () => api<StockTransfer>(`/inventory/transfers/${encodeURIComponent(id)}`),
  });
}

export function useInventoryDocs(type: string) {
  return useQuery({
    queryKey: keys.inventoryDocs(type),
    queryFn: async () =>
      listOf(
        await api<InventoryDocument[] | { data: InventoryDocument[] }>('/inventory/documents', {
          query: { type: type === 'ALL' ? undefined : type, limit: LIST_PAGE },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useInventoryDoc(id: string) {
  return useQuery({
    queryKey: keys.inventoryDoc(id),
    queryFn: () => api<InventoryDocument>(`/inventory/documents/${encodeURIComponent(id)}`),
  });
}

export function useCategories(enabled = true) {
  return useQuery({
    queryKey: keys.categories,
    queryFn: async () => listOf(await api<Category[] | { data: Category[] }>('/inventory/categories')),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** One price list with light prices (GET /sales/price-lists/:id). */
export function usePriceList(id: string) {
  return useQuery({
    queryKey: keys.priceList(id),
    queryFn: () => api<PriceList>(`/sales/price-lists/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

export const DEAL_STAGES = ['LEAD', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];

export interface Deal {
  id: string;
  title: string;
  stage: DealStage;
  amount: number;
  /** Null only on legacy deals saved before the column existed. */
  currency: SupportedCurrency | null;
  counterpartyId: string;
  counterparty?: { id: string; name: string } | null;
  assignedUser?: { id: string; firstName: string; lastName: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface DealStageSummary {
  stage: DealStage;
  count: number;
  totals: { currency: string; amount: number }[];
}

export function useDeals(stage: string, search: string) {
  return useQuery({
    queryKey: keys.deals(stage, search),
    queryFn: async () =>
      listOf(
        await api<Deal[] | { data: Deal[] }>('/sales/deals', {
          query: { stage: stage || undefined, search: search || undefined, limit: LIST_PAGE },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useDeal(id: string) {
  return useQuery({
    queryKey: keys.deal(id),
    queryFn: () => api<Deal>(`/sales/deals/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

export function useDealSummary() {
  return useQuery({
    queryKey: keys.dealSummary,
    queryFn: () => api<DealStageSummary[]>('/sales/deals/summary'),
  });
}

export type ServiceActType = 'PROVIDED' | 'RECEIVED';

export interface ServiceActItem {
  id: string;
  productId: string | null;
  serviceName: string;
  description: string | null;
  unit: string | null;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  vatAmount?: number;
  totalAmount?: number;
}

export interface ServiceAct {
  id: string;
  actNumber: string;
  type: ServiceActType;
  status: 'DRAFT' | 'POSTED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  actDate: string;
  currency: string;
  exchangeRate: number;
  externalNumber: string | null;
  notes: string | null;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  paidAmount: number;
  counterpartyId: string;
  counterparty?: { id: string; name: string; type?: string } | null;
  items?: ServiceActItem[];
  /** Detail only: linked finance payments. */
  payments?: { id: string; amount: number; currency: string; transactionDate: string; account?: { name: unknown } | null }[];
}

/** The endpoint answers { items, total, ... }; newest first. */
export function useServiceActs(type: ServiceActType, status: string, search: string) {
  return useQuery({
    queryKey: keys.serviceActs(type, status, search),
    queryFn: async () => {
      const res = await api<{ items: ServiceAct[] }>('/services', {
        query: { type, status: status === 'ALL' ? undefined : status, search: search || undefined, limit: LIST_PAGE },
      });
      return res.items ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export function useServiceAct(id: string) {
  return useQuery({
    queryKey: keys.serviceAct(id),
    queryFn: () => api<ServiceAct>(`/services/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

type Named = { uz?: string; ru?: string } | string;

export interface ProductionMaterialLine {
  id: string;
  productId: string;
  product?: { id: string; name: Named; sku?: string; unitOfMeasure?: string } | null;
  plannedQuantity: number;
  actualQuantity: number | null;
  unitCost: number;
  totalCost: number;
  unitOfMeasure: string | null;
}

export interface ProductionDoc {
  id: string;
  docNumber: string;
  docDate: string;
  status: string;
  productId: string;
  product?: { id: string; name: Named; sku?: string; unitOfMeasure?: string } | null;
  warehouse?: { id: string; name: Named } | null;
  outputWarehouse?: { id: string; name: Named } | null;
  plannedQuantity: number;
  producedQuantity: number | null;
  productUnit: string | null;
  plannedMaterialCost: number;
  actualMaterialCost: number;
  extraCost: number;
  totalCost: number;
  unitCost: number;
  /** What the card shows as the cost for the current status (server-computed). */
  displayCost?: number;
  note: string | null;
  cancelReason: string | null;
  materials?: ProductionMaterialLine[];
  extraCosts?: { id: string; costType: string; amount: number; comment: string | null }[];
}

export interface Recipe {
  id: string;
  productId: string;
  product: { id: string; name: Named; sku?: string; unitOfMeasure?: string };
  outputQuantity: number;
  isActive: boolean;
  items: { id: string; productId: string; quantity: number; unit?: string | null }[];
}

export interface RecipePreview {
  outputQuantity: number;
  plannedMaterialCost: number;
  materials: {
    productId: string;
    product: { name: Named; unitOfMeasure?: string };
    plannedQuantity: number;
    unit?: string | null;
    freeQuantity: number;
    shortage: number;
    estimatedTotalCost: number;
    hasPrice: boolean;
  }[];
}

/** `statuses`: comma-separated ManufacturingStatus values. Answer is { items, stats, ... }. */
export function useProductionDocs(statuses: string, search: string, enabled = true) {
  return useQuery({
    queryKey: keys.productionDocs(statuses, search),
    queryFn: async () => {
      const res = await api<{ items: ProductionDoc[] }>('/production/documents', {
        query: { status: statuses, search: search || undefined, pageSize: LIST_PAGE },
      });
      return res.items ?? [];
    },
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function useProductionDoc(id: string) {
  return useQuery({
    queryKey: keys.productionDoc(id),
    queryFn: () => api<ProductionDoc>(`/production/documents/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

export function useActiveRecipes() {
  return useQuery({
    queryKey: keys.recipes,
    queryFn: async () => listOf(await api<Recipe[] | { data: Recipe[] }>('/production/recipes', { query: { status: 'active' } })),
  });
}

/** Materials needed for `qty` of the recipe's product from one warehouse, with shortages and cost estimate. */
export function useRecipePreview(id: string, qty: number | null, warehouseId: string | null) {
  return useQuery({
    queryKey: keys.recipePreview(id, qty ?? 0, warehouseId ?? ''),
    queryFn: () =>
      api<RecipePreview>(`/production/recipes/${encodeURIComponent(id)}/preview`, {
        query: { quantity: qty!, warehouseId: warehouseId! },
      }),
    enabled: !!id && !!warehouseId && qty !== null && qty > 0,
    placeholderData: (prev) => prev,
  });
}

export interface ExpenseAllocationLine {
  receiptItemId: string;
  productId: string;
  productName: Named | null | undefined;
  unitOfMeasure: string;
  quantity: number;
  /** Share in the expense currency. */
  allocatedAmount: number;
  /** Receipt currency, per unit. */
  initialLandedCost: number;
  newLandedCost: number;
  costIncreasePercent: number;
}

export interface ExpenseAllocationPreview {
  currency: string;
  receiptCurrency: string;
  expenseAmount: number;
  items: ExpenseAllocationLine[];
}

export interface PurchaseExpense {
  id: string;
  docNumber: string;
  docDate: string;
  status: 'DRAFT' | 'POSTED' | 'CANCELLED';
  expenseType: 'TRANSPORT' | 'CUSTOMS' | 'BROKER' | 'INSURANCE' | 'OTHER';
  counterpartyId: string;
  counterparty?: { id: string; name: string } | null;
  receiptId: string;
  receipt?: { id: string; docNumber: string; currency: string; counterparty?: { name: string } | null } | null;
  amount: number;
  currency: string;
  exchangeRate: number;
  vatRate: number;
  vatAmount: number;
  allocationMethod: 'BY_AMOUNT' | 'BY_QUANTITY' | 'BY_WEIGHT';
  isPaid: boolean;
  cashAccountId: string | null;
  cashAccount?: { id: string; name: Named; currency: string } | null;
  comment: string | null;
  items?: {
    id: string;
    receiptItemId: string;
    productId: string;
    product?: { name: Named; unitOfMeasure?: string } | null;
    allocatedAmount: number;
    initialLandedCost: number;
    newLandedCost: number;
    remainingQuantity: number;
    soldQuantity: number;
  }[];
}

/** The endpoint answers { items, total, stats }; newest first. */
export function usePurchaseExpenses(status: string, search: string) {
  return useQuery({
    queryKey: keys.expenses(status, search),
    queryFn: async () => {
      const res = await api<{ items: PurchaseExpense[] }>('/purchases/additional-expenses', {
        query: { status: status === 'ALL' ? undefined : status, search: search || undefined, limit: LIST_PAGE },
      });
      return res.items ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export function usePurchaseExpense(id: string) {
  return useQuery({
    queryKey: keys.expense(id),
    queryFn: () => api<PurchaseExpense>(`/purchases/additional-expenses/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

// ── Reports (stage 5): read-only analytics and accounting ──────────────────

/** Analytics of posted documents for a period; amounts are UZS at each document's rate. */
export function useAnalytics(range: string) {
  const q = { range };
  return {
    kpi: useQuery({ queryKey: keys.analytics('kpi', range), queryFn: () => api<KpiSummary>('/analytics/kpi', { query: q }) }),
    trend: useQuery({
      queryKey: keys.analytics('trend', range),
      queryFn: () => api<SalesTrendDataPoint[]>('/analytics/sales-trend', { query: q }),
    }),
    products: useQuery({
      queryKey: keys.analytics('products', range),
      queryFn: () => api<TopProductItem[]>('/analytics/top-products', { query: { ...q, limit: 10 } }),
    }),
    clients: useQuery({
      queryKey: keys.analytics('clients', range),
      queryFn: () => api<TopClientItem[]>('/analytics/top-clients', { query: { ...q, limit: 10 } }),
    }),
    categories: useQuery({
      queryKey: keys.analytics('categories', range),
      queryFn: () => api<CategoryBreakdownItem[]>('/analytics/categories', { query: q }),
    }),
    ratios: useQuery({ queryKey: keys.analytics('ratios', 'year'), queryFn: () => api<FinancialRatios>('/analytics/ratios') }),
  };
}

export function useAccountingSummary(from: string, to: string) {
  return useQuery({
    queryKey: keys.accountingSummary(from, to),
    queryFn: () => api<AccountingSummary>('/accounting/summary', { query: { from, to } }),
    placeholderData: (prev) => prev,
  });
}

export function useTrialBalance(from: string, to: string) {
  return useQuery({
    queryKey: keys.trialBalance(from, to),
    queryFn: () => api<TrialBalanceReport>('/accounting/trial-balance', { query: { from, to } }),
    placeholderData: (prev) => prev,
  });
}

export function useAccountingReport<T extends AccountingReport>(type: AccountingReportType, from: string, to: string) {
  return useQuery({
    queryKey: keys.accountingReport(type, from, to),
    queryFn: () => api<T>(`/accounting/reports/${type}`, { query: { from, to } }),
    placeholderData: (prev) => prev,
  });
}

export interface JournalFilter {
  /** A source group (sales, purchases, …) or empty for all. */
  source: string;
  q: string;
  /** One code or several, comma-separated (a card's accounts). */
  accountCode: string;
  from: string;
  to: string;
}

export const JOURNAL_PAGE = 50;

/** Movements, newest first, loaded page by page as the list scrolls. */
export function useJournal(filter: JournalFilter) {
  return useInfiniteQuery({
    queryKey: keys.journal(filter),
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<JournalEntryPage>('/accounting/journal', {
        query: {
          source: filter.source || undefined,
          q: filter.q || undefined,
          accountCode: filter.accountCode || undefined,
          from: filter.from || undefined,
          to: filter.to || undefined,
          page: pageParam,
          pageSize: JOURNAL_PAGE,
        },
      }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}

export function useJournalEntry(id: string) {
  return useQuery({
    queryKey: keys.journalEntry(id),
    queryFn: () => api<JournalEntry>(`/accounting/journal/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}
