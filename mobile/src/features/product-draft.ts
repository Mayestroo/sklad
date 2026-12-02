import { useSyncExternalStore } from 'react';
import type { ProductDraftInput } from '@/lib/product-draft-math';

/** Same defaults as the web form (VAT 12 %, low-stock alert at 5); prices start empty. */
const empty = (barcode = ''): ProductDraftInput => ({
  nameUz: '',
  nameRu: '',
  type: 'PRODUCT',
  unit: 'piece',
  barcode,
  sku: '',
  categoryId: null,
  salePriceText: '',
  saleCurrency: null,
  costPriceText: '',
  costCurrency: null,
  costRateText: '',
  vatText: '12',
  minStockText: '5',
});

/**
 * The product card being typed. A module store because the barcode scanner
 * is a separate route that writes the scanned code back into the form.
 */
let state: ProductDraftInput = empty();
const listeners = new Set<() => void>();

export const productDraft = {
  get: () => state,
  reset: (barcode = '') => productDraft.set(empty(barcode)),
  set(patch: Partial<ProductDraftInput>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
};

export function useProductDraft(): ProductDraftInput {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
