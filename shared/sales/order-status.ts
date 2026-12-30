/**
 * Single source of truth for Sales Order payment status, shipping status,
 * delivery overdue status, and effective payment summation.
 *
 * Shared between backend services, reconciliation scripts, and frontend UI
 * so that list rows, cards, detail pages, stats, and reports never disagree
 * (TZ "Sotuvlar › Buyurtmalar", sections 3, 5, 6.1, 6.3).
 */

export type OrderPaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'OVERPAID';

export type OrderShippingStatus =
  | 'NOT_SHIPPED'
  | 'PARTIALLY_SHIPPED'
  | 'SHIPPED';

export const ORDER_TERMINAL_STATUSES = [
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
] as const;

export const ORDER_INACTIVE_STATUSES = [
  'DRAFT',
  'COMPLETED',
  'CANCELLED',
] as const;

/**
 * Allowed order status transition rule (TZ §4.2 & §14).
 */
export interface OrderTransitionRule {
  from: string;
  to: string;
  minRole: 'SELLER' | 'WAREHOUSE' | 'MANAGER' | 'ADMIN';
  requiresReason?: boolean;
  direction: 'FORWARD' | 'BACKWARD' | 'CANCEL';
}

export const ORDER_TRANSITION_RULES: readonly OrderTransitionRule[] = [
  // Forward transitions
  { from: 'DRAFT', to: 'NEW', minRole: 'SELLER', direction: 'FORWARD' },
  { from: 'DRAFT', to: 'APPROVED', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'NEW', to: 'PENDING_APPROVAL', minRole: 'SELLER', direction: 'FORWARD' },
  { from: 'NEW', to: 'APPROVED', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'NEW', to: 'ACCEPTED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'NEW', to: 'PROCESSING', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'PENDING_APPROVAL', to: 'APPROVED', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'APPROVED', to: 'ACCEPTED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'APPROVED', to: 'PROCESSING', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'APPROVED', to: 'READY_TO_SHIP', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'APPROVED', to: 'READY_FOR_SHIPMENT', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'APPROVED', to: 'SENT_TO_PRODUCTION', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'ACCEPTED', to: 'PROCESSING', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'ACCEPTED', to: 'READY_TO_SHIP', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'ACCEPTED', to: 'READY_FOR_SHIPMENT', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'PROCESSING', to: 'READY_TO_SHIP', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'PROCESSING', to: 'READY_FOR_SHIPMENT', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'READY_TO_SHIP', to: 'PARTIALLY_SHIPPED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'READY_TO_SHIP', to: 'SHIPPED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'READY_FOR_SHIPMENT', to: 'PARTIALLY_SHIPPED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'READY_FOR_SHIPMENT', to: 'SHIPPED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'PARTIALLY_SHIPPED', to: 'SHIPPED', minRole: 'WAREHOUSE', direction: 'FORWARD' },
  { from: 'SHIPPED', to: 'DELIVERED', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'SHIPPED', to: 'COMPLETED', minRole: 'MANAGER', direction: 'FORWARD' },
  { from: 'DELIVERED', to: 'COMPLETED', minRole: 'MANAGER', direction: 'FORWARD' },
  // Backward transitions (authorized role + mandatory reason, TZ §4.2)
  { from: 'PENDING_APPROVAL', to: 'NEW', minRole: 'MANAGER', requiresReason: true, direction: 'BACKWARD' },
  { from: 'NEW', to: 'DRAFT', minRole: 'MANAGER', requiresReason: true, direction: 'BACKWARD' },
  { from: 'READY_TO_SHIP', to: 'PROCESSING', minRole: 'MANAGER', requiresReason: true, direction: 'BACKWARD' },
  { from: 'READY_FOR_SHIPMENT', to: 'PROCESSING', minRole: 'MANAGER', requiresReason: true, direction: 'BACKWARD' },
  { from: 'PROCESSING', to: 'ACCEPTED', minRole: 'MANAGER', requiresReason: true, direction: 'BACKWARD' },
  // Cancel transitions (possible until shipped, mandatory reason, TZ §4.2 & §10)
  { from: 'DRAFT', to: 'CANCELLED', minRole: 'SELLER', requiresReason: true, direction: 'CANCEL' },
  { from: 'NEW', to: 'CANCELLED', minRole: 'SELLER', requiresReason: true, direction: 'CANCEL' },
  { from: 'PENDING_APPROVAL', to: 'CANCELLED', minRole: 'SELLER', requiresReason: true, direction: 'CANCEL' },
  { from: 'APPROVED', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'ACCEPTED', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'PROCESSING', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'READY_TO_SHIP', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'READY_FOR_SHIPMENT', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'AWAITING_PAYMENT', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
  { from: 'PAYMENT_CONFIRMED', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
  { from: 'SENT_TO_PRODUCTION', to: 'CANCELLED', minRole: 'MANAGER', requiresReason: true, direction: 'CANCEL' },
  { from: 'IN_PRODUCTION', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
  { from: 'PARTIALLY_READY', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
  { from: 'READY', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
  { from: 'PARTIALLY_SHIPPED', to: 'CANCELLED', minRole: 'ADMIN', requiresReason: true, direction: 'CANCEL' },
];

export function findTransitionRule(
  from: string,
  to: string,
): OrderTransitionRule | undefined {
  return ORDER_TRANSITION_RULES.find((r) => r.from === from && r.to === to);
}

export function isOrderTerminalStatus(status: string): boolean {
  return (ORDER_TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isOrderActiveStatus(status: string): boolean {
  return !(ORDER_INACTIVE_STATUSES as readonly string[]).includes(status);
}

function toFiniteNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

/**
 * Rounds to 2 decimal places (Decimal(15, 2) storage precision).
 */
export function roundMoney2(amount: number): number {
  const n = Number.isFinite(amount) ? amount : 0;
  return normalizeZero(Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100);
}

/**
 * Rounds a quantity to 3 decimal places (Decimal(15, 3) storage precision).
 */
export function roundQty3(qty: number): number {
  const n = Number.isFinite(qty) ? qty : 0;
  return normalizeZero(Math.round((n + Math.sign(n) * Number.EPSILON) * 1000) / 1000);
}

/**
 * Rounds an amount according to currency rules for status comparison (TZ §5.2):
 * - USD (and other foreign currencies): 2 decimal places
 * - UZS: whole integer
 */
export function roundForCurrencyComparison(
  amount: number,
  currency?: string | null,
): number {
  const n = Number.isFinite(amount) ? amount : 0;
  const code = (currency ?? '').trim().toUpperCase();
  if (code === 'UZS') {
    return normalizeZero(Math.round(n));
  }
  return roundMoney2(n);
}

export interface OrderPaymentMetrics {
  paidAmount: number;
  totalAmount: number;
  remainingAmount: number;
  /** Alias for remainingAmount (kept for UI compatibility). */
  debtAmount: number;
  overpaidAmount: number;
  paymentPercent: number;
  paymentStatus: OrderPaymentStatus;
}

/**
 * Canonical calculation of an order's payment status and balances.
 * Both the numeric columns and the status badge MUST come from this function.
 */
export function computeOrderPaymentMetrics(input: {
  totalAmount: unknown;
  paidAmount: unknown;
  currency?: string | null;
}): OrderPaymentMetrics {
  const rawTotal = Math.max(0, toFiniteNumber(input.totalAmount));
  const rawPaid = Math.max(0, toFiniteNumber(input.paidAmount));
  const totalAmount = roundMoney2(rawTotal);
  const paidAmount = roundMoney2(rawPaid);

  const cmpTotal = roundForCurrencyComparison(rawTotal, input.currency);
  const cmpPaid = roundForCurrencyComparison(rawPaid, input.currency);

  let paymentStatus: OrderPaymentStatus;
  let remainingAmount = 0;
  let overpaidAmount = 0;

  if (cmpPaid <= 0) {
    paymentStatus = 'UNPAID';
    remainingAmount = totalAmount;
  } else if (cmpTotal <= 0) {
    paymentStatus = 'OVERPAID';
    overpaidAmount = paidAmount;
  } else if (cmpPaid > cmpTotal) {
    paymentStatus = 'OVERPAID';
    overpaidAmount = roundMoney2(Math.max(0, paidAmount - totalAmount));
  } else if (cmpPaid === cmpTotal) {
    paymentStatus = 'PAID';
  } else {
    paymentStatus = 'PARTIALLY_PAID';
    remainingAmount = roundMoney2(Math.max(0, totalAmount - paidAmount));
  }

  const paymentPercent =
    rawTotal > 0
      ? Math.round((rawPaid / rawTotal) * 10000) / 100
      : paidAmount > 0
        ? 100
        : 0;

  return {
    paidAmount,
    totalAmount,
    remainingAmount,
    debtAmount: remainingAmount,
    overpaidAmount,
    paymentPercent,
    paymentStatus,
  };
}

export interface OrderShippingMetrics {
  totalQty: number;
  totalShippedQty: number;
  remainingQty: number;
  shippingStatus: OrderShippingStatus;
}

/**
 * Canonical calculation of an order's shipping status from its line items.
 */
export function computeOrderShippingMetrics(
  items: ReadonlyArray<{ quantity?: unknown; shippedQty?: unknown }> | null | undefined,
): OrderShippingMetrics {
  const list = items ?? [];
  let rawTotal = 0;
  let rawShipped = 0;

  for (const item of list) {
    rawTotal += Math.max(0, toFiniteNumber(item.quantity));
    rawShipped += Math.max(0, toFiniteNumber(item.shippedQty));
  }

  const totalQty = roundQty3(rawTotal);
  const totalShippedQty = roundQty3(rawShipped);
  const remainingQty = Math.max(0, roundQty3(totalQty - totalShippedQty));

  let shippingStatus: OrderShippingStatus;
  if (totalQty <= 0 || totalShippedQty <= 0) {
    shippingStatus = 'NOT_SHIPPED';
  } else if (totalShippedQty >= totalQty - 0.0005) {
    shippingStatus = 'SHIPPED';
  } else {
    shippingStatus = 'PARTIALLY_SHIPPED';
  }

  return {
    totalQty,
    totalShippedQty,
    remainingQty,
    shippingStatus,
  };
}

export interface PaymentRecordLike {
  id: string;
  amount: unknown;
  currency?: string | null;
  exchangeRate?: unknown;
  appliedAmount?: unknown;
  cancelledAt?: Date | string | null;
}

/**
 * Converts a payment amount into the target document's currency.
 * Returns null if the currencies differ and no positive exchange rate is available.
 */
export function computePaymentAppliedAmount(input: {
  amount: unknown;
  paymentCurrency?: string | null;
  documentCurrency: string;
  exchangeRate?: unknown;
}): number | null {
  const amount = toFiniteNumber(input.amount);
  const docCurrency = input.documentCurrency.trim().toUpperCase();
  const payCurrency = (input.paymentCurrency || docCurrency).trim().toUpperCase();

  if (payCurrency === docCurrency) {
    return amount;
  }

  const rate = toFiniteNumber(input.exchangeRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    return null;
  }

  if (payCurrency === 'USD' && docCurrency === 'UZS') {
    return amount * rate;
  }
  if (payCurrency === 'UZS' && docCurrency === 'USD') {
    return amount / rate;
  }
  return null;
}

/**
 * Sums all effective (non-cancelled) payments belonging to an order:
 * - payments linked directly via `payments.orderId`
 * - payments linked to sales invoices generated from this order (`salesInvoices[].payments`)
 * Deduplicates by payment ID so a payment is NEVER double-counted (TZ §5.1).
 * Intermediate sums are kept unrounded and rounded once at the end (TZ §5.2).
 */
export function sumOrderEffectivePayments(input: {
  orderCurrency: string;
  orderExchangeRate?: unknown;
  orderPayments?: ReadonlyArray<PaymentRecordLike> | null;
  invoicePayments?: ReadonlyArray<PaymentRecordLike> | null;
}): {
  paidAmount: number;
  countedPaymentIds: string[];
  skippedPayments: Array<{ id: string; reason: 'CANCELLED' | 'MISSING_RATE' }>;
} {
  const seenIds = new Set<string>();
  const countedPaymentIds: string[] = [];
  const skippedPayments: Array<{ id: string; reason: 'CANCELLED' | 'MISSING_RATE' }> = [];
  let rawSum = 0;

  const all = [
    ...(input.orderPayments ?? []),
    ...(input.invoicePayments ?? []),
  ];

  for (const payment of all) {
    if (!payment || !payment.id) continue;
    if (seenIds.has(payment.id)) continue;
    seenIds.add(payment.id);

    if (payment.cancelledAt) {
      skippedPayments.push({ id: payment.id, reason: 'CANCELLED' });
      continue;
    }

    const appliedRaw =
      payment.appliedAmount !== null && payment.appliedAmount !== undefined
        ? toFiniteNumber(payment.appliedAmount)
        : computePaymentAppliedAmount({
            amount: payment.amount,
            paymentCurrency: payment.currency,
            documentCurrency: input.orderCurrency,
            exchangeRate: payment.exchangeRate ?? input.orderExchangeRate,
          });

    if (appliedRaw === null || !Number.isFinite(appliedRaw)) {
      skippedPayments.push({ id: payment.id, reason: 'MISSING_RATE' });
      continue;
    }

    rawSum += appliedRaw;
    countedPaymentIds.push(payment.id);
  }

  return {
    paidAmount: roundMoney2(Math.max(0, rawSum)),
    countedPaymentIds,
    skippedPayments,
  };
}

export interface OrderDeliveryStatus {
  isOverdue: boolean;
  daysOverdue: number;
  daysUntilDue: number | null;
}

function toUtcDayIndex(value: string | Date): number | null {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (match) {
      return Math.floor(
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) /
          86_400_000,
      );
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000,
  );
}

/**
 * Overdue rule (TZ §6.3):
 * Delivery date is strictly before today AND status is NOT SHIPPED, COMPLETED, or CANCELLED.
 */
export function computeDeliveryOverdue(
  deliveryDate: string | Date | null | undefined,
  status: string,
  now: Date = new Date(),
): OrderDeliveryStatus {
  if (!deliveryDate) {
    return { isOverdue: false, daysOverdue: 0, daysUntilDue: null };
  }
  const dueDay = toUtcDayIndex(deliveryDate);
  const todayDay = Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) /
      86_400_000,
  );
  if (dueDay === null) {
    return { isOverdue: false, daysOverdue: 0, daysUntilDue: null };
  }
  const diff = dueDay - todayDay;
  if (isOrderTerminalStatus(status)) {
    return { isOverdue: false, daysOverdue: 0, daysUntilDue: null };
  }
  if (diff < 0) {
    return { isOverdue: true, daysOverdue: Math.abs(diff), daysUntilDue: null };
  }
  return { isOverdue: false, daysOverdue: 0, daysUntilDue: diff };
}
