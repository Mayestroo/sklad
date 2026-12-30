// Dashboard Module Types

import type {
  CashAccount,
  FinanceSummaryByAccount,
  FinanceSummaryByCurrency,
  FinanceTransaction,
} from './finance';
import type { TopProductItem } from './analytics';

export interface DashboardFinanceKPIs {
  summaryByCurrency: FinanceSummaryByCurrency[];
  summaryByAccount: FinanceSummaryByAccount[];
  accounts: CashAccount[];
  profit: {
    grossProfit: number;
    netProfit: number;
    revenue: number;
    cogs: number;
  };
}

export interface SalesDynamic {
  period: string;
  amount: number;
}

export interface DashboardSalesKPIs {
  /** Total posted sales converted to UZS using each invoice's exchange rate. */
  totalSales: number;
  invoiceCount: number;
  /** Native-currency invoice totals, grouped without cross-currency addition. */
  byCurrency: Array<{ currency: string; amount: number }>;
  /** Sales dynamics converted to UZS. */
  dynamics: SalesDynamic[];
}

export interface TopDebtor {
  id: string;
  name: string;
  /** One row per counterparty and currency (ADR 0023). */
  currency: string;
  amount: number;
}

export interface CurrencyAmount {
  currency: string;
  amount: number;
}

export interface DashboardDebts {
  receivable: {
    total: number;
    count: number;
    topDebtors: TopDebtor[];
    byCurrency?: CurrencyAmount[];
    advancesByCurrency?: CurrencyAmount[];
  };
  payable: {
    total: number;
    count: number;
    topCreditors: TopDebtor[];
    byCurrency?: CurrencyAmount[];
    advancesByCurrency?: CurrencyAmount[];
  };
}

export interface CashFlowPoint {
  period: string;
  income: number;
  expense: number;
}

export interface CashFlowByCurrency {
  currency: string;
  series: CashFlowPoint[];
}

export interface DashboardCashFlow {
  seriesByCurrency: CashFlowByCurrency[];
  /** @deprecated use seriesByCurrency instead */
  series: CashFlowPoint[];
  granularity: 'day' | 'week' | 'month';
}

export interface FullDashboard {
  finance: DashboardFinanceKPIs;
  sales: DashboardSalesKPIs;
  debts: DashboardDebts;
  cashFlow: DashboardCashFlow;
  recentTransactions: FinanceTransaction[];
  /** Best-selling products of the period, by revenue converted to UZS. */
  topProducts: TopProductItem[];
}

export type DashboardPeriod =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

// ─── Unified Dashboard Summary Contract (TZ v1.2) ────────────────

export type DashboardWidgetResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'error'; error: string };

export interface DashboardCurrencyMetric {
  currency: string;
  amount: number;
  docCount: number;
  prevAmount: number;
}

export interface DashboardProfitCurrencyRow {
  currency: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpense: number;
  netProfit: number;
  prevNetProfit: number;
  /** True when batch cost (stored in UZS) was converted using the sale invoice's exchange rate. */
  costFxConverted: boolean;
}

export interface DashboardSummaryAccount {
  accountId: string;
  accountType: string;
  type: 'cash' | 'bank';
  name: { uz: string; ru: string };
  currency: string;
  balance: number;
  periodIn: number;
  periodOut: number;
}

export interface DashboardMoneyTotal {
  currency: string;
  amount: number;
  periodIn: number;
  periodOut: number;
}

export interface DashboardMoneySummary {
  accounts: DashboardSummaryAccount[];
  totalsByCurrency: DashboardMoneyTotal[];
  emptyAccountCount: number;
}

export interface DashboardSalesSummary {
  byCurrency: DashboardCurrencyMetric[];
  totalDocCount: number;
}

export interface DashboardProfitSummary {
  byCurrency: DashboardProfitCurrencyRow[];
}

export interface DashboardDebtsSummary {
  receivable: {
    byCurrency: DashboardCurrencyMetric[];
    count: number;
    allowed: boolean;
  };
  payable: {
    byCurrency: DashboardCurrencyMetric[];
    count: number;
    allowed: boolean;
  };
}

export type DashboardAttentionRule =
  | 'low_stock'
  | 'overdue_customer'
  | 'upcoming_supplier'
  | 'raw_material_no_price'
  | 'production_shortage'
  | 'accounting_mismatch';

export type DashboardAttentionSeverity = 'error' | 'warning';

export interface DashboardAttentionItem {
  id: string;
  rule: DashboardAttentionRule;
  severity: DashboardAttentionSeverity;
  count: number;
  amountsByCurrency?: CurrencyAmount[];
  href: string;
}

export interface DashboardAttentionSummary {
  items: DashboardAttentionItem[];
  totalCount: number;
}

export interface DashboardDynamicsPoint {
  date: string;
  sales: number;
  purchases: number;
}

export interface DashboardDynamicsCurrencySeries {
  currency: string;
  points: DashboardDynamicsPoint[];
  totalSales: number;
  totalPurchases: number;
}

export interface DashboardDynamicsSummary {
  byCurrency: DashboardDynamicsCurrencySeries[];
  includePurchases: boolean;
}

export interface DashboardRecentActivityItem {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  sourceDocType: string | null;
  sourceDocId: string | null;
  amount: number;
  currency: string;
  href: string;
}

export interface DashboardOnboardingSummary {
  show: boolean;
  steps: {
    openingBalances: boolean;
    products: boolean;
    firstSale: boolean;
  };
}

export interface DashboardSummaryPermissions {
  quickActions: {
    newSale: boolean;
    newReceipt: boolean;
    moneyInOut: boolean;
    newExpense: boolean;
    currencyExchange: boolean;
    transfer: boolean;
  };
}

export interface DashboardSettings {
  overdueCustomerDays: number;
  upcomingSupplierDays: number;
  showUzsEquivalentTooltip: boolean;
}

export interface DashboardSummaryResponse {
  generatedAt: string;
  rateDate: string | null;
  latestUsdRate?: number | null;
  showUzsEquivalentTooltip?: boolean;
  period: {
    from: string;
    to: string;
    prevFrom: string;
    prevTo: string;
  };
  widgets: {
    money: DashboardWidgetResult<DashboardMoneySummary> | null;
    sales: DashboardWidgetResult<DashboardSalesSummary> | null;
    profit: DashboardWidgetResult<DashboardProfitSummary> | null;
    debts: DashboardWidgetResult<DashboardDebtsSummary> | null;
    attention: DashboardWidgetResult<DashboardAttentionSummary> | null;
    dynamics: DashboardWidgetResult<DashboardDynamicsSummary> | null;
    topProducts?: DashboardWidgetResult<TopProductItem[]> | null;
    recentActivity: DashboardWidgetResult<DashboardRecentActivityItem[]> | null;
    onboarding: DashboardWidgetResult<DashboardOnboardingSummary> | null;
  };
  permissions: DashboardSummaryPermissions;
}
