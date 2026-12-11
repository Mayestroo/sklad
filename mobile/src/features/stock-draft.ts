import { useSyncExternalStore } from 'react';
import type { Product } from '@shared/types/inventory';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { costInDocumentCurrency } from '@/lib/purchase-draft-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { stockIn, type StockDocKind, type StockDocLine } from '@/lib/stock-doc-math';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

type StockLevels = { warehouseId: string; quantity: number | string }[];

export interface StockLine {
  key: string;
  productId: string;
  name: string;
  unit: string;
  qtyText: string;
  /** UZS per unit (inbound, stocktake surplus); prefilled from the card cost. */
  priceText: string;
  /** Book stock per warehouse, to show what is there and check over-shipping. */
  levels: StockLevels;
}

export interface StockDraft {
  kind: StockDocKind;
  /** Document warehouse; for a transfer, the source. */
  warehouseId: string | null;
  /** Transfers only. */
  targetWarehouseId: string | null;
  comment: string;
  lines: StockLine[];
}

const empty = (kind: StockDocKind = 'TRANSFER'): StockDraft => ({
  kind,
  warehouseId: null,
  targetWarehouseId: null,
  comment: '',
  lines: [],
});

/**
 * The transfer or inventory document being composed. A module store (not
 * component state) because the form, the product picker and the scanner are
 * separate routes inside the sheet.
 */
let state: StockDraft = empty();
const listeners = new Set<() => void>();
let seq = 0;

function set(next: Partial<StockDraft>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

type ProductWithLevels = Product & { stockLevels?: StockLevels };

export const stockDraft = {
  get: () => state,
  reset: (kind: StockDocKind = 'TRANSFER') => set(empty(kind)),
  /** Choosing the transfer target as the source clears the target. */
  setWarehouse: (warehouseId: string) =>
    set({ warehouseId, ...(state.targetWarehouseId === warehouseId ? { targetWarehouseId: null } : {}) }),
  setTarget: (targetWarehouseId: string) => set({ targetWarehouseId }),
  setComment: (comment: string) => set({ comment }),
  /**
   * Adds a product, or one more unit of it when it is already listed. For a
   * stocktake the counted quantity starts at the book stock of the chosen
   * warehouse, so the operator only corrects what differs.
   */
  async addProduct(p: ProductWithLevels, locale: 'uz' | 'ru') {
    const existing = state.lines.find((l) => l.productId === p.id);
    if (existing) {
      const qty = parseDecimal(existing.qtyText) ?? 0;
      stockDraft.updateLine(existing.key, { qtyText: String(qty + 1) });
      return;
    }
    // List and barcode responses carry stock levels; anything else is looked up.
    const levels =
      p.stockLevels ??
      (await api<ProductWithLevels>(`/inventory/products/${encodeURIComponent(p.id)}`)).stockLevels ??
      [];
    // Inventory costs are kept in UZS (as on the web page); no cost → typed by the operator (ADR 0022).
    const cost = costInDocumentCurrency(p, LEDGER_CURRENCY, null);
    const book = stockIn(levels, state.warehouseId);
    set({
      lines: [
        ...state.lines,
        {
          key: `s${++seq}`,
          productId: p.id,
          name: localized(p.name, locale),
          unit: p.unitOfMeasure,
          qtyText: state.kind === 'STOCKTAKING' ? String(book) : '1',
          priceText: cost === null ? '' : String(cost),
          levels,
        },
      ],
    });
  },
  updateLine: (key: string, patch: Partial<StockLine>) =>
    set({ lines: state.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
  removeLine: (key: string) => set({ lines: state.lines.filter((l) => l.key !== key) }),
};

export function useStockDraft(): StockDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Numbers for the checks; unparsable input becomes NaN (caught by stockDocProblems). */
export function toStockLines(d: StockDraft): StockDocLine[] {
  return d.lines.map((l) => ({
    quantity: parseDecimal(l.qtyText) ?? NaN,
    unitPrice: parseDecimal(l.priceText) ?? NaN,
    stock: stockIn(l.levels, d.warehouseId),
  }));
}
