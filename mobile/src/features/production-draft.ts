import { useSyncExternalStore } from 'react';

export interface ProductionDraft {
  recipe: { id: string; name: string; unit: string } | null;
  qtyText: string;
  warehouseId: string | null;
  /** Finished-goods warehouse; null = the raw-material warehouse. */
  outputWarehouseId: string | null;
  note: string;
}

const empty = (): ProductionDraft => ({ recipe: null, qtyText: '', warehouseId: null, outputWarehouseId: null, note: '' });

/** The production document being composed (the recipe picker is a separate route). */
let state: ProductionDraft = empty();
const listeners = new Set<() => void>();

export const productionDraft = {
  get: () => state,
  set(patch: Partial<ProductionDraft>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  reset: () => productionDraft.set(empty()),
};

export function useProductionDraft(): ProductionDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
