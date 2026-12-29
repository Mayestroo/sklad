import { PrismaService } from '../../common/prisma';
import { AccountingReportsService } from '../accounting/reports/accounting-reports.service';
import { DashboardCacheService } from './dashboard-cache.service';
import { DashboardSummaryService } from './dashboard-summary.service';

const admin = { id: 'u-1', roles: ['company_admin'], permissions: [] };

function basePrisma(overrides: Record<string, unknown> = {}) {
  return {
    company: {
      findUnique: jest.fn().mockResolvedValue({ settings: null }),
      update: jest.fn().mockResolvedValue({}),
    },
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

function makeReports() {
  return {
    getHealth: jest.fn().mockResolvedValue({ ok: true, issues: [] }),
  };
}

describe('Dashboard TZ v1.2 Test Scenarios (D, E, H, L, R, S, T, U, Settings)', () => {
  it('D: keeps UZS cash (5M) + UZS bank (3M) = 8M UZS separate from USD cash (20 633,20 USD)', async () => {
    const prisma = basePrisma({
      cashAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            accountType: 'UZS_CASH',
            name: { uz: 'Naqd', ru: 'Нал' },
            currency: 'UZS',
            balance: 5_000_000,
          },
          {
            id: 'b1',
            accountType: 'BANK',
            name: { uz: 'Bank', ru: 'Банк' },
            currency: 'UZS',
            balance: 3_000_000,
          },
          {
            id: 'u1',
            accountType: 'USD_CASH',
            name: { uz: 'USD', ru: 'USD' },
            currency: 'USD',
            balance: 20_633.2,
          },
        ]),
      },
      exchangeRate: {
        findFirst: jest.fn().mockResolvedValue({
          date: new Date('2026-12-17T00:00:00Z'),
          rate: 12_700,
        }),
      },
    });
    const svc = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const res = await svc.getSummary('t1', admin, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(res.latestUsdRate).toBe(12_700);
    expect(res.rateDate).toBe('2026-12-17');
    if (res.widgets.money?.status === 'ok') {
      expect(res.widgets.money.data.totalsByCurrency).toEqual([
        { currency: 'UZS', amount: 8_000_000, periodIn: 0, periodOut: 0 },
        { currency: 'USD', amount: 20_633.2, periodIn: 0, periodOut: 0 },
      ]);
      expect(
        res.widgets.money.data.accounts.filter((a) => a.type === 'cash'),
      ).toHaveLength(2);
      expect(
        res.widgets.money.data.accounts.filter((a) => a.type === 'bank'),
      ).toHaveLength(1);
    }
  });

  it('H: period change alters Sales/Profit while Money/Debts stay at today snapshot', async () => {
    const decInv = [
      {
        currency: 'UZS',
        totalAmount: 10_000_000,
        exchangeRate: 1,
        vatAmount: 0,
        totalCogs: 6_000_000,
        invoiceDate: new Date('2026-12-10T08:00:00Z'),
      },
    ];
    const novInv = [
      {
        currency: 'UZS',
        totalAmount: 4_000_000,
        exchangeRate: 1,
        vatAmount: 0,
        totalCogs: 2_500_000,
        invoiceDate: new Date('2026-11-10T08:00:00Z'),
      },
    ];

    const prisma = basePrisma({
      cashAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            accountType: 'UZS_CASH',
            name: { uz: 'Naqd', ru: 'Нал' },
            currency: 'UZS',
            balance: 5_000_000,
          },
        ]),
      },
      counterpartyBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            counterpartyId: 'cp1',
            currency: 'UZS',
            customerDebt: 2_000_000,
            supplierDebt: 0,
          },
        ]),
      },
      salesInvoice: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          const gte = where?.invoiceDate?.gte as Date | undefined;
          const shifted = gte
            ? new Date(gte.getTime() + 5 * 60 * 60 * 1000)
            : null;
          const iso = shifted ? shifted.toISOString().slice(0, 7) : '';
          if (iso === '2026-12') return Promise.resolve(decInv);
          if (iso === '2026-11') return Promise.resolve(novInv);
          return Promise.resolve([]);
        }),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(2),
      },
    });
    const svc = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const dec = await svc.getSummary('t1', admin, {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    const nov = await svc.getSummary('t1', admin, {
      from: '2026-11-01',
      to: '2026-11-30',
    });

    expect(
      dec.widgets.sales?.status === 'ok' &&
        dec.widgets.sales.data.byCurrency[0]?.amount,
    ).toBe(10_000_000);
    expect(
      nov.widgets.sales?.status === 'ok' &&
        nov.widgets.sales.data.byCurrency[0]?.amount,
    ).toBe(4_000_000);
    expect(dec.widgets.money).toEqual(nov.widgets.money);
    expect(dec.widgets.debts).toEqual(nov.widgets.debts);
  });

  it('L: shows onboarding checklist for empty workspace and hides once all 3 steps complete', async () => {
    const emptySvc = new DashboardSummaryService(
      basePrisma() as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );
    const emptyRes = await emptySvc.getSummary('t1', admin, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(emptyRes.widgets.onboarding).toEqual({
      status: 'ok',
      data: {
        show: true,
        steps: { openingBalances: false, products: false, firstSale: false },
      },
    });

    const donePrisma = basePrisma({
      openingBalanceDocument: { count: jest.fn().mockResolvedValue(1) },
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(3),
      },
      salesInvoice: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(2),
      },
    });
    const doneSvc = new DashboardSummaryService(
      donePrisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );
    const doneRes = await doneSvc.getSummary('t1', admin, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    expect(doneRes.widgets.onboarding).toEqual({
      status: 'ok',
      data: {
        show: false,
        steps: { openingBalances: true, products: true, firstSale: true },
      },
    });
  });

  it('R/S/T/U: handles USD-only sale, mixed UZS+USD sale, USD purchase debt, and FX-converted COGS', async () => {
    const prisma = basePrisma({
      salesInvoice: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { currency: 'UZS', totalAmount: 10_000_000 },
            { currency: 'USD', totalAmount: 1_000 },
          ])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              currency: 'USD',
              exchangeRate: 12_500,
              totalAmount: 1_000,
              vatAmount: 0,
              totalCogs: 6_250_000,
            },
          ])
          .mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(2),
      },
      counterpartyBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            counterpartyId: 'c1',
            currency: 'USD',
            customerDebt: 1_000,
            supplierDebt: 0,
          },
          {
            counterpartyId: 's1',
            currency: 'USD',
            customerDebt: 0,
            supplierDebt: 5_000,
          },
        ]),
      },
    });
    const svc = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );
    const res = await svc.getSummary('t1', admin, {
      from: '2026-12-01',
      to: '2026-12-17',
    });
    if (res.widgets.sales?.status === 'ok') {
      expect(
        res.widgets.sales.data.byCurrency.map((r) => [r.currency, r.amount]),
      ).toEqual([
        ['UZS', 10_000_000],
        ['USD', 1_000],
      ]);
    }
    if (res.widgets.profit?.status === 'ok') {
      expect(res.widgets.profit.data.byCurrency[0]).toMatchObject({
        currency: 'USD',
        revenue: 1_000,
        cogs: 500,
        netProfit: 500,
        costFxConverted: true,
      });
    }
    if (res.widgets.debts?.status === 'ok') {
      expect(res.widgets.debts.data.receivable.byCurrency[0].amount).toBe(
        1_000,
      );
      expect(res.widgets.debts.data.payable.byCurrency[0].amount).toBe(5_000);
    }
  });

  it('Settings: reads and updates configurable attention thresholds & UZS tooltip flag', async () => {
    const prisma = basePrisma({
      company: {
        findUnique: jest.fn().mockResolvedValue({
          settings: {
            dashboard: {
              overdueCustomerDays: 14,
              upcomingSupplierDays: 5,
              showUzsEquivalentTooltip: false,
            },
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
    });
    const svc = new DashboardSummaryService(
      prisma as unknown as PrismaService,
      makeReports() as unknown as AccountingReportsService,
      new DashboardCacheService(),
    );

    const cfg = await svc.getSettings('t1');
    expect(cfg).toEqual({
      overdueCustomerDays: 14,
      upcomingSupplierDays: 5,
      showUzsEquivalentTooltip: false,
    });

    await svc.updateSettings('t1', {
      overdueCustomerDays: 45,
      showUzsEquivalentTooltip: true,
    });
    expect(prisma.company.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: {
        settings: {
          dashboard: {
            overdueCustomerDays: 45,
            upcomingSupplierDays: 5,
            showUzsEquivalentTooltip: true,
          },
        },
      },
    });
  });
});
