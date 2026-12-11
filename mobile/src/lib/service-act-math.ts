import { requiresExchangeRate } from '../../../shared/constants/currency.ts';

/**
 * Service act (xizmatlar dalolatnomasi) preview and checks. Mirrors
 * backend services.service.ts calculateItem: line = qty × price, VAT on top
 * at the line's rate. The backend recomputes and is the source of truth.
 */

export interface ActLine {
  quantity: number;
  unitPrice: number;
  /** Percent, 0..100. */
  vatRate: number;
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function actLineTotal(l: ActLine): { subtotal: number; vat: number; total: number } {
  const subtotal = l.quantity * l.unitPrice;
  const vat = (subtotal * l.vatRate) / 100;
  return { subtotal: round(subtotal), vat: round(vat), total: round(subtotal + vat) };
}

export function actTotals(lines: ActLine[]) {
  return lines.reduce(
    (acc, l) => {
      const t = actLineTotal(l);
      return { subtotal: round(acc.subtotal + t.subtotal), vat: round(acc.vat + t.vat), total: round(acc.total + t.total) };
    },
    { subtotal: 0, vat: 0, total: 0 },
  );
}

export type ActProblem =
  | 'noCounterparty'
  | 'noLines'
  | 'noName'
  | 'badQuantity'
  | 'badPrice'
  | 'badVat'
  | 'noCurrency'
  | 'noExchangeRate';

export function actProblems(input: {
  counterpartyId: string | null;
  currency: string | null;
  exchangeRate: number | null;
  lines: (ActLine & { name: string })[];
}): ActProblem[] {
  const problems: ActProblem[] = [];
  if (!input.counterpartyId) problems.push('noCounterparty');
  if (!input.currency) problems.push('noCurrency');
  else if (requiresExchangeRate(input.currency) && !(input.exchangeRate !== null && input.exchangeRate > 0)) problems.push('noExchangeRate');
  if (input.lines.length === 0) {
    problems.push('noLines');
    return problems;
  }
  if (input.lines.some((l) => !l.name.trim())) problems.push('noName');
  if (input.lines.some((l) => !(Number.isFinite(l.quantity) && l.quantity > 0))) problems.push('badQuantity');
  if (input.lines.some((l) => !(Number.isFinite(l.unitPrice) && l.unitPrice >= 0))) problems.push('badPrice');
  if (input.lines.some((l) => !(Number.isFinite(l.vatRate) && l.vatRate >= 0 && l.vatRate <= 100))) problems.push('badVat');
  return problems;
}

/** What is still owed on a posted act (never negative). */
export function actRemaining(act: { totalAmount: number | string; paidAmount: number | string }): number {
  return Math.max(0, round(Number(act.totalAmount) - Number(act.paidAmount)));
}
