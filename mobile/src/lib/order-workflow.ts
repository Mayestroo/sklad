import type { Permission } from './permissions.ts';

/**
 * Sales order workflow actions, per status. Same buttons as the web order
 * form (frontend/src/components/sales/SalesOrderForm.tsx) and the same API
 * routes and permissions as backend sales-orders.controller.ts. Role checks
 * (manager / warehouse) stay on the server; its message is shown on refusal.
 */
export type OrderActionKey =
  | 'submit'
  | 'approve'
  | 'reject'
  | 'sendToProduction'
  | 'accept'
  | 'process'
  | 'readyForShipment'
  | 'dispatch'
  | 'complete'
  | 'cancel';

export type OrderRequest =
  | { method: 'POST'; path: 'transition'; body: { action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'SEND_TO_PRODUCTION' | 'CANCEL' } }
  | { method: 'PATCH'; path: 'status'; body: { status: 'ACCEPTED' | 'PROCESSING' | 'READY_FOR_SHIPMENT' } }
  | { method: 'POST'; path: 'dispatch'; body: { warehouseId: string } }
  | { method: 'POST'; path: 'complete'; body?: undefined };

export interface OrderAction {
  key: OrderActionKey;
  permission: Permission;
  /** Primary (filled) button; at most one per status. */
  prominent?: boolean;
  destructive?: boolean;
}

const TERMINAL = new Set(['COMPLETED', 'CANCELLED']);
const DISPATCHABLE = new Set(['PROCESSING', 'READY_TO_SHIP', 'READY_FOR_SHIPMENT', 'PARTIALLY_SHIPPED']);

const PERMISSION: Record<OrderActionKey, Permission> = {
  submit: 'sales:create',
  approve: 'sales:create',
  reject: 'sales:create',
  sendToProduction: 'sales:create',
  cancel: 'sales:create',
  accept: 'sales:view',
  process: 'sales:view',
  readyForShipment: 'sales:view',
  complete: 'sales:edit',
  dispatch: 'inventory:create',
};

/** Actions offered for an order in `status`, in display order (primary first). */
export function orderActions(status: string): OrderAction[] {
  const keys: OrderActionKey[] = [];
  switch (status) {
    case 'NEW':
      keys.push('submit', 'accept');
      break;
    case 'PENDING_APPROVAL':
      keys.push('approve', 'reject');
      break;
    case 'APPROVED':
      keys.push('sendToProduction');
      break;
    case 'ACCEPTED':
      keys.push('process');
      break;
    case 'PROCESSING':
      keys.push('readyForShipment');
      break;
    case 'SHIPPED':
      keys.push('complete');
      break;
  }
  if (DISPATCHABLE.has(status)) keys.push('dispatch');
  if (!TERMINAL.has(status) && status !== 'SHIPPED') keys.push('cancel');

  return keys.map((key, i) => ({
    key,
    permission: PERMISSION[key],
    prominent: i === 0 && key !== 'cancel' && key !== 'reject',
    destructive: key === 'cancel' || key === 'reject',
  }));
}

/** The API call behind an action. Dispatch needs the order's warehouse (ADR 0018). */
export function orderRequest(key: OrderActionKey, warehouseId: string | null | undefined): OrderRequest {
  switch (key) {
    case 'submit':
      return { method: 'POST', path: 'transition', body: { action: 'SUBMIT' } };
    case 'approve':
      return { method: 'POST', path: 'transition', body: { action: 'APPROVE' } };
    case 'reject':
      return { method: 'POST', path: 'transition', body: { action: 'REJECT' } };
    case 'sendToProduction':
      return { method: 'POST', path: 'transition', body: { action: 'SEND_TO_PRODUCTION' } };
    case 'cancel':
      return { method: 'POST', path: 'transition', body: { action: 'CANCEL' } };
    case 'accept':
      return { method: 'PATCH', path: 'status', body: { status: 'ACCEPTED' } };
    case 'process':
      return { method: 'PATCH', path: 'status', body: { status: 'PROCESSING' } };
    case 'readyForShipment':
      return { method: 'PATCH', path: 'status', body: { status: 'READY_FOR_SHIPMENT' } };
    case 'complete':
      return { method: 'POST', path: 'complete' };
    case 'dispatch':
      // No silent fallback (ADR 0022): an order without a warehouse cannot ship.
      if (!warehouseId) throw new Error('ORDER_NO_WAREHOUSE');
      return { method: 'POST', path: 'dispatch', body: { warehouseId } };
  }
}

/** Remaining quantity to ship across all lines (for the dispatch confirmation). */
export function unshippedLines(items: { quantity: number | string; shippedQty?: number | string | null }[]): number {
  return items.filter((i) => Number(i.quantity) - Number(i.shippedQty ?? 0) > 0).length;
}

/** What is still to ship on one order line; never negative. */
export function lineRemaining(item: { quantity: number | string; shippedQty?: number | string | null }): number {
  return Math.max(0, Number(item.quantity) - Number(item.shippedQty ?? 0));
}

export type DispatchProblem = 'noLines' | 'badQuantity' | 'overShip';

/**
 * Builds a (partial) dispatch from what the operator typed per line.
 * Empty or zero lines are not shipped; more than the remaining quantity is
 * refused, as the backend does.
 */
export function buildDispatch(
  items: { id: string; quantity: number | string; shippedQty?: number | string | null }[],
  typed: Record<string, number | null>,
): { items: { orderItemId: string; quantity: number }[]; problems: DispatchProblem[] } {
  const problems: DispatchProblem[] = [];
  const out: { orderItemId: string; quantity: number }[] = [];
  for (const item of items) {
    if (!(item.id in typed)) continue;
    const qty = typed[item.id];
    if (qty === null || !Number.isFinite(qty) || qty < 0) {
      if (!problems.includes('badQuantity')) problems.push('badQuantity');
      continue;
    }
    if (qty === 0) continue;
    if (qty > lineRemaining(item) + 0.0001) {
      if (!problems.includes('overShip')) problems.push('overShip');
      continue;
    }
    out.push({ orderItemId: item.id, quantity: qty });
  }
  if (out.length === 0 && problems.length === 0) problems.push('noLines');
  return { items: out, problems };
}

/**
 * Lines, header and delivery date can be changed only before approval
 * (backend sales-orders.service.ts assertOrderEditable).
 */
export function isOrderEditable(status: string): boolean {
  return status === 'NEW' || status === 'PENDING_APPROVAL';
}
