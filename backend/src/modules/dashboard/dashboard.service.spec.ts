import { PrismaService } from '../../common/prisma';
import { DashboardService } from './dashboard.service';

describe('DashboardService debt projection', () => {
  it('converts sales totals to UZS while keeping native totals grouped by currency', async () => {
    const date = new Date('2026-10-09T10:00:00.000Z');
    const prisma = {
      salesInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'uzs-invoice',
            invoiceDate: date,
            totalAmount: 2000000,
            status: 'POSTED',
            currency: 'UZS',
            exchangeRate: 1,
          },
          {
            id: 'usd-invoice',
            invoiceDate: date,
            totalAmount: 100,
            status: 'POSTED',
            currency: 'USD',
            exchangeRate: 12800,
          },
        ]),
      },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);

    const result = await service.getSalesKPIs('tenant-1', {});

    expect(result.totalSales).toBe(3280000);
    expect(result.byCurrency).toEqual([
      { currency: 'UZS', amount: 2000000 },
      { currency: 'USD', amount: 100 },
    ]);
    expect(result.dynamics).toEqual([
      { period: date.toISOString().slice(0, 10), amount: 3280000 },
    ]);
  });

  it('keeps gross profit KPIs in UZS and excludes unposted invoices', async () => {
    const prisma = {
      financeTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      cashAccount: { findMany: jest.fn().mockResolvedValue([]) },
      salesInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            totalAmount: 110,
            vatAmount: 10,
            totalCogs: 600000,
            grossProfit: 600000,
            currency: 'USD',
            exchangeRate: 12000,
          },
        ]),
      },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);

    const result = await service.getFinanceKPIs('tenant-1', {});

    expect(prisma.salesInvoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'POSTED' }),
      }),
    );
    expect(result.profit).toEqual({
      grossProfit: 600000,
      netProfit: 600000,
      revenue: 1320000,
      cogs: 600000,
    });
  });

  it('groups receivables, payables, and advances without combining currencies', async () => {
    const prisma = {
      counterpartyBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            counterpartyId: 'cp-1',
            currency: 'USD',
            customerDebt: 100,
            supplierDebt: 0,
            counterparty: { name: 'Customer One' },
          },
          {
            counterpartyId: 'cp-2',
            currency: 'UZS',
            customerDebt: 0,
            supplierDebt: 200000,
            counterparty: { name: 'Supplier Two' },
          },
          {
            counterpartyId: 'cp-3',
            currency: 'USD',
            customerDebt: -30,
            supplierDebt: -40,
            counterparty: { name: 'Partner Three' },
          },
        ]),
      },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);

    const result = await service.getDebts('tenant-1');

    expect(result.receivable).toMatchObject({
      total: 110,
      byCurrency: [{ currency: 'USD', amount: 110 }],
      advancesByCurrency: [{ currency: 'USD', amount: 30 }],
      topDebtors: [
        { id: 'cp-1', name: 'Customer One', amount: 100, currency: 'USD' },
        { id: 'cp-3', name: 'Partner Three', amount: 10, currency: 'USD' },
      ],
    });
    expect(result.payable).toMatchObject({
      total: 200000,
      byCurrency: [{ currency: 'UZS', amount: 200000 }],
      advancesByCurrency: [{ currency: 'USD', amount: 40 }],
      topCreditors: [
        { id: 'cp-2', name: 'Supplier Two', amount: 200000, currency: 'UZS' },
      ],
    });
  });

  it('keeps finance KPI activity separate by cash account and transfer currency', async () => {
    const accounts = [
      {
        id: 'uzs-cash',
        accountType: 'UZS_CASH',
        name: { uz: 'UZS kassa', ru: 'UZS касса' },
        currency: 'UZS',
        balance: 0,
      },
      {
        id: 'usd-bank',
        accountType: 'BANK',
        name: { uz: 'USD bank', ru: 'USD банк' },
        currency: 'USD',
        balance: 10,
      },
      {
        id: 'uzs-bank',
        accountType: 'BANK',
        name: { uz: 'UZS bank', ru: 'UZS банк' },
        currency: 'UZS',
        balance: 0,
      },
    ];
    const prisma = {
      financeTransaction: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'tx-transfer',
            direction: 'TRANSFER',
            amount: 128000,
            currency: 'UZS',
            accountId: 'uzs-cash',
            account: accounts[0],
            transferToId: 'usd-bank',
            transferToAmount: 10,
            transferToAccount: accounts[1],
          },
          {
            id: 'tx-expense',
            direction: 'EXPENSE',
            amount: 100000,
            currency: 'UZS',
            accountId: 'uzs-bank',
            account: accounts[2],
            transferToId: null,
            transferToAmount: null,
            transferToAccount: null,
          },
        ]),
      },
      cashAccount: { findMany: jest.fn().mockResolvedValue(accounts) },
      salesInvoice: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);

    const result = await service.getFinanceKPIs('tenant-1', {});

    expect(result.summaryByAccount).toEqual([
      expect.objectContaining({
        accountId: 'uzs-cash',
        currency: 'UZS',
        transferOut: 128000,
        netCashFlow: -128000,
      }),
      expect.objectContaining({
        accountId: 'usd-bank',
        currency: 'USD',
        transferIn: 10,
        netCashFlow: 10,
      }),
      expect.objectContaining({
        accountId: 'uzs-bank',
        currency: 'UZS',
        totalExpense: 100000,
        netCashFlow: -100000,
      }),
    ]);

    const usdResult = await service.getFinanceKPIs('tenant-1', {
      currency: 'USD',
    });
    expect(usdResult.summaryByAccount).toEqual([
      expect.objectContaining({
        accountId: 'usd-bank',
        currency: 'USD',
        transferIn: 10,
      }),
    ]);
  });

  it('counts both ready-to-ship statuses in the pipeline (ADR 0018)', async () => {
    const prisma = {
      salesOrder: {
        groupBy: jest.fn().mockResolvedValue([
          { status: 'READY_TO_SHIP', _count: { _all: 2 } },
          { status: 'READY_FOR_SHIPMENT', _count: { _all: 3 } },
          { status: 'NEW', _count: { _all: 1 } },
        ]),
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { totalAmount: 0 } }),
      },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);

    const result = await service.getSalesOrderStats('tenant-1');

    expect(result.pipeline.READY_TO_SHIP).toBe(5);
    expect(result.pipeline.NEW).toBe(1);
  });
});

