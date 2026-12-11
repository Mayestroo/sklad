import { useSyncExternalStore } from 'react';
import type { Product } from '@shared/types/inventory';
import { localized } from '@/lib/api-url';
import { costInDocumentCurrency, type PurchaseDraftLine } from '@/lib/purchase-draft-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import type { Currency } from './sale-draft';

export interface PurchaseLine {
  key: string;
  productId: string;
  name: string;
  unit: string;
  qtyText: string;
  priceText: string;
  discountText: string;
  vatRate: number;
  /** Reference cost, so the price can be re-derived when the currency or rate changes. */
  cost: Pick<Product, 'costPrice' | 'costPriceCurrency' | 'costPriceExchangeRate'>;
  /** The operator typed the price: currency/rate changes no longer overwrite it. */
  priceEdited: boolean;
}

export interface PurchaseDraft {
  supplier: { id: string; name: string } | null;
  warehouseId: string | null;
  /** Null until the operator picks one: never a default currency (ADR 0022). */
  currency: Currency | null;
  rateText: string;
  comment: string;
  lines: PurchaseLine[];
}

const empty = (): PurchaseDraft => ({
  supplier: null,
  warehouseId: null,
  currency: null,
  rateText: '',
  comment: '',
  lines: [],
});

/**
 * The receipt being composed. A module store (not component state) because
 * the form and its picker screens are separate routes inside the sheet.
 */
let state: PurchaseDraft = empty();
const listeners = new Set<() => void>();
let seq = 0;

function set(next: Partial<PurchaseDraft>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function priceFor(cost: PurchaseLine['cost'], d: PurchaseDraft): string {
  if (!d.currency) return '';
  const p = costInDocumentCurrency(cost, d.currency, parseDecimal(d.rateText));
  // No convertible cost: leave it empty so the operator must type one (ADR 0022).
  return p === null ? '' : String(p);
}

/** Lines whose price came from the card follow the document currency and rate. */
function reprice() {
  set({ lines: state.lines.map((l) => (l.priceEdited ? l : { ...l, priceText: priceFor(l.cost, state) })) });
}

export const purchaseDraft = {
  get: () => state,
  reset: () => set(empty()),
  setSupplier: (supplier: PurchaseDraft['supplier']) => set({ supplier }),
  setWarehouse: (warehouseId: string) => set({ warehouseId }),
  setCurrency(currency: Currency) {
    set({ currency });
    reprice();
  },
  setRate(rateText: string) {
    set({ rateText });
    reprice();
  },
  setComment: (comment: string) => set({ comment }),
  /** Adds a product, or one more unit of it when it is already on the receipt. */
  addProduct(p: Product, locale: 'uz' | 'ru') {
    const existing = state.lines.find((l) => l.productId === p.id);
    if (existing) {
      const qty = parseDecimal(existing.qtyText) ?? 0;
      purchaseDraft.updateLine(existing.key, { qtyText: String(qty + 1) });
      return;
    }
    const cost = { costPrice: p.costPrice, costPriceCurrency: p.costPriceCurrency, costPriceExchangeRate: p.costPriceExchangeRate };
    set({
      lines: [
        ...state.lines,
        {
          key: `p${++seq}`,
          productId: p.id,
          name: localized(p.name, locale),
          unit: p.unitOfMeasure,
          qtyText: '1',
          priceText: priceFor(cost, state),
          discountText: '',
          vatRate: Number(p.vatRate ?? 0),
          cost,
          priceEdited: false,
        },
      ],
    });
  },
  updateLine: (key: string, patch: Partial<PurchaseLine>) =>
    set({ lines: state.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
  removeLine: (key: string) => set({ lines: state.lines.filter((l) => l.key !== key) }),
};

export function usePurchaseDraft(): PurchaseDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Numbers for the totals preview; unparsable input becomes NaN (caught by purchaseProblems). */
export function toPurchaseLines(lines: PurchaseLine[]): PurchaseDraftLine[] {
  return lines.map((l) => ({
    quantity: parseDecimal(l.qtyText) ?? NaN,
    unitPrice: parseDecimal(l.priceText) ?? NaN,
    discount: l.discountText.trim() ? (parseDecimal(l.discountText) ?? NaN) : 0,
    vatRate: l.vatRate,
  }));
}
