import { useSyncExternalStore } from 'react';
import { parseDecimal, type DraftLine } from '@/lib/sale-draft-math';
import {
  CURRENCY_CODES_FOR_SELECT,
  requiresExchangeRate,
  type SupportedCurrency,
} from '@shared/constants/currency';

/** Same options as the web CURRENCY_OPTIONS (ADR 0010). */
export const CURRENCIES = CURRENCY_CODES_FOR_SELECT;
export type Currency = SupportedCurrency;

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

/** What the sheet creates: a sales invoice, or a sales order (same lines and pricing). */
export type SaleKind = 'invoice' | 'order';
export const PAYMENT_CONDITIONS = ['PREPAID_100', 'PARTIAL', 'CREDIT'] as const;
export type PaymentCondition = (typeof PAYMENT_CONDITIONS)[number];

export interface SaleDraft {
  kind: SaleKind;
  counterparty: { id: string; name: string } | null;
  warehouseId: string | null;
  /** Null until the operator picks one: never a default currency (ADR 0022). */
  currency: Currency | null;
  rateText: string;
  comment: string;
  lines: SaleLine[];
  /** Orders only. */
  paymentCondition: PaymentCondition;
  /** Orders with PARTIAL prepayment: percent typed by the operator. */
  percentText: string;
  /** Orders only: YYYY-MM-DD, or null when not set. */
  deliveryDate: string | null;
  /** Set when the sheet edits an existing order instead of creating one. */
  orderId: string | null;
}

const empty = (kind: SaleKind = 'invoice'): SaleDraft => ({
  kind,
  counterparty: null,
  warehouseId: null,
  currency: null,
  rateText: '',
  comment: '',
  lines: [],
  // Same defaults as the web order form, shown on screen before saving.
  paymentCondition: 'PREPAID_100',
  percentText: '50',
  deliveryDate: null,
  orderId: null,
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
  reset: (kind: SaleKind = 'invoice') => set(empty(kind)),
  setPaymentCondition: (paymentCondition: PaymentCondition) => set({ paymentCondition }),
  setPercent: (percentText: string) => set({ percentText }),
  setCustomer: (counterparty: SaleDraft['counterparty']) => set({ counterparty }),
  setWarehouse: (warehouseId: string) => set({ warehouseId }),
  setCurrency: (currency: Currency) => set({ currency }),
  setRate: (rateText: string) => set({ rateText }),
  setComment: (comment: string) => set({ comment }),
  setDeliveryDate: (deliveryDate: string | null) => set({ deliveryDate }),
  /** Fills the sheet from an order being edited; prices are kept as saved, not looked up again. */
  loadOrder: (o: OrderToEdit) =>
    set({
      ...empty('order'),
      orderId: o.id,
      counterparty: o.counterparty,
      warehouseId: o.warehouseId,
      currency: o.currency,
      rateText: requiresExchangeRate(o.currency) && o.exchangeRate ? String(o.exchangeRate) : '',
      comment: o.comment ?? '',
      paymentCondition: o.paymentCondition,
      percentText: o.requiredPaymentPercent ? String(o.requiredPaymentPercent) : '50',
      deliveryDate: o.deliveryDate,
      lines: o.lines.map((l) => ({
        key: `l${++seq}`,
        productId: l.productId,
        name: l.name,
        unit: l.unit,
        qtyText: String(l.quantity),
        priceText: String(l.unitPrice),
        discountText: l.discount ? String(l.discount) : '',
        vatRate: l.vatRate,
      })),
    }),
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

/** What `loadOrder` needs, already mapped from the API order (see `orderToEdit`). */
export interface OrderToEdit {
  id: string;
  counterparty: { id: string; name: string } | null;
  warehouseId: string | null;
  currency: Currency;
  exchangeRate: number | null;
  comment: string | null;
  paymentCondition: PaymentCondition;
  requiredPaymentPercent: number | null;
  deliveryDate: string | null;
  lines: { productId: string; name: string; unit: string; quantity: number; unitPrice: number; discount: number; vatRate: number }[];
}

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
