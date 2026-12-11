import { LEDGER_CURRENCY, isSupportedCurrency, requiresExchangeRate } from '../../../shared/constants/currency.ts';

/**
 * Preview of purchase receipt totals while the operator builds a receipt.
 * Mirrors PurchasesService.createReceipt (backend/src/modules/purchases/
 * purchases.service.ts): unlike sales, the line discount is an AMOUNT in the
 * document currency, not a percent. The backend recomputes and is the source
 * of truth — this is display only.
 */

export interface PurchaseDraftLine {
  quantity: number;
  unitPrice: number;
  /** Amount in the document currency. */
  discount: number;
  /** Percent, 0..100. */
  vatRate: number;
}

export interface PurchaseTotals {
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  total: number;
}

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function purchaseLineAmounts(line: PurchaseDraftLine): PurchaseTotals {
  const subtotal = line.quantity * line.unitPrice;
  const afterDiscount = Math.max(0, subtotal - line.discount);
  const vatAmount = (afterDiscount * line.vatRate) / 100;
  return {
    subtotal: roundMoney(subtotal),
    discountAmount: roundMoney(line.discount),
    vatAmount: roundMoney(vatAmount),
    total: roundMoney(afterDiscount + vatAmount),
  };
}

export function purchaseTotals(lines: PurchaseDraftLine[]): PurchaseTotals {
  let subtotal = 0;
  let discountAmount = 0;
  let vatAmount = 0;
  for (const line of lines) {
    const s = line.quantity * line.unitPrice;
    subtotal += s;
    discountAmount += line.discount;
    vatAmount += (Math.max(0, s - line.discount) * line.vatRate) / 100;
  }
  return {
    subtotal: roundMoney(subtotal),
    discountAmount: roundMoney(discountAmount),
    vatAmount: roundMoney(vatAmount),
    total: roundMoney(subtotal - discountAmount + vatAmount),
  };
}

/**
 * The unit price a purchase line starts with: the product's reference cost
 * converted into the document currency. Null when it cannot be converted
 * (unknown cost currency, or a needed rate is missing) — the operator then
 * types the price; it is never guessed (ADR 0022). Same rule as the web
 * convertCostPriceToDocumentCurrency (frontend/src/lib/inventory-cost.ts).
 */
export function costInDocumentCurrency(
  cost: { costPrice?: number | string | null; costPriceCurrency?: string | null; costPriceExchangeRate?: number | string | null },
  documentCurrency: string,
  documentRate: number | null,
): number | null {
  const amount = Number(cost.costPrice);
  const costCurrency = cost.costPriceCurrency;
  const supported = (c: string | null | undefined) => isSupportedCurrency(c);
  if (cost.costPrice == null || !Number.isFinite(amount) || amount <= 0) return null;
  if (!supported(costCurrency) || !supported(documentCurrency)) return null;
  if (costCurrency === documentCurrency) return roundMoney(amount);
  const costRate = Number(cost.costPriceExchangeRate);
  if (costCurrency === 'USD' && !(costRate > 0)) return null;
  if (documentCurrency === 'USD' && !(documentRate && documentRate > 0)) return null;
  const inUzs = costCurrency === LEDGER_CURRENCY ? amount : amount * costRate;
  return roundMoney(documentCurrency === LEDGER_CURRENCY ? inUzs : inUzs / documentRate!);
}

export type PurchaseProblem =
  | 'noSupplier'
  | 'noWarehouse'
  | 'noLines'
  | 'badQuantity'
  | 'badPrice'
  | 'badDiscount'
  | 'noCurrency'
  | 'noExchangeRate';

/** What blocks saving the receipt, in the order the operator should fix it. */
export function purchaseProblems(input: {
  counterpartyId: string | null;
  warehouseId: string | null;
  currency: string | null;
  exchangeRate: number | null;
  lines: PurchaseDraftLine[];
}): PurchaseProblem[] {
  const problems: PurchaseProblem[] = [];
  if (!input.counterpartyId) problems.push('noSupplier');
  if (!input.warehouseId) problems.push('noWarehouse');
  if (!input.currency) problems.push('noCurrency');
  else if (requiresExchangeRate(input.currency) && !(input.exchangeRate && input.exchangeRate > 0)) {
    problems.push('noExchangeRate');
  }
  if (input.lines.length === 0) problems.push('noLines');
  if (input.lines.some((l) => !(l.quantity >= 0.001))) problems.push('badQuantity');
  if (input.lines.some((l) => !(l.unitPrice >= 0) || !Number.isFinite(l.unitPrice))) problems.push('badPrice');
  // A discount cannot exceed the line amount (the backend would clamp it to zero silently).
  if (input.lines.some((l) => !(l.discount >= 0) || l.discount > l.quantity * l.unitPrice + 0.005)) {
    problems.push('badDiscount');
  }
  return problems;
}

/** What is left to pay on a posted receipt; never negative. */
export function receiptRemaining(r: { totalAmount: number | string; paidAmount: number | string }): number {
  return Math.max(0, roundMoney(Number(r.totalAmount) - Number(r.paidAmount)));
}

/**
 * Whether a product can be on a purchase receipt: services are not stocked,
 * and a finished product is made, not bought (backend assertPurchasableProducts).
 */
export function isPurchasable(p: { type?: string | null }): boolean {
  return p.type !== 'SERVICE' && p.type !== 'FINISHED_PRODUCT';
}
