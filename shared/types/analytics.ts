import type { LedgerCurrency } from '../constants/currency';
import { TranslatableField } from './i18n';

export interface KpiSummary {
  totalRevenue: number;
  totalRevenueByCurrency: Array<{ currency: string; amount: number }>;
  grossProfit: number;
  grossProfitByCurrency: Array<{ currency: string; amount: number }>;
  netProfitMargin: number;
  totalAccountsReceivable: number; // Debitorlik
  totalAccountsPayable: number;    // Kreditorlik
  receivablesByCurrency: Array<{ currency: string; amount: number }>;
  payablesByCurrency: Array<{ currency: string; amount: number }>;
  /** COGS of the period, UZS. */
  totalCogs: number;
  inventoryValuation: number;      // Ombor qiymati (FIFO landed cost)
  inventoryCurrency: 'UZS';
  currency: string;
}

export interface SalesTrendDataPoint {
  period: string; // e.g. "2026-01" or "Mon"
  /** Amounts are converted at each invoice's posted rate (ADR 0023). */
  currency: LedgerCurrency;
  revenue: number;
  cogs: number;
  profit: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: TranslatableField;
  currency: LedgerCurrency;
  revenue: number;
  percentage: number;
}

export interface TopProductItem {
  productId: string;
  productName: TranslatableField;
  sku: string;
  totalQuantity: number;
  currency: LedgerCurrency;
  /** Total revenue converted to UZS (used for ranking across mixed currencies). */
  totalRevenue: number;
  /** Native-currency revenue breakdown (never converts USD sales to UZS). */
  revenueByCurrency?: Array<{ currency: string; amount: number }>;
  unitOfMeasure: string;
}

/** GET /analytics/top-clients — posted invoices, ranked by UZS equivalent. */
export interface TopClientItem {
  counterpartyId: string;
  name: string;
  inn?: string | null;
  invoiceCount: number;
  currency: LedgerCurrency;
  /** Total spent converted to UZS (used for ranking across mixed currencies). */
  totalSpent: number;
  /** Native-currency spend breakdown (never converts USD sales to UZS). */
  spentByCurrency?: Array<{ currency: string; amount: number }>;
}

export interface FinancialRatios {
  currency: LedgerCurrency;
  /** null when it cannot be computed honestly (e.g. debts in USD). */
  workingCapital: number | null;
  inventoryTurnoverDays: number | null;
  arCollectionDays: number | null;
}
