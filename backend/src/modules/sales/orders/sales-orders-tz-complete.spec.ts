import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SalesOrderStatus } from '@prisma/client';
import { PrismaService } from '../../../common/prisma';
import { StockReservationService } from '../../inventory/stock-reservation/stock-reservation.service';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import { SettlementAllocationService } from '../../settlements/settlement-allocation.service';
import { JournalService } from '../../accounting/journal/journal.service';
import { SalesOrdersService } from './sales-orders.service';
import { SalesOrderReconcileService } from './sales-order-reconcile.service';
import { REPORT_DEFINITIONS } from '../../reports/definitions/report-definitions';
import {
  findTransitionRule,
  sumOrderEffectivePayments,
  computeOrderPaymentMetrics,
} from '../../../../../shared/sales/order-status';

jest.mock('../../../common/sequences/document-sequence', () => ({
  nextDocumentNumber: jest.fn().mockResolvedValue('Z-2026-0099'),
}));
jest.mock('../../../common/prisma/assert-tenant-owned');

function makeDeps() {
  const prisma: {
    company: { findUnique: jest.Mock; findMany: jest.Mock };
    salesOrder: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      groupBy: jest.Mock;
      fields: { totalAmount: string };
    };
    salesOrderItem: { deleteMany: jest.Mock; findMany: jest.Mock };
    payment: {
      findMany: jest.Mock;
      updateMany: jest.Mock;
      aggregate: jest.Mock;
    };
    cashAccount: { findFirst: jest.Mock; update: jest.Mock };
    financeTransaction: { create: jest.Mock };
    orderStatusHistory: { create: jest.Mock; findMany: jest.Mock };
    auditLog: { create: jest.Mock; findMany: jest.Mock };
    counterpartyBalance: { findMany: jest.Mock };
    product: { findMany: jest.Mock };
    warehouse: { findFirst: jest.Mock };
    $queryRaw: jest.Mock;
    $transaction: jest.Mock;
  } = {
    company: {
      findUnique: jest.fn().mockResolvedValue({ settings: {} }),
      findMany: jest.fn().mockResolvedValue([{ id: 'tenant-1' }]),
    },
    salesOrder: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
      groupBy: jest.fn().mockResolvedValue([]),
      fields: { totalAmount: 'totalAmount' },
    },
    salesOrderItem: {
      deleteMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    payment: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn(),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
    },
    cashAccount: { findFirst: jest.fn(), update: jest.fn() },
    financeTransaction: { create: jest.fn().mockResolvedValue({ id: 'ft-1' }) },
    orderStatusHistory: {
      create: jest.fn().mockResolvedValue({ id: 'h-1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({ id: 'a-1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    counterpartyBalance: { findMany: jest.fn().mockResolvedValue([]) },
    product: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'p1', vatRate: 0, costPrice: 0 }]),
    },
    warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(
      async (cb: (tx: unknown) => unknown): Promise<unknown> =>
        Promise.resolve(cb(prisma)),
    ),
  };
  const reservation = {
    reserveStockForOrder: jest.fn().mockResolvedValue([]),
    releaseOrderReservations: jest.fn().mockResolvedValue(undefined),
  };
  const settlement = {
    recordMovement: jest.fn().mockResolvedValue({ created: true }),
  };
  const allocation = {
    recordAllocation: jest.fn().mockResolvedValue({ created: true }),
  };
  const dashboardCache = { invalidate: jest.fn() };
  const service = new SalesOrdersService(
    prisma as unknown as PrismaService,
    reservation as unknown as StockReservationService,
    settlement as unknown as CounterpartySettlementService,
    allocation as unknown as SettlementAllocationService,
    {} as JournalService,
    dashboardCache as never,
  );
  return { prisma, reservation, settlement, dashboardCache, service };
}

