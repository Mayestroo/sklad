/**
 * Difference between a price-list price and the product's base sale price,
 * as on the web price-list page. Only prices in the same currency are
 * compared (ADR 0023); null when there is nothing to compare.
 */
export type PriceDiff = { kind: 'discount' | 'markup' | 'same'; percent: number };

export function priceDiff(
  listPrice: number | null,
  listCurrency: string,
  basePrice: number | null | undefined,
  baseCurrency: string | null | undefined,
): PriceDiff | null {
  if (!listPrice || listPrice <= 0) return null;
  const base = Number(basePrice ?? 0);
  if (!(base > 0) || !baseCurrency || baseCurrency !== listCurrency) return null;
  if (Math.abs(listPrice - base) < 0.005) return { kind: 'same', percent: 0 };
  const percent = Math.round((Math.abs(listPrice - base) / base) * 1000) / 10;
  return { kind: listPrice < base ? 'discount' : 'markup', percent };
}

/** Price of one product in a list, or null when the list has none for it. */
export function listPriceOf(prices: { productId: string; price: number | string }[] | undefined, productId: string): number | null {
  const p = prices?.find((x) => x.productId === productId);
  if (!p) return null;
  const n = Number(p.price);
  return Number.isFinite(n) ? n : null;
}
