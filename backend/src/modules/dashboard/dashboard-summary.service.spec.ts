import { PrismaService } from '../../common/prisma';
import { AccountingReportsService } from '../accounting/reports/accounting-reports.service';
import { DashboardCacheService } from './dashboard-cache.service';
import { DashboardSummaryService } from './dashboard-summary.service';

const adminUser = {
  id: 'u-1',
  roles: ['company_admin'],
  permissions: [],
};

function makePrisma(overrides: Record<string, unknown> = {}) {
  return {
    cashAccount: { findMany: jest.fn().mockResolvedValue([]) },
    financeTransaction: { findMany: jest.fn().mockResolvedValue([]) },
    salesInvoice: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
    },
    salesInvoiceItem: { findMany: jest.fn().mockResolvedValue([]) },
    salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
    purchaseReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    counterpartyBalance: { findMany: jest.fn().mockResolvedValue([]) },
    product: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    productionDocument: { findMany: jest.fn().mockResolvedValue([]) },
    stockLevel: { findMany: jest.fn().mockResolvedValue([]) },
    journalEntry: { findMany: jest.fn().mockResolvedValue([]) },
    openingBalanceDocument: { count: jest.fn().mockResolvedValue(0) },
    exchangeRate: { findFirst: jest.fn().mockResolvedValue(null) },
    ...overrides,
  };
}

function makeReports(ok = true, issueCount = 0) {
  return {
    getHealth: jest.fn().mockResolvedValue({
      ok,
      issues: Array.from({ length: issueCount }, (_, i) => ({
        code: 'ENTRY_WITHOUT_LINES',
        severity: 'error',
        params: { entry: `JE-${i}` },
      })),
    }),
  };
}

