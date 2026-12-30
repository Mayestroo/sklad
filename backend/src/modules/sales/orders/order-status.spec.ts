import {
  computeOrderPaymentMetrics,
  computeOrderShippingMetrics,
  computeDeliveryOverdue,
  sumOrderEffectivePayments,
} from '../../../../../shared/sales/order-status';

describe('shared/sales/order-status (TZ A–P core invariants)', () => {
  it('Scenario A: 20.00 USD paid on 20.00 USD order -> PAID', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: 20,
      currency: 'USD',
    });
    expect(res).toMatchObject({
      paidAmount: 20,
      totalAmount: 20,
      remainingAmount: 0,
      debtAmount: 0,
      overpaidAmount: 0,
      paymentPercent: 100,
      paymentStatus: 'PAID',
    });
  });

  it('Scenario B: 12.00 USD paid on 20.00 USD order -> PARTIALLY_PAID, remaining 8.00', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: 12,
      currency: 'USD',
    });
    expect(res).toMatchObject({
      paymentStatus: 'PARTIALLY_PAID',
      paidAmount: 12,
      remainingAmount: 8,
      overpaidAmount: 0,
      paymentPercent: 60,
    });
  });

  it('Scenario C: 0 paid -> UNPAID', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: 0,
      currency: 'USD',
    });
    expect(res).toMatchObject({
      paymentStatus: 'UNPAID',
      remainingAmount: 20,
      overpaidAmount: 0,
      paymentPercent: 0,
    });
  });

  it('Scenario D: 25.00 USD paid on 20.00 USD order -> OVERPAID, 5.00 advance', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: 25,
      currency: 'USD',
    });
    expect(res).toMatchObject({
      paymentStatus: 'OVERPAID',
      remainingAmount: 0,
      overpaidAmount: 5,
      paymentPercent: 125,
    });
  });

  it('handles rounding drift (19.999 USD vs 20.00 USD -> PAID)', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: 19.999,
      currency: 'USD',
    });
    expect(res.paymentStatus).toBe('PAID');
    expect(res.remainingAmount).toBe(0);
  });

  it('handles UZS integer rounding comparison (100000.4 vs 100000 -> PAID)', () => {
    const res = computeOrderPaymentMetrics({
      totalAmount: 100000,
      paidAmount: 100000.4,
      currency: 'UZS',
    });
    expect(res.paymentStatus).toBe('PAID');
  });

  it('Scenario E: excludes cancelled payments from effective sum', () => {
    const sum = sumOrderEffectivePayments({
      orderCurrency: 'USD',
      orderPayments: [
        { id: 'p1', amount: 12, currency: 'USD', cancelledAt: null },
        { id: 'p2', amount: 8, currency: 'USD', cancelledAt: new Date() },
      ],
    });
    expect(sum.paidAmount).toBe(12);
    expect(sum.countedPaymentIds).toEqual(['p1']);
    expect(sum.skippedPayments).toEqual([{ id: 'p2', reason: 'CANCELLED' }]);
  });

  it('Scenario F: converts cross-currency UZS payment on USD order using rate', () => {
    const sum = sumOrderEffectivePayments({
      orderCurrency: 'USD',
      orderPayments: [
        {
          id: 'p1',
          amount: 128000,
          currency: 'UZS',
          exchangeRate: 12800,
        },
      ],
    });
    expect(sum.paidAmount).toBe(10);
  });

  it('Scenario G: deduplicates payment present in both order and invoice lists', () => {
    const sum = sumOrderEffectivePayments({
      orderCurrency: 'USD',
      orderPayments: [{ id: 'p1', amount: 20, currency: 'USD' }],
      invoicePayments: [
        { id: 'p1', amount: 20, currency: 'USD' },
        { id: 'p2', amount: 5, currency: 'USD' },
      ],
    });
    expect(sum.paidAmount).toBe(25);
    expect(sum.countedPaymentIds).toEqual(['p1', 'p2']);
  });

  it('Scenario H: computes shipping status from line items', () => {
    expect(
      computeOrderShippingMetrics([{ quantity: 20, shippedQty: 0 }]),
    ).toMatchObject({
      totalQty: 20,
      totalShippedQty: 0,
      remainingQty: 20,
      shippingStatus: 'NOT_SHIPPED',
    });

    expect(
      computeOrderShippingMetrics([{ quantity: 20, shippedQty: 12 }]),
    ).toMatchObject({
      totalQty: 20,
      totalShippedQty: 12,
      remainingQty: 8,
      shippingStatus: 'PARTIALLY_SHIPPED',
    });

    expect(
      computeOrderShippingMetrics([{ quantity: 20, shippedQty: 20 }]),
    ).toMatchObject({
      totalQty: 20,
      totalShippedQty: 20,
      remainingQty: 0,
      shippingStatus: 'SHIPPED',
    });
  });

  it('Scenario L: computes overdue days and ignores terminal statuses', () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    expect(computeDeliveryOverdue('2026-12-26', 'NEW', now)).toEqual({
      isOverdue: true,
      daysOverdue: 3,
      daysUntilDue: null,
    });
    expect(computeDeliveryOverdue('2026-12-31', 'NEW', now)).toEqual({
      isOverdue: false,
      daysOverdue: 0,
      daysUntilDue: 2,
    });
    expect(computeDeliveryOverdue('2026-12-26', 'SHIPPED', now)).toEqual({
      isOverdue: false,
      daysOverdue: 0,
      daysUntilDue: null,
    });
    expect(computeDeliveryOverdue('2026-12-26', 'CANCELLED', now)).toEqual({
      isOverdue: false,
      daysOverdue: 0,
      daysUntilDue: null,
    });
  });
});
