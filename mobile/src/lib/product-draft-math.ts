import { parseDecimal } from './sale-draft-math.ts';

/**
 * New product card typed on the phone: checks and the request body for
 * POST /inventory/products. Same rules as the web form
 * (frontend/src/app/[locale]/(dashboard)/products/new/page.tsx) and the
 * backend: a price needs its currency, a USD cost needs a rate (ADR 0022).
 */

export const PRODUCT_TYPES = ['PRODUCT', 'RAW_MATERIAL', 'SERVICE'] as const;
export type NewProductType = (typeof PRODUCT_TYPES)[number];
export const UNITS = ['piece', 'kg', 'liter', 'meter', 'box', 'pack'] as const;
export type NewProductUnit = (typeof UNITS)[number];
export type Money = 'UZS' | 'USD';

export interface ProductDraftInput {
  nameUz: string;
  nameRu: string;
  type: NewProductType;
  unit: NewProductUnit;
  barcode: string;
  sku: string;
  categoryId: string | null;
  salePriceText: string;
  saleCurrency: Money | null;
  costPriceText: string;
  costCurrency: Money | null;
  costRateText: string;
  vatText: string;
  minStockText: string;
}

export type ProductProblem =
  | 'noName'
  | 'badSalePrice'
  | 'noSaleCurrency'
  | 'badCostPrice'
  | 'noCostCurrency'
  | 'noCostRate'
  | 'badVat'
  | 'badMinStock';

/** Empty means 0 (no price yet); anything typed must be a number >= 0. */
function optionalAmount(text: string): number | null {
  if (!text.trim()) return 0;
  const n = parseDecimal(text);
  return n !== null && n >= 0 ? n : null;
}

export function productProblems(d: ProductDraftInput): ProductProblem[] {
  const problems: ProductProblem[] = [];
  if (!d.nameUz.trim() && !d.nameRu.trim()) problems.push('noName');
  const sale = optionalAmount(d.salePriceText);
  if (sale === null) problems.push('badSalePrice');
  else if (sale > 0 && !d.saleCurrency) problems.push('noSaleCurrency');
  if (d.type !== 'SERVICE') {
    const cost = optionalAmount(d.costPriceText);
    if (cost === null) problems.push('badCostPrice');
    else if (cost > 0 && !d.costCurrency) problems.push('noCostCurrency');
    else if (cost > 0 && d.costCurrency === 'USD' && !((parseDecimal(d.costRateText) ?? 0) > 0)) problems.push('noCostRate');
  }
  const vat = parseDecimal(d.vatText);
  if (vat === null || vat < 0 || vat > 100) problems.push('badVat');
  if (optionalAmount(d.minStockText) === null) problems.push('badMinStock');
  return problems;
}

/** Request body; call only when productProblems() is empty. */
export function productBody(d: ProductDraftInput) {
  const uz = d.nameUz.trim();
  const ru = d.nameRu.trim();
  const sale = optionalAmount(d.salePriceText) ?? 0;
  const cost = d.type === 'SERVICE' ? 0 : (optionalAmount(d.costPriceText) ?? 0);
  return {
    name: { uz: uz || ru, ru: ru || uz },
    type: d.type,
    unitOfMeasure: d.unit,
    sku: d.sku.trim() || undefined,
    barcode: d.barcode.trim() || undefined,
    categoryId: d.categoryId || undefined,
    salePrice: sale,
    ...(sale > 0 ? { salePriceCurrency: d.saleCurrency! } : {}),
    costPrice: cost,
    ...(cost > 0
      ? {
          costPriceCurrency: d.costCurrency!,
          costPriceExchangeRate: d.costCurrency === 'USD' ? parseDecimal(d.costRateText)! : 1,
        }
      : {}),
    vatRate: parseDecimal(d.vatText)!,
    minStockAlert: optionalAmount(d.minStockText) ?? 0,
  };
}
