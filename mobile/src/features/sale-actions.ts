import type { Product } from '@shared/types/inventory';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import type { SalesOrder } from './queries';
import { isoToYmd } from '@/lib/dates';
import { CURRENCIES, PAYMENT_CONDITIONS, saleDraft, type Currency, type OrderToEdit, type PaymentCondition } from './sale-draft';
import { requiresExchangeRate } from '@shared/constants/currency';

/**
 * Price for one product in the draft's currency, from the backend price
 * resolver (price lists, customer tier, currency conversion). Null when it
 * cannot be resolved — the operator then types it.
 */
export async function resolvePrice(productId: string): Promise<number | null> {
  const d = saleDraft.get();
  const rate = parseDecimal(d.rateText);
  if (!d.currency) return null; // no price until a currency is chosen
  const currency = d.currency;
  try {
    const res = await api<{ resolvedPrice: number | string | null }>(
      `/sales/products/${encodeURIComponent(productId)}/price`,
      {
        query: {
          counterpartyId: d.counterparty?.id,
          currency,
          exchangeRate: requiresExchangeRate(currency) && rate && rate > 0 ? rate : undefined,
        },
      },
    );
    const n = Number(res?.resolvedPrice);
    return res?.resolvedPrice === null || res?.resolvedPrice === undefined || !Number.isFinite(n) ? null : n;
  } catch {
    return null;
  }
}

export async function addProductToDraft(p: Product, locale: 'uz' | 'ru') {
  const price = saleDraft.get().lines.some((l) => l.productId === p.id) ? null : await resolvePrice(p.id);
  saleDraft.addProduct(
    { id: p.id, name: localized(p.name, locale), unit: p.unitOfMeasure, vatRate: Number(p.vatRate ?? 0) },
    price,
  );
}

/** After the customer, currency or rate changes, prices are looked up again. */
export async function repriceDraft() {
  const lines = saleDraft.get().lines;
  await Promise.all(
    lines.map(async (l) => {
      const price = await resolvePrice(l.productId);
      saleDraft.updateLine(l.key, { priceText: price === null ? '' : String(price) });
    }),
  );
}

/**
 * Maps an API order to what the edit sheet loads. Null when the order uses a
 * currency or payment condition this form cannot show (never guessed, ADR 0022).
 */
export function orderToEdit(o: SalesOrder, locale: 'uz' | 'ru'): OrderToEdit | null {
  if (!(CURRENCIES as readonly string[]).includes(o.currency)) return null;
  if (!o.paymentCondition || !(PAYMENT_CONDITIONS as readonly string[]).includes(o.paymentCondition)) return null;
  return {
    id: o.id,
    counterparty: o.counterparty ? { id: o.counterparty.id, name: o.counterparty.name } : null,
    warehouseId: o.warehouseId ?? null,
    currency: o.currency as Currency,
    exchangeRate: o.exchangeRate === null || o.exchangeRate === undefined ? null : Number(o.exchangeRate),
    comment: o.comment ?? null,
    paymentCondition: o.paymentCondition as PaymentCondition,
    requiredPaymentPercent: o.requiredPaymentPercent === null || o.requiredPaymentPercent === undefined ? null : Number(o.requiredPaymentPercent),
    deliveryDate: isoToYmd(o.deliveryDate),
    lines: (o.items ?? []).map((it) => ({
      productId: it.productId,
      name: localized(it.product?.name, locale) || '—',
      unit: it.product?.unitOfMeasure ?? '',
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
      discount: Number(it.discount ?? 0),
      vatRate: Number(it.vatRate ?? it.product?.vatRate ?? 0),
    })),
  };
}
