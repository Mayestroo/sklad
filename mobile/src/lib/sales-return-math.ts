/**
 * A sales return is built from the invoice's returnable lines
 * (GET /sales/invoices/:id/returnable-items). The backend prorates the source
 * line and is the source of truth; the total here is a VAT-inclusive preview,
 * the same as the web form (quantity × unitTotalPrice).
 */

export interface ReturnableItem {
  productId: string;
  productName: { uz?: string; ru?: string } | string | null;
  sku?: string | null;
  unit?: string | null;
  soldQuantity: number;
  returnedQuantity: number;
  returnableQuantity: number;
  /** Net of VAT, per unit. */
  unitPrice: number;
  /** VAT-inclusive, per unit. */
  unitTotalPrice: number;
}

export interface ReturnLineInput {
  productId: string;
  quantity: number;
  isDefective: boolean;
}

export type ReturnProblem = 'noLines' | 'badQuantity' | 'overReturn' | 'noDefectWarehouse';

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/** Lines the operator is actually returning (quantity typed and above zero). */
export function activeReturnLines(lines: ReturnLineInput[]): ReturnLineInput[] {
  return lines.filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
}

export function returnTotal(items: ReturnableItem[], lines: ReturnLineInput[]): number {
  const byId = new Map(items.map((i) => [i.productId, i]));
  return roundMoney(
    activeReturnLines(lines).reduce((sum, l) => sum + l.quantity * (byId.get(l.productId)?.unitTotalPrice ?? 0), 0),
  );
}

/**
 * What blocks saving. A defective line needs a defect warehouse: without one
 * the backend would put the goods back into the sellable warehouse.
 */
export function returnProblems(input: {
  items: ReturnableItem[];
  lines: ReturnLineInput[];
  defectWarehouseId: string | null;
}): ReturnProblem[] {
  const problems: ReturnProblem[] = [];
  const byId = new Map(input.items.map((i) => [i.productId, i]));
  if (input.lines.some((l) => Number.isNaN(l.quantity) || l.quantity < 0)) problems.push('badQuantity');
  const active = activeReturnLines(input.lines);
  if (active.length === 0) problems.push('noLines');
  if (active.some((l) => l.quantity > (byId.get(l.productId)?.returnableQuantity ?? 0) + 0.0001)) {
    problems.push('overReturn');
  }
  if (active.some((l) => l.isDefective) && !input.defectWarehouseId) problems.push('noDefectWarehouse');
  return problems;
}

/** The tenant's defect warehouse: the one marked as such, never a guess. */
export function defaultDefectWarehouseId(warehouses: { id: string; isDefect?: boolean; isActive?: boolean }[]): string | null {
  return warehouses.find((w) => w.isDefect && w.isActive !== false)?.id ?? null;
}
