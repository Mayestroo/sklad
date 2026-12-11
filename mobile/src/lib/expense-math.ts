import { requiresExchangeRate } from '../../../shared/constants/currency.ts';

/**
 * Purchase additional expense (transport, customs…) checks. Mirrors backend
 * additional-expenses.service.ts: amount > 0, a foreign currency needs a
 * rate, VAT is included in the amount, a paid expense needs a cash account
 * in the expense currency (ADR 0022 / 0023). The server checks again.
 */
export const EXPENSE_TYPES = ['TRANSPORT', 'CUSTOMS', 'BROKER', 'INSURANCE', 'OTHER'] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];
export const ALLOCATION_METHODS = ['BY_AMOUNT', 'BY_QUANTITY', 'BY_WEIGHT'] as const;
export type AllocationMethod = (typeof ALLOCATION_METHODS)[number];

export type ExpenseProblem =
  | 'noReceipt'
  | 'noCounterparty'
  | 'badAmount'
  | 'noCurrency'
  | 'noExchangeRate'
  | 'badVat'
  | 'noAccount';

export function expenseProblems(input: {
  receiptId: string | null;
  counterpartyId: string | null;
  amount: number | null;
  currency: string | null;
  exchangeRate: number | null;
  vatRate: number | null;
  isPaid: boolean;
  cashAccountId: string | null;
}): ExpenseProblem[] {
  const problems: ExpenseProblem[] = [];
  if (!input.receiptId) problems.push('noReceipt');
  if (!input.counterpartyId) problems.push('noCounterparty');
  if (!(input.amount !== null && input.amount > 0)) problems.push('badAmount');
  if (!input.currency) problems.push('noCurrency');
  else if (requiresExchangeRate(input.currency) && !(input.exchangeRate !== null && input.exchangeRate > 0)) problems.push('noExchangeRate');
  if (!(input.vatRate !== null && input.vatRate >= 0 && input.vatRate <= 100)) problems.push('badVat');
  if (input.isPaid && !input.cashAccountId) problems.push('noAccount');
  return problems;
}

/** VAT included in the amount, as the backend stores it: amount × r / (100 + r). */
export function includedVat(amount: number, vatRate: number): number {
  if (!(amount > 0) || !(vatRate > 0)) return 0;
  return Math.round(((amount * vatRate) / (100 + vatRate)) * 100) / 100;
}
