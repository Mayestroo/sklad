import { requiresExchangeRate } from '../../../shared/constants/currency.ts';

/**
 * Preview of sales invoice totals while the operator builds a sale.
 * Mirrors backend/src/modules/sales/sales-calculations.ts
 * (calculateSalesLineAmounts); the backend recomputes and is the source of
 * truth — this is display only.
 */

export interface DraftLine {
  quantity: number;
  unitPrice: number;
  /** Percent, 0..100. */
  discount: number;
  /** Percent, 0..100. */
  vatRate: number;
}

export interface DraftTotals {
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  total: number;
}

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function lineAmounts(line: DraftLine): DraftTotals {
  const subtotal = roundMoney(line.quantity * line.unitPrice);
  const discountAmount = roundMoney((subtotal * line.discount) / 100);
  const net = roundMoney(subtotal - discountAmount);
  const vatAmount = roundMoney((net * line.vatRate) / 100);
  return { subtotal, discountAmount, vatAmount, total: roundMoney(net + vatAmount) };
}

export function draftTotals(lines: DraftLine[]): DraftTotals {
  return lines.reduce<DraftTotals>(
    (acc, line) => {
      const a = lineAmounts(line);
      return {
        subtotal: roundMoney(acc.subtotal + a.subtotal),
        discountAmount: roundMoney(acc.discountAmount + a.discountAmount),
        vatAmount: roundMoney(acc.vatAmount + a.vatAmount),
        total: roundMoney(acc.total + a.total),
      };
    },
    { subtotal: 0, discountAmount: 0, vatAmount: 0, total: 0 },
  );
}

/**
 * Parses what the operator typed (comma or dot decimal, spaces as grouping).
 * Returns null for anything that is not a finite number — callers must
 * reject it, never default it (ADR 0022).
 */
export function parseDecimal(text: string): number | null {
  const cleaned = text.replace(/[\s ]/g, '').replace(',', '.');
  if (cleaned === '' || !/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export type DraftProblem =
  | 'noCustomer'
  | 'noWarehouse'
  | 'noLines'
  | 'badQuantity'
  | 'badPrice'
  | 'badDiscount'
  | 'noCurrency'
  | 'noExchangeRate';

/** What blocks saving the draft, in the order the operator should fix it. */
export function draftProblems(input: {
  counterpartyId: string | null;
  warehouseId: string | null;
  currency: string | null;
  exchangeRate: number | null;
  lines: DraftLine[];
}): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (!input.counterpartyId) problems.push('noCustomer');
  if (!input.warehouseId) problems.push('noWarehouse');
  if (!input.currency) problems.push('noCurrency');
  else if (requiresExchangeRate(input.currency) && !(input.exchangeRate && input.exchangeRate > 0)) {
    problems.push('noExchangeRate');
  }
  if (input.lines.length === 0) problems.push('noLines');
  if (input.lines.some((l) => !(l.quantity > 0))) problems.push('badQuantity');
  if (input.lines.some((l) => !(l.unitPrice >= 0) || !Number.isFinite(l.unitPrice))) {
    problems.push('badPrice');
  }
  if (input.lines.some((l) => !(l.discount >= 0 && l.discount <= 100))) problems.push('badDiscount');
  return problems;
}
