import type { MaterialCard } from '@/lib/production-recipe';
import type { RecipeProduct } from './RecipeFormModal';

export type Locale = 'uz' | 'ru';
export type ProductionStatus = 'DRAFT' | 'PLANNED' | 'IN_PROGRESS' | 'READY' | 'COMPLETED' | 'CANCELLED';
export type CostType = 'SALARY' | 'ENERGY' | 'DEPRECIATION' | 'OTHER';

export interface Named {
  id: string;
  name: unknown;
}
export interface StaffOption {
  id: string;
  firstName: string;
  lastName: string;
}

export interface RecipeItem {
  id?: string;
  productId: string;
  quantity: number | string;
  unit?: string | null;
  unitFactor?: number | string;
  lossPercent?: number | string;
  product?: MaterialCard;
}

export interface Recipe {
  id: string;
  productId: string;
  outputQuantity: number | string;
  note?: string | null;
  isActive: boolean;
  isArchived: boolean;
  updatedAt: string;
  usedInDocuments?: number;
  product: RecipeProduct;
  items: RecipeItem[];
  estimate: {
    normTotal: number;
    perUnit: number | null;
    missingPrice: boolean;
    lines: Array<{ entryUnitCost: number; total: number | null }>;
  };
}

export interface ExtraCost {
  id?: string;
  costType: CostType;
  amount: number | string;
  originalAmount?: number | string | null;
  currency?: 'UZS' | 'USD' | string;
  exchangeRate?: number | string | null;
  comment?: string | null;
}

export interface BatchConsumption {
  quantity: number | string;
  unitCost?: number | string | null;
  batch?: {
    unitCostOrig?: number | string | null;
    costCurrency?: string | null;
  } | null;
}

export interface ProductionMaterial {
  id: string;
  productId: string;
  plannedQuantity: number | string;
  actualQuantity: number | string | null;
  unitCost: number | string;
  totalCost: number | string;
  unitOfMeasure?: string | null;
  lossPercent?: number | string;
  product: RecipeProduct;
  batchConsumptions?: BatchConsumption[];
}

export interface ProductionDocument {
  id: string;
  docNumber: string;
  docDate: string;
  status: ProductionStatus;
  recipeId: string;
  plannedQuantity: number | string;
  producedQuantity: number | string | null;
  plannedMaterialCost: number | string;
  actualMaterialCost: number | string;
  extraCost: number | string;
  totalCost: number | string;
  unitCost: number | string;
  displayCost: number;
  productUnit?: string | null;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  cancelReason?: string | null;
  product: RecipeProduct;
  warehouse: Named;
  warehouseId: string;
  outputWarehouseId?: string | null;
  outputWarehouse?: Named | null;
  responsibleId?: string | null;
  responsible?: StaffOption | null;
  materials?: ProductionMaterial[];
  extraCosts?: ExtraCost[];
  outputBatch?: { id: string; landedCost: number | string } | null;
  note?: string | null;
}

export interface DocumentsResponse {
  items: ProductionDocument[];
  total: number;
  page: number;
  pageSize: number;
  stats: { draft: number; inProgress: number; completed: number; cancelled: number; completedCost: number };
}

/** TZ 5.2: Qoralama · Jarayonda · Yakunlangan · Bekor qilingan (PLANNED/READY are older documents). Texts: messages production.status*. */
export const STATUS_VARIANTS: Record<ProductionStatus, 'neutral' | 'info' | 'warning' | 'success' | 'error'> = {
  DRAFT: 'neutral',
  PLANNED: 'neutral',
  IN_PROGRESS: 'warning',
  READY: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'error',
};

/** Filter values: one choice per TZ status (old statuses are included). */
export const STATUS_FILTERS: Array<{ value: string; key: string }> = [
  { value: 'DRAFT,PLANNED', key: 'filterDraft' },
  { value: 'IN_PROGRESS,READY', key: 'filterRunning' },
  { value: 'COMPLETED', key: 'filterCompleted' },
  { value: 'CANCELLED', key: 'filterCancelled' },
];

export const COST_TYPES: CostType[] = ['SALARY', 'ENERGY', 'DEPRECIATION', 'OTHER'];

export const isOpenStatus = (status: ProductionStatus) => status === 'DRAFT' || status === 'PLANNED';
export const isRunningStatus = (status: ProductionStatus) => status === 'IN_PROGRESS' || status === 'READY';