describe('DashboardService top products', () => {
  it('ranks products of the period by revenue converted at each invoice rate', async () => {
    const tea = {
      id: 'p-tea',
      name: { uz: 'Choy', ru: 'Чай' },
      sku: 'TEA',
      unitOfMeasure: 'kg',
    };
    const cup = {
      id: 'p-cup',
      name: { uz: 'Piyola', ru: 'Пиала' },
      sku: 'CUP',
      unitOfMeasure: 'piece',
    };
    const prisma = {
      salesInvoiceItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            quantity: 2.5,
            totalPrice: 500000,
            invoice: { currency: 'UZS', exchangeRate: 1 },
            product: tea,
          },
          {
            quantity: 10,
            totalPrice: 100,
            invoice: { currency: 'USD', exchangeRate: 12800 },
            product: cup,
          },
          {
            quantity: 1.5,
            totalPrice: 300000,
            invoice: { currency: 'UZS', exchangeRate: 1 },
            product: tea,
          },
        ]),
      },
    };

    const result = await new DashboardService(
      prisma as unknown as PrismaService,
    ).getTopProducts(
      'tenant-1',
      { date_from: '2026-12-01', date_to: '2026-12-10' },
      5,
    );

    expect(result).toEqual([
      expect.objectContaining({
        productId: 'p-cup',
        totalQuantity: 10,
        totalRevenue: 1280000,
        currency: 'UZS',
      }),
      expect.objectContaining({
        productId: 'p-tea',
        totalQuantity: 4,
        totalRevenue: 800000,
        currency: 'UZS',
      }),
    ]);
    const where = prisma.salesInvoiceItem.findMany.mock.calls[0][0].where;
    expect(where.invoice).toEqual(
      expect.objectContaining({
        tenantId: 'tenant-1',
        status: 'POSTED',
        invoiceDate: expect.any(Object),
      }),
    );
  });

  it('refuses a foreign-currency line without a usable rate', async () => {
    const prisma = {
      salesInvoiceItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            quantity: 1,
            totalPrice: 10,
            invoice: { currency: 'USD', exchangeRate: 0 },
            product: {
              id: 'p',
              name: { uz: 'x', ru: 'x' },
              sku: 'X',
              unitOfMeasure: 'piece',
            },
          },
        ]),
      },
    };
    await expect(
      new DashboardService(prisma as unknown as PrismaService).getTopProducts(
        'tenant-1',
        {},
        5,
      ),
    ).rejects.toThrow();
  });
});
