import { useSyncExternalStore } from 'react';
import { parseDecimal } from '@/lib/sale-draft-math';
import type { ActLine } from '@/lib/service-act-math';
import type { ServiceAct, ServiceActType } from './queries';
import type { Currency } from './sale-draft';
import { isSupportedCurrency, requiresExchangeRate } from '@shared/constants/currency';

export interface ActDraftLine {
  key: string;
  productId: string | null;
  name: string;
  unit: string;
  qtyText: string;
  priceText: string;
  vatText: string;
}

export interface ActDraft {
  /** Set when the sheet edits a draft act. */
  actId: string | null;
  type: ServiceActType;
  counterparty: { id: string; name: string } | null;
  /** Null until the operator picks one: never a default currency (ADR 0022). */
  currency: Currency | null;
  rateText: string;
  externalNumber: string;
  notes: string;
  lines: ActDraftLine[];
}

const empty = (type: ServiceActType = 'PROVIDED'): ActDraft => ({
  actId: null,
  type,
  counterparty: null,
  currency: null,
  rateText: '',
  externalNumber: '',
  notes: '',
  lines: [],
});

/** The act being composed (a module store: the form and its pickers are separate routes). */
let state: ActDraft = empty();
const listeners = new Set<() => void>();
let seq = 0;

function set(next: Partial<ActDraft>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const line = (p: Partial<ActDraftLine>): ActDraftLine => ({
  key: `a${++seq}`,
  productId: null,
  name: '',
  unit: 'piece',
  qtyText: '1',
  priceText: '',
  // The VAT rate is on screen and editable, so 0 is a visible choice, not a hidden default.
  vatText: '0',
  ...p,
});

export const actDraft = {
  get: () => state,
  reset: (type: ServiceActType = 'PROVIDED') => set(empty(type)),
  load(act: ServiceAct) {
    set({
      actId: act.id,
      type: act.type,
      counterparty: act.counterparty ? { id: act.counterparty.id, name: act.counterparty.name } : null,
      // An unsupported stored currency stays unpicked instead of becoming UZS (ADR 0022).
      currency: isSupportedCurrency(act.currency) ? act.currency : null,
      rateText: requiresExchangeRate(act.currency) ? String(act.exchangeRate) : '',
      externalNumber: act.externalNumber ?? '',
      notes: act.notes ?? '',
      lines: (act.items ?? []).map((it) =>
        line({
          productId: it.productId,
          name: it.serviceName,
          unit: it.unit ?? 'piece',
          qtyText: String(it.quantity),
          priceText: String(it.unitPrice),
          vatText: String(it.vatRate ?? 0),
        }),
      ),
    });
  },
  setType: (type: ServiceActType) => set({ type, counterparty: null }),
  setCounterparty: (counterparty: ActDraft['counterparty']) => set({ counterparty }),
  setCurrency: (currency: Currency) => set({ currency }),
  setRate: (rateText: string) => set({ rateText }),
  setExternalNumber: (externalNumber: string) => set({ externalNumber }),
  setNotes: (notes: string) => set({ notes }),
  addFreeLine: () => set({ lines: [...state.lines, line({})] }),
  /** A service from the catalogue: its name, unit, sale price (same currency only) and VAT. */
  addService(p: { id: string; name: string; unit: string; price: number | null; vatRate: number }) {
    set({
      lines: [
        ...state.lines,
        line({
          productId: p.id,
          name: p.name,
          unit: p.unit,
          priceText: p.price === null ? '' : String(p.price),
          vatText: String(p.vatRate),
        }),
      ],
    });
  },
  updateLine: (key: string, patch: Partial<ActDraftLine>) =>
    set({ lines: state.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
  removeLine: (key: string) => set({ lines: state.lines.filter((l) => l.key !== key) }),
};

export function useActDraft(): ActDraft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Numbers for the checks and preview; unparsable input becomes NaN. */
export function toActLines(lines: ActDraftLine[]): (ActLine & { name: string })[] {
  return lines.map((l) => ({
    name: l.name,
    quantity: parseDecimal(l.qtyText) ?? NaN,
    unitPrice: parseDecimal(l.priceText) ?? NaN,
    vatRate: parseDecimal(l.vatText) ?? NaN,
  }));
}
