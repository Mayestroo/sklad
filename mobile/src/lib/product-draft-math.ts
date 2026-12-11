import { parseDecimal } from './sale-draft-math.ts';
import { type SupportedCurrency } from '../../../shared/constants/currency.ts';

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
export type Money = SupportedCurrency;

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

/** What an existing product card holds, as the edit form starts from it. */
export interface ProductLike {
  name: { uz?: string; ru?: string } | string | null;
  type: string;
  unitOfMeasure: string;
  barcode: string | null;
  sku: string;
  categoryId: string | null;
  salePrice: number | string;
  salePriceCurrency: Money | null;
  costPrice: number | string;
  costPriceCurrency: Money;
  costPriceExchangeRate: number | string;
  vatRate: number | string;
  minStockAlert: number | string;
}

/** Finished products and bundles carry a recipe or components: they are edited on the web. */
export function isEditableOnPhone(type: string): type is NewProductType {
  return (PRODUCT_TYPES as readonly string[]).includes(type);
}

const amountText = (n: number | string): string => (Number(n) ? String(Number(n)) : '');

export function productDraftFrom(p: ProductLike): ProductDraftInput {
  const name = typeof p.name === 'string' ? { uz: p.name, ru: p.name } : (p.name ?? {});
  const cost = Number(p.costPrice);
  return {
    nameUz: name.uz ?? '',
    nameRu: name.ru ?? '',
    type: isEditableOnPhone(p.type) ? p.type : 'PRODUCT',
    unit: (UNITS as readonly string[]).includes(p.unitOfMeasure) ? (p.unitOfMeasure as NewProductUnit) : 'piece',
    barcode: p.barcode ?? '',
    sku: p.sku ?? '',
    categoryId: p.categoryId,
    salePriceText: amountText(p.salePrice),
    saleCurrency: p.salePriceCurrency,
    costPriceText: amountText(p.costPrice),
    costCurrency: cost > 0 ? p.costPriceCurrency : null,
    costRateText: p.costPriceCurrency === 'USD' && Number(p.costPriceExchangeRate) > 0 ? String(Number(p.costPriceExchangeRate)) : '',
    vatText: String(Number(p.vatRate)),
    minStockText: String(Number(p.minStockAlert)),
  };
}

/**
 * PUT /inventory/products/:id body; call only when productProblems() is empty.
 * An emptied barcode or category goes out as null (clear); an emptied SKU is
 * left out (the API keeps the old one); the type only when it changed, since
 * the API refuses a type change once the product has movements.
 */
export function productUpdateBody(d: ProductDraftInput, originalType: string) {
  const { type, sku, barcode, categoryId, ...rest } = productBody(d);
  return {
    ...rest,
    ...(type !== originalType ? { type } : {}),
    ...(sku ? { sku } : {}),
    barcode: barcode ?? null,
    categoryId: categoryId ?? null,
  };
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
