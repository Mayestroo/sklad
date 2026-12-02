/**
 * Checks for the warehouse documents composed on the phone: stock transfers
 * and inventory documents (inbound, write-off, stocktake). Mirrors the rules
 * of backend inventory-documents.service.ts and stock-transfers.service.ts;
 * the server checks again and is the source of truth.
 */

export type StockDocKind = 'TRANSFER' | 'INBOUND' | 'OUTBOUND' | 'STOCKTAKING';

export interface StockDocLine {
  /** Moved / received / written-off quantity; for a stocktake, the counted quantity. */
  quantity: number;
  /** UZS per unit; NaN when the field is empty or unparsable. */
  unitPrice: number;
  /** Book stock of the product in the document's (source) warehouse. */
  stock: number;
}

export type StockDocProblem =
  | 'noWarehouse'
  | 'noTarget'
  | 'sameWarehouse'
  | 'noLines'
  | 'badQuantity'
  | 'overStock'
  | 'badPrice';

/** A stocktake line changes stock by counted − book (rounded like the backend). */
export function stocktakeDelta(line: Pick<StockDocLine, 'quantity' | 'stock'>): number {
  return Math.round((line.quantity - line.stock) * 1000) / 1000;
}

/**
 * Whether the line's price is used: every inbound line becomes a cost layer;
 * a stocktake line only when it finds a surplus. Write-offs and transfers
 * move goods at their FIFO cost, so no price is asked.
 */
export function needsPrice(kind: StockDocKind, line: Pick<StockDocLine, 'quantity' | 'stock'>): boolean {
  if (kind === 'INBOUND') return true;
  if (kind === 'STOCKTAKING') return Number.isFinite(line.quantity) && stocktakeDelta(line) > 0;
  return false;
}

/** What blocks saving, in the order the operator should fix it. */
export function stockDocProblems(input: {
  kind: StockDocKind;
  warehouseId: string | null;
  targetWarehouseId?: string | null;
  lines: StockDocLine[];
}): StockDocProblem[] {
  const { kind, lines } = input;
  const problems: StockDocProblem[] = [];
  if (!input.warehouseId) problems.push('noWarehouse');
  if (kind === 'TRANSFER') {
    if (!input.targetWarehouseId) problems.push('noTarget');
    else if (input.targetWarehouseId === input.warehouseId) problems.push('sameWarehouse');
  }
  if (lines.length === 0) {
    problems.push('noLines');
    return problems;
  }
  // A stocktake may count 0 (everything is gone); anything moved must be > 0.
  const minQty = kind === 'STOCKTAKING' ? 0 : 0.001;
  if (lines.some((l) => !(Number.isFinite(l.quantity) && l.quantity >= minQty))) problems.push('badQuantity');
  else if ((kind === 'OUTBOUND' || kind === 'TRANSFER') && lines.some((l) => l.quantity > l.stock + 1e-9)) {
    problems.push('overStock');
  }
  if (lines.some((l) => needsPrice(kind, l) && !(Number.isFinite(l.unitPrice) && l.unitPrice >= 0))) {
    problems.push('badPrice');
  }
  return problems;
}

/** Sum of the cost layers an inbound document or a stocktake surplus creates (UZS). */
export function stockDocTotal(kind: StockDocKind, lines: StockDocLine[]): number | null {
  let total = 0;
  for (const l of lines) {
    if (!needsPrice(kind, l)) continue;
    if (!Number.isFinite(l.unitPrice) || !Number.isFinite(l.quantity)) return null;
    const qty = kind === 'STOCKTAKING' ? stocktakeDelta(l) : l.quantity;
    total += qty * l.unitPrice;
  }
  return Math.round(total * 100) / 100;
}

/** Book stock of a product in one warehouse from its stock levels. */
export function stockIn(
  levels: { warehouseId: string; quantity: number | string }[] | undefined,
  warehouseId: string | null,
): number {
  if (!warehouseId || !levels) return 0;
  const level = levels.find((l) => l.warehouseId === warehouseId);
  const n = Number(level?.quantity ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Services and bundles have no stock of their own and are not moved or counted. */
export function isStockable(p: { type?: string | null }): boolean {
  return p.type !== 'SERVICE' && p.type !== 'BUNDLE';
}
