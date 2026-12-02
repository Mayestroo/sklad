import type { Product } from '@shared/types/inventory';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import { saleDraft } from './sale-draft';

/**
 * Price for one product in the draft's currency, from the backend price
 * resolver (price lists, customer tier, currency conversion). Null when it
 * cannot be resolved — the operator then types it.
 */
export async function resolvePrice(productId: string): Promise<number | null> {
  const d = saleDraft.get();
  const rate = parseDecimal(d.rateText);
  try {
    const res = await api<{ resolvedPrice: number | string | null }>(
      `/sales/products/${encodeURIComponent(productId)}/price`,
      {
        query: {
          counterpartyId: d.counterparty?.id,
          currency: d.currency,
          exchangeRate: d.currency !== 'UZS' && rate && rate > 0 ? rate : undefined,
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
