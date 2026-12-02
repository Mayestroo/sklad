import { useSyncExternalStore } from 'react';
import { parseDecimal, type DraftLine } from '@/lib/sale-draft-math';

/** Same options as the web CURRENCY_OPTIONS (ADR 0010). */
export const CURRENCIES = ['UZS', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface SaleLine {
  key: string;
  productId: string;
  name: string;
  unit: string;
  qtyText: string;
  priceText: string;
  discountText: string;
  vatRate: number;
}

export interface SaleDraft {
  counterparty: { id: string; name: string } | null;
  warehouseId: string | null;
  currency: Currency;
  rateText: string;
  comment: string;
  lines: SaleLine[];
}

const empty = (): SaleDraft => ({
  counterparty: null,
  warehouseId: null,
  currency: 'UZS',
  rateText: '',
  comment: '',
  lines: [],
});

/**
 * The sale being composed. A module store (not component state) because the
 * form and its picker screens are separate routes inside the sheet.
 */
let state: SaleDraft = empty();
const listeners = new Set<() => void>();
let seq = 0;

function set(next: Partial<SaleDraft>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const saleDraft = {
  get: () => state,
  reset: () => set(empty()),
  setCustomer: (counterparty: SaleDraft['counterparty']) => set({ counterparty }),
  setWarehouse: (warehouseId: string) => set({ warehouseId }),
  setCurrency: (currency: Currency) => set({ currency }),
  setRate: (rateText: string) => set({ rateText }),
  setComment: (comment: string) => set({ comment }),
  /** Adds a product, or one more unit of it when it is already on the sale. */
  addProduct(p: { id: string; name: string; unit: string; vatRate: number }, price: number | null) {
    const existing = state.lines.find((l) => l.productId === p.id);
    if (existing) {
      const qty = parseDecimal(existing.qtyText) ?? 0;
      saleDraft.updateLine(existing.key, { qtyText: String(qty + 1) });
      return;
    }
    set({
      lines: [
        ...state.lines,
        {
          key: `l${++seq}`,
          productId: p.id,
          name: p.name,
          unit: p.unit,
          qtyText: '1',
          // No price found: leave it empty so the operator must type one (ADR 0022).
          priceText: price === null ? '' : String(price),
          discountText: '',
          vatRate: p.vatRate,
        },
      ],
    });
  },
  updateLine: (key: string, patch: Partial<SaleLine>) =>
    set({ lines: state.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
  removeLine: (key: string) => set({ lines: state.lines.filter((l) => l.key !== key) }),
};

export function useSaleDraft(): SaleDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Numbers for the totals preview; unparsable input becomes NaN (caught by draftProblems). */
export function toDraftLines(lines: SaleLine[]): DraftLine[] {
  return lines.map((l) => ({
    quantity: parseDecimal(l.qtyText) ?? NaN,
    unitPrice: parseDecimal(l.priceText) ?? NaN,
    discount: l.discountText.trim() ? (parseDecimal(l.discountText) ?? NaN) : 0,
    vatRate: l.vatRate,
  }));
}