export function localName(value: unknown, locale: Locale): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const localized = value as Record<string, unknown>;
  return String(localized[locale] ?? localized.uz ?? localized.ru ?? '');
}

export type CurrencyBucket = Array<{ currency: 'UZS' | 'USD'; amount: number }>;

const toSupportedCurrency = (value?: string | null): 'UZS' | 'USD' =>
  value === 'USD' ? 'USD' : 'UZS';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function addToBucket(map: Map<'UZS' | 'USD', number>, currency: 'UZS' | 'USD', amount: number) {
  if (!Number.isFinite(amount) || amount === 0) return;
  map.set(currency, (map.get(currency) ?? 0) + amount);
}

function sortedBuckets(map: Map<'UZS' | 'USD', number>): CurrencyBucket {
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount: round2(amount) }));
}

/**
 * Native currency totals for a single production material line.
 * Uses the real batch `costCurrency` / `unitCostOrig` when consumed;
 * otherwise uses the material card's own currency when available.
 * Never converts USD to UZS or mixes currencies.
 */
export function materialLineNativeTotals(
  line: ProductionMaterial,
  usePlanFallback = false,
): CurrencyBucket {
  const map = new Map<'UZS' | 'USD', number>();
  const consumptions = line.batchConsumptions ?? [];
  if (consumptions.length > 0) {
    for (const c of consumptions) {
      const qty = Number(c.quantity);
      if (!(qty > 0)) continue;
      if (c.batch?.costCurrency && c.batch.unitCostOrig != null) {
        addToBucket(map, toSupportedCurrency(c.batch.costCurrency), qty * Number(c.batch.unitCostOrig));
      } else {
        addToBucket(map, 'UZS', qty * Number(c.unitCost ?? line.unitCost ?? 0));
      }
    }
    return sortedBuckets(map);
  }
  if (usePlanFallback) {
    const qty = Number(line.plannedQuantity);
    const cardPrice = Number(line.product.costPrice ?? 0);
    if (qty > 0 && cardPrice > 0 && line.product.costPriceCurrency) {
      addToBucket(map, toSupportedCurrency(line.product.costPriceCurrency), qty * cardPrice);
      return sortedBuckets(map);
    }
    return [];
  }
  const total = Number(line.totalCost ?? 0);
  if (total > 0) addToBucket(map, 'UZS', total);
  return sortedBuckets(map);
}

/**
 * Combines two currency maps without ever converting between currencies.
 */
export function mergeCurrencyBuckets(...buckets: CurrencyBucket[]): CurrencyBucket {
  const map = new Map<'UZS' | 'USD', number>();
  for (const bucket of buckets) {
    for (const item of bucket) {
      addToBucket(map, item.currency, item.amount);
    }
  }
  return sortedBuckets(map);
}

/** Native currency breakdown for a production document. */
export function documentNativeBreakdown(doc: ProductionDocument): {
  materialByCurrency: CurrencyBucket;
  extraByCurrency: CurrencyBucket;
  totalByCurrency: CurrencyBucket;
  perUnitByCurrency: CurrencyBucket;
} {
  const open = isOpenStatus(doc.status);
  const materialBuckets = (doc.materials ?? []).map((line) => materialLineNativeTotals(line, open));
  const materialByCurrency = mergeCurrencyBuckets(...materialBuckets);

  const extraMap = new Map<'UZS' | 'USD', number>();
  for (const cost of doc.extraCosts ?? []) {
    const cur = toSupportedCurrency(cost.currency);
    const amt = cost.originalAmount != null ? Number(cost.originalAmount) : Number(cost.amount);
    addToBucket(extraMap, cur, amt);
  }
  const extraByCurrency = sortedBuckets(extraMap);
  const totalByCurrency = mergeCurrencyBuckets(materialByCurrency, extraByCurrency);
  const qty = Number(doc.producedQuantity ?? doc.plannedQuantity);
  const perUnitByCurrency =
    Number.isFinite(qty) && qty > 0
      ? totalByCurrency.map((b) => ({ currency: b.currency, amount: b.amount / qty }))
      : [];
  return { materialByCurrency, extraByCurrency, totalByCurrency, perUnitByCurrency };
}

export const personName = (person?: StaffOption | null) => (person ? `${person.firstName} ${person.lastName}`.trim() : '');