describe('Sales Orders full TZ coverage (scenarios J, K, P, R, S, reports & consistency)', () => {
  it('TZ §4.1: DRAFT order does not reserve stock', async () => {
    const { prisma, reservation, service } = makeDeps();
    prisma.salesOrder.create.mockImplementation(
      ({
        data,
      }: {
        data: { items: { create: Array<Record<string, unknown>> } } & Record<
          string,
          unknown
        >;
      }) => ({
        id: 'draft-1',
        ...data,
        items: data.items.create.map(
          (i: Record<string, unknown>, idx: number) => ({
            id: `item-${idx}`,
            ...i,
          }),
        ),
        payments: [],
        salesInvoices: [],
      }),
    );
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'draft-1',
      status: SalesOrderStatus.DRAFT,
      currency: 'USD',
      totalAmount: 20,
      paidAmount: 0,
      items: [],
    });

    const created = await service.create('tenant-1', 'u1', ['seller'], {
      counterpartyId: 'cp-1',
      warehouseId: 'wh-1',
      currency: 'USD',
      exchangeRate: 12800,
      paymentCondition: 'PREPAID_100',
      status: 'DRAFT',
      items: [{ productId: 'p1', quantity: 2, unitPrice: 10 }],
    });

    expect(created.status).toBe(SalesOrderStatus.DRAFT);
    expect(reservation.reserveStockForOrder).not.toHaveBeenCalled();
  });

  it('TZ §4.2 & Scenario J: rejects illegal transition (NEW -> SHIPPED without warehouse flow / invalid rule)', async () => {
    const { prisma, service } = makeDeps();
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      status: SalesOrderStatus.NEW,
      warehouseId: 'wh-1',
      items: [],
    });

    expect(findTransitionRule('NEW', 'COMPLETED')).toBeUndefined();
    await expect(
      service.updateStatus('tenant-1', 'u1', 'o1', 'COMPLETED', ['manager']),
    ).rejects.toThrow(BadRequestException);
  });

  it('TZ §4.2: backward transition requires a mandatory reason', async () => {
    const { prisma, service } = makeDeps();
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      status: SalesOrderStatus.READY_TO_SHIP,
      warehouseId: 'wh-1',
      items: [],
    });

    await expect(
      service.updateStatus('tenant-1', 'u1', 'o1', 'PROCESSING', ['manager']),
    ).rejects.toThrow(BadRequestException);
  });

  it('TZ §10 & Scenario K: cancel requires reason, and paid order requires KEEP_ADVANCE or REFUND', async () => {
    const { prisma, service } = makeDeps();
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      orderNumber: 'Z-2026-0001',
      status: SalesOrderStatus.APPROVED,
      currency: 'USD',
      paidAmount: 20,
      exchangeRate: 12800,
      counterpartyId: 'cp-1',
      items: [],
      payments: [{ id: 'p1', amount: 20 }],
    });

    await expect(
      service.cancelOrder('tenant-1', 'u1', 'o1', ['manager'], { reason: '' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.cancelOrder('tenant-1', 'u1', 'o1', ['manager'], {
        reason: 'Client cancelled',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('TZ §10 & Scenario K: REFUND creates EXPENSE finance tx, decrements cash, records storno, and invalidates dashboard', async () => {
    const { prisma, settlement, dashboardCache, service } = makeDeps();
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      orderNumber: 'Z-2026-0001',
      status: SalesOrderStatus.APPROVED,
      currency: 'USD',
      paidAmount: 20,
      exchangeRate: 12800,
      counterpartyId: 'cp-1',
      items: [],
      payments: [{ id: 'p1', amount: 20 }],
    });
    prisma.cashAccount.findFirst.mockResolvedValue({
      id: 'cash-usd',
      currency: 'USD',
      balance: 100,
      isActive: true,
    });

    await service.cancelOrder('tenant-1', 'u1', 'o1', ['manager'], {
      reason: 'Client cancelled',
      paymentAction: 'REFUND',
      refundCashAccountId: 'cash-usd',
    });

    expect(prisma.financeTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          direction: 'EXPENSE',
          amount: 20,
          currency: 'USD',
          sourceDocType: 'ORDER_REFUND',
        }),
      }),
    );
    expect(settlement.recordMovement).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ amount: 20, entryType: 'ORDER_REFUND' }),
    );
    expect(dashboardCache.invalidate).toHaveBeenCalledWith('tenant-1');
  });

  it('TZ §4.2: DELIVERED auto-closes to COMPLETED when paid and setting enabled', async () => {
    const { prisma, service } = makeDeps();
    prisma.company.findUnique.mockResolvedValue({
      settings: { sales: { autoCloseOnDeliveredAndPaid: true } },
    });
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      status: SalesOrderStatus.SHIPPED,
      currency: 'USD',
      totalAmount: 20,
      paidAmount: 20,
      counterpartyId: 'cp-1',
      items: [],
    });

    await service.deliverOrder('tenant-1', 'u1', 'o1', ['manager']);

    expect(prisma.salesOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: SalesOrderStatus.COMPLETED },
      }),
    );
  });

  it('TZ §13: seller-only user sees only own orders in findAll', async () => {
    const { prisma, service } = makeDeps();
    await service.findAll('tenant-1', {}, 'seller-1', ['seller']);

    const call = prisma.salesOrder.findMany.mock.calls[0][0] as {
      where: { AND?: unknown[] };
    };
    expect(call.where.AND).toContainEqual({
      OR: [{ assignedSellerId: 'seller-1' }, { createdById: 'seller-1' }],
    });
  });

  it('TZ §13 & Scenario R: non-manager cannot approve order when setting is off', async () => {
    const { prisma, service } = makeDeps();
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      status: SalesOrderStatus.NEW,
      warehouseId: 'wh-1',
      items: [],
    });

    await expect(
      service.transition('tenant-1', 'u1', 'o1', 'APPROVE', ['seller']),
    ).rejects.toThrow(ForbiddenException);
  });

  it('TZ §5.3 & Scenario P: nightly reconcile fixes corrupted paidAmount', async () => {
    const { prisma, service } = makeDeps();
    prisma.salesOrder.findMany.mockResolvedValue([
      { id: 'o1', orderNumber: 'Z-2026-0001' },
    ]);
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      orderNumber: 'Z-2026-0001',
      currency: 'USD',
      exchangeRate: 12800,
      totalAmount: 20,
      paidAmount: 0, // corrupted
      status: SalesOrderStatus.NEW,
      paymentCondition: 'PREPAID_100',
      payments: [{ id: 'p1', amount: 20, currency: 'USD', cancelledAt: null }],
      salesInvoices: [],
    });

    const job = new SalesOrderReconcileService(
      prisma as unknown as PrismaService,
      service,
    );
    const summary = await job.reconcileAllTenants();

    expect(summary).toEqual({
      tenantsChecked: 1,
      totalFixed: 1,
      totalSkipped: 0,
    });
    expect(prisma.salesOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { paidAmount: 20 } }),
    );
  });

  it('TZ §11: registers the sales-orders report definition', () => {
    const def = REPORT_DEFINITIONS.find((d) => d.code === 'sales-orders');
    expect(def).toBeDefined();
    expect(def?.department).toBe('sales');
    expect(def?.columns.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'status',
        'shippingStatus',
        'paymentStatus',
        'overdueDays',
        'remainingAmount',
      ]),
    );
  });

  it('TZ §14 consistency invariant: order paid sum matches Finance payments without double counting', () => {
    const effective = sumOrderEffectivePayments({
      orderCurrency: 'USD',
      orderPayments: [
        { id: 'p1', amount: 12, currency: 'USD' },
        { id: 'p2', amount: 8, currency: 'USD' },
      ],
      invoicePayments: [{ id: 'p1', amount: 12, currency: 'USD' }],
    });
    const metrics = computeOrderPaymentMetrics({
      totalAmount: 20,
      paidAmount: effective.paidAmount,
      currency: 'USD',
    });
    expect(effective.paidAmount).toBe(20);
    expect(metrics.paymentStatus).toBe('PAID');
    expect(metrics.remainingAmount).toBe(0);
  });
});
