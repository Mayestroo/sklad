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
