import { useSyncExternalStore } from 'react';
import type { AllocationMethod, ExpenseType } from '@/lib/expense-math';
import type { PurchaseExpense } from './queries';
import type { Currency } from './sale-draft';

export interface ExpenseDraft {
  /** Set when the sheet edits a draft expense. */
  expenseId: string | null;
  receipt: { id: string; docNumber: string; currency: string; supplier: string } | null;
  counterparty: { id: string; name: string } | null;
  expenseType: ExpenseType;
  amountText: string;
  currency: Currency;
  rateText: string;
  /** Visible and editable, so 0 is a shown choice, not a hidden default. */
  vatText: string;
  method: AllocationMethod;
  isPaid: boolean;
  cashAccountId: string | null;
  comment: string;
}

const empty = (): ExpenseDraft => ({
  expenseId: null,
  receipt: null,
  counterparty: null,
  expenseType: 'TRANSPORT',
  amountText: '',
  currency: 'UZS',
  rateText: '',
  vatText: '0',
  method: 'BY_AMOUNT',
  isPaid: false,
  cashAccountId: null,
  comment: '',
});

/** The expense being composed (its pickers are separate routes in the sheet). */
let state: ExpenseDraft = empty();
const listeners = new Set<() => void>();

export const expenseDraft = {
  get: () => state,
  set(patch: Partial<ExpenseDraft>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  reset: () => expenseDraft.set(empty()),
  load(e: PurchaseExpense) {
    expenseDraft.set({
      expenseId: e.id,
      receipt: e.receipt
        ? { id: e.receipt.id, docNumber: e.receipt.docNumber, currency: e.receipt.currency, supplier: e.receipt.counterparty?.name ?? '' }
        : null,
      counterparty: e.counterparty ? { id: e.counterparty.id, name: e.counterparty.name } : null,
      expenseType: e.expenseType,
      amountText: String(e.amount),
      currency: e.currency === 'USD' ? 'USD' : 'UZS',
      rateText: e.currency !== 'UZS' ? String(e.exchangeRate) : '',
      vatText: String(e.vatRate ?? 0),
      method: e.allocationMethod,
      isPaid: e.isPaid,
      cashAccountId: e.cashAccountId,
      comment: e.comment ?? '',
    });
  },
};

export function useExpenseDraft(): ExpenseDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