describe('DashboardSummaryService (TZ v1.2)', () => {
  it('segregates money, sales, profit and debts by currency without summing or netting', async () => {
    const prisma = makePrisma({
      cashAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'acc-uzs',
            accountType: 'UZS_CASH',
            name: { uz: 'Naqd UZS', ru: 'Нал UZS' },
            currency: 'UZS',
            balance: 8_000_000,
          },
          {
            id: 'acc-usd',
            accountType: 'USD_CASH',
            name: { uz: 'Dollar kassa', ru: 'Доллары' },
            currency: 'USD',
            balance: 20_633.2,
          },
          {
            id: 'acc-empty',
            accountType: 'BANK',
            name: { uz: 'Bank', ru: 'Банк' },
            currency: 'UZS',
            balance: 0,
          },
        ]),
      },
      salesInvoice: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            // current sales
            { currency: 'UZS', totalAmount: 10_000_000 },
            { currency: 'USD', totalAmount: 1_000 },
          ])
          .mockResolvedValueOnce([]) // prev sales
          .mockResolvedValueOnce([
            // current profit
            {
              currency: 'UZS',
              exchangeRate: 1,
              totalAmount: 10_000_000,
              vatAmount: 0,
              totalCogs: 6_000_000,
            },
            {
              currency: 'USD',
              exchangeRate: 12_500,
              totalAmount: 1_000,
              vatAmount: 0,
              totalCogs: 6_250_000,
            },
          ])
          .mockResolvedValueOnce([]) // prev profit
          .mockResolvedValueOnce([]) // overdue customer attention
          .mockResolvedValueOnce([
            // dynamics
            {
              invoiceDate: new Date('2026-12-05T08:00:00Z'),
              currency: 'USD',
              totalAmount: 1_000,
            },
          ]),
        findFirst: jest.fn().mockResolvedValue({
          invoiceDate: new Date('2026-12-05T08:00:00Z'),
        }),
        count: jest.fn().mockResolvedValue(2),
      },
      counterpartyBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            counterpartyId: 'cp-1',
            currency: 'UZS',
            customerDebt: 5_000_000,
            supplierDebt: 2_000_000,
          },
          {
            counterpartyId: 'cp-2',
            currency: 'USD',
            customerDebt: 1_000,
            supplierDebt: 5_000,
          },
        ]),
      },
    });
    const service = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const res = await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });

    // Money segregated, UZS first then USD, empty account counted
    expect(res.widgets.money?.status).toBe('ok');
    if (res.widgets.money?.status === 'ok') {
      expect(res.widgets.money.data.totalsByCurrency).toEqual([
        { currency: 'UZS', amount: 8_000_000, periodIn: 0, periodOut: 0 },
        { currency: 'USD', amount: 20_633.2, periodIn: 0, periodOut: 0 },
      ]);
      expect(res.widgets.money.data.emptyAccountCount).toBe(1);
    }

    // Sales segregated
    expect(res.widgets.sales?.status).toBe('ok');
    if (res.widgets.sales?.status === 'ok') {
      expect(res.widgets.sales.data.byCurrency).toEqual([
        { currency: 'UZS', amount: 10_000_000, docCount: 1, prevAmount: 0 },
        { currency: 'USD', amount: 1_000, docCount: 1, prevAmount: 0 },
      ]);
    }

    // Profit segregated, USD sale with UZS batch cost marked costFxConverted=true (Test U)
    expect(res.widgets.profit?.status).toBe('ok');
    if (res.widgets.profit?.status === 'ok') {
      expect(res.widgets.profit.data.byCurrency).toEqual([
        {
          currency: 'UZS',
          revenue: 10_000_000,
          cogs: 6_000_000,
          grossProfit: 4_000_000,
          operatingExpense: 0,
          netProfit: 4_000_000,
          prevNetProfit: 0,
          costFxConverted: false,
        },
        {
          currency: 'USD',
          revenue: 1_000,
          cogs: 500,
          grossProfit: 500,
          operatingExpense: 0,
          netProfit: 500,
          prevNetProfit: 0,
          costFxConverted: true,
        },
      ]);
    }

    // Debts NOT netted (customerDebt=5M and supplierDebt=2M stay separate!)
    expect(res.widgets.debts?.status).toBe('ok');
    if (res.widgets.debts?.status === 'ok') {
      expect(res.widgets.debts.data.receivable.byCurrency).toEqual([
        { currency: 'UZS', amount: 5_000_000, docCount: 0, prevAmount: 0 },
        { currency: 'USD', amount: 1_000, docCount: 0, prevAmount: 0 },
      ]);
      expect(res.widgets.debts.data.payable.byCurrency).toEqual([
        { currency: 'UZS', amount: 2_000_000, docCount: 0, prevAmount: 0 },
        { currency: 'USD', amount: 5_000, docCount: 0, prevAmount: 0 },
      ]);
    }
  });

  it('orders attention items red-before-yellow and caps at 5 rows (TZ 5)', async () => {
    const prisma = makePrisma({
      product: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'p1', minStockAlert: 10, stockLevels: [{ quantity: 2 }] },
          ]),
        count: jest.fn().mockResolvedValue(2), // raw_material_no_price
      },
      salesInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            counterpartyId: 'c1',
            currency: 'UZS',
            totalAmount: 1_000_000,
            paidAmount: 0,
          },
        ]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      purchaseReceipt: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'r1',
            currency: 'UZS',
            totalAmount: 500_000,
            paidAmount: 0,
          },
        ]),
      },
      productionDocument: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pd1',
            warehouseId: 'w1',
            materials: [{ productId: 'm1', plannedQuantity: 10 }],
          },
        ]),
      },
      stockLevel: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { warehouseId: 'w1', productId: 'm1', quantity: 3 },
          ]),
      },
    });
    const service = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports(false, 2) as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const res = await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });

    expect(res.widgets.attention?.status).toBe('ok');
    if (res.widgets.attention?.status === 'ok') {
      expect(res.widgets.attention.data.totalCount).toBe(6);
      expect(res.widgets.attention.data.items).toHaveLength(5);
      // First 3 items are all error (red), last 2 are warning (yellow)
      expect(res.widgets.attention.data.items.map((i) => i.severity)).toEqual([
        'error',
        'error',
        'error',
        'warning',
        'warning',
      ]);
    }
  });

  it('isolates a failing widget without breaking the rest of the dashboard (Test J)', async () => {
    const prisma = makePrisma({
      salesInvoice: {
        findMany: jest.fn().mockRejectedValue(new Error('DB timeout')),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      cashAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'acc-1',
            accountType: 'UZS_CASH',
            name: { uz: 'Kassa', ru: 'Касса' },
            currency: 'UZS',
            balance: 1_500_000,
          },
        ]),
      },
    });
    const service = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const res = await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });

    expect(res.widgets.money?.status).toBe('ok');
    expect(res.widgets.sales?.status).toBe('error');
    expect(res.widgets.debts?.status).toBe('ok');
  });

  it('omits unauthorized widgets on the server for Cashier (Test K)', async () => {
    const cashier = {
      id: 'u-cashier',
      roles: ['cashier'],
      permissions: ['dashboard:view', 'finance:view', 'finance:create'],
    };
    const service = new DashboardSummaryService(
      makePrisma() as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const res = await service.getSummary('t1', cashier, {
      from: '2026-12-01',
      to: '2026-12-17',
    });

    expect(res.widgets.money).not.toBeNull();
    expect(res.widgets.sales).toBeNull();
    expect(res.widgets.profit).toBeNull();
    expect(res.permissions.quickActions.moneyInOut).toBe(true);
    expect(res.permissions.quickActions.newExpense).toBe(true);
    expect(res.permissions.quickActions.newSale).toBe(false);
    expect(res.permissions.quickActions.newReceipt).toBe(false);
  });

  it('caches clean responses and invalidates by tenant', async () => {
    const prisma = makePrisma();
    const cache = new DashboardCacheService();
    const service = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      cache,
    );

    await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(prisma.cashAccount.findMany).toHaveBeenCalledTimes(1);

    // Cached hit
    await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(prisma.cashAccount.findMany).toHaveBeenCalledTimes(1);

    // After event invalidation
    cache.invalidate('t1');
    await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(prisma.cashAccount.findMany).toHaveBeenCalledTimes(2);
  });

  it('returns topProducts in native sale currency while ranking by UZS equivalent', async () => {
    const prisma = makePrisma({
      salesInvoiceItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            quantity: 510,
            totalPrice: 362.1,
            invoice: { currency: 'USD', exchangeRate: 12090 },
            product: {
              id: 'p-mama',
              name: { uz: '10*10*40 qora mama', ru: '10*10*40 чёрная мама' },
              sku: 'PRD-8C7B089A',
              unitOfMeasure: 'piece',
            },
          },
          {
            quantity: 480,
            totalPrice: 340.8,
            invoice: { currency: 'USD', exchangeRate: 12090 },
            product: {
              id: 'p-papa',
              name: { uz: '10*10*40 qora papa', ru: '10*10*40 чёрная папа' },
              sku: 'PRD-9A345F47',
              unitOfMeasure: 'piece',
            },
          },
        ]),
      },
    });
    const service = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const summary = await service.getSummary('t1', adminUser, {
      from: '2026-12-01',
      to: '2026-12-29',
    });
    expect(summary.widgets.topProducts?.status).toBe('ok');
    if (summary.widgets.topProducts?.status === 'ok') {
      expect(summary.widgets.topProducts.data[0]).toMatchObject({
        productId: 'p-mama',
        totalQuantity: 510,
        revenueByCurrency: [{ currency: 'USD', amount: 362.1 }],
      });
      expect(summary.widgets.topProducts.data[1]).toMatchObject({
        productId: 'p-papa',
        totalQuantity: 480,
        revenueByCurrency: [{ currency: 'USD', amount: 340.8 }],
      });
    }
  });
});
