import { PrismaService } from '../../common/prisma';
import { AccountsService } from '../accounting/accounts/accounts.service';
import { AccountingReportsService } from '../accounting/reports/accounting-reports.service';
import { DashboardCacheService } from './dashboard-cache.service';
import { DashboardSummaryService } from './dashboard-summary.service';

/**
 * TZ v1.2 Test G (Izchillik, section 9 & 11 G & 12):
 * Bosh sahifa and Buxgalteriya «Valyuta bo'yicha» MUST return identical
 * Pul, Foyda and Qarzlar figures for every currency. Any drift fails this test.
 */
describe('Dashboard ↔ Accounting consistency (Test G)', () => {
  it('returns identical per-currency money, profit and debts from both modules', async () => {
    const accounts = [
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
    ];
    const transactions = [
      {
        direction: 'INCOME',
        amount: 2_000_000,
        currency: 'UZS',
        accountId: 'acc-uzs',
        transferToId: null,
        transferToAmount: null,
      },
      {
        direction: 'EXPENSE',
        amount: 300_000,
        currency: 'UZS',
        accountId: 'acc-uzs',
        transferToId: null,
        transferToAmount: null,
      },
    ];
    const invoices = [
      {
        currency: 'UZS',
        exchangeRate: 1,
        totalAmount: 10_000_000,
        vatAmount: 0,
        totalCogs: 6_000_000,
        invoiceDate: new Date('2026-12-10T08:00:00Z'),
      },
      {
        currency: 'USD',
        exchangeRate: 12_500,
        totalAmount: 1_000,
        vatAmount: 0,
        totalCogs: 6_250_000,
        invoiceDate: new Date('2026-12-11T08:00:00Z'),
      },
    ];
    const balances = [
      {
        counterpartyId: 'cp-1',
        currency: 'UZS',
        customerDebt: 4_000_000,
        supplierDebt: 1_500_000,
      },
      {
        counterpartyId: 'cp-2',
        currency: 'USD',
        customerDebt: 750,
        supplierDebt: 2_500,
      },
    ];

    const makePrisma = () => ({
      cashAccount: { findMany: jest.fn().mockResolvedValue(accounts) },
      financeTransaction: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(
              where.direction === 'EXPENSE'
                ? transactions.filter((t) => t.direction === 'EXPENSE')
                : transactions,
            ),
          ),
      },
      salesInvoice: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          const gte = where?.invoiceDate?.gte as Date | undefined;
          if (gte && gte.toISOString().slice(0, 7) === '2026-12') {
            return Promise.resolve(invoices);
          }
          return Promise.resolve([]);
        }),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(2),
      },
      salesInvoiceItem: { findMany: jest.fn().mockResolvedValue([]) },
      salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      counterpartyBalance: { findMany: jest.fn().mockResolvedValue(balances) },
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      productionDocument: { findMany: jest.fn().mockResolvedValue([]) },
      stockLevel: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntry: { findMany: jest.fn().mockResolvedValue([]) },
      openingBalanceDocument: { count: jest.fn().mockResolvedValue(0) },
      exchangeRate: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    });

    const accountsService = { ensureDefaultAccounts: jest.fn() };
    const reportsForDashboard = new AccountingReportsService(
      makePrisma() as unknown as PrismaService,
      accountsService as unknown as AccountsService,
    );
    const dashboardService = new DashboardSummaryService(
      makePrisma() as unknown as PrismaService,
      reportsForDashboard,
      new DashboardCacheService(),
    );
    const reportsService = new AccountingReportsService(
      makePrisma() as unknown as PrismaService,
      accountsService as unknown as AccountsService,
    );

    const admin = { id: 'u1', roles: ['company_admin'], permissions: [] };
    const [dash, acct] = await Promise.all([
      dashboardService.getSummary('t1', admin, {
        from: '2026-12-01',
        to: '2026-12-17',
      }),
      reportsService.getCurrencySummary('t1', '2026-12-01', '2026-12-17'),
    ]);

    expect(dash.widgets.money?.status).toBe('ok');
    expect(dash.widgets.profit?.status).toBe('ok');
    expect(dash.widgets.debts?.status).toBe('ok');

    if (dash.widgets.money?.status === 'ok') {
      expect(dash.widgets.money.data).toEqual(acct.money);
    }
    if (dash.widgets.profit?.status === 'ok') {
      expect(dash.widgets.profit.data).toEqual(acct.profit);
    }
    if (dash.widgets.debts?.status === 'ok') {
      expect(dash.widgets.debts.data).toEqual(acct.debts);
    }
  });
});
