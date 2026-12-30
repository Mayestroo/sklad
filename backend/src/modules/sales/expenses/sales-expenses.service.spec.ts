import { BadRequestException } from '@nestjs/common';
import { SalesExpensesService } from './sales-expenses.service';

describe('SalesExpensesService', () => {
  const mockPrisma = {
    salesExpense: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    salesInvoice: { findFirst: jest.fn() },
    counterparty: { findFirst: jest.fn() },
    cashAccount: { findFirst: jest.fn(), update: jest.fn() },
    financeTransaction: { create: jest.fn(), updateMany: jest.fn() },
    account: { findFirst: jest.fn() },
    accountingPeriod: { findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  const mockJournal = {
    createJournalEntry: jest.fn(),
    reverseEntriesForSource: jest.fn(),
  };
  const mockSettlement = { recordMovement: jest.fn() };

  let service: SalesExpensesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SalesExpensesService(
      mockPrisma as never,
      mockJournal as never,
      mockSettlement as never,
    );
  });

  it('rejects USD expense without a positive exchange rate', async () => {
    await expect(
      service.create('t-1', 'u-1', {
        expenseType: 'DELIVERY',
        amount: 50,
        currency: 'USD',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('aggregates posted KPI stats separately per currency without converting', async () => {
    mockPrisma.salesExpense.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { expenseType: 'DELIVERY', currency: 'USD', amount: 40, vatAmount: 0 },
        {
          expenseType: 'DELIVERY',
          currency: 'UZS',
          amount: 150000,
          vatAmount: 0,
        },
        {
          expenseType: 'COMMISSION',
          currency: 'USD',
          amount: 10,
          vatAmount: 0,
        },
        {
          expenseType: 'MARKETING',
          currency: 'UZS',
          amount: 50000,
          vatAmount: 0,
        },
      ]);
    mockPrisma.salesExpense.count.mockResolvedValue(0);

    const res = await service.findAll('t-1', {});
    expect(res.stats.delivery).toEqual([
      { currency: 'USD', amount: 40 },
      { currency: 'UZS', amount: 150000 },
    ]);
    expect(res.stats.commission).toEqual([{ currency: 'USD', amount: 10 }]);
    expect(res.stats.marketing).toEqual([{ currency: 'UZS', amount: 50000 }]);
    expect(res.stats.all).toEqual([
      { currency: 'USD', amount: 50 },
      { currency: 'UZS', amount: 200000 },
    ]);
  });

  it('refuses to delete a posted sales expense directly', async () => {
    mockPrisma.salesExpense.findFirst.mockResolvedValue({
      id: 'se-1',
      tenantId: 't-1',
      status: 'POSTED',
    });
    await expect(service.remove('t-1', 'se-1')).rejects.toThrow(
      BadRequestException,
    );
  });
});
