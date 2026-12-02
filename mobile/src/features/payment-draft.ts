import { useSyncExternalStore } from 'react';

/** Counterparty chosen on the payment sheet's picker screen. */
let picked: { id: string; name: string } | null = null;
const listeners = new Set<() => void>();

export const paymentCounterparty = {
  set(next: { id: string; name: string } | null) {
    picked = next;
    listeners.forEach((l) => l());
  },
  get: () => picked,
};

export function usePaymentCounterparty() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => picked,
  );
}
