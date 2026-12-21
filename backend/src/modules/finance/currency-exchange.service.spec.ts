import { BadRequestException } from '@nestjs/common';
import { ExchangeRateSource, TransactionStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma';
import { AccountsService } from '../accounting/accounts/accounts.service';
import { JournalService } from '../accounting/journal/journal.service';
import { DashboardCacheService } from '../dashboard/dashboard-cache.service';
import { CurrencyExchangeService } from './currency-exchange.service';

jest.mock('../../common/accounting-period/period-lock', () => ({
  assertPeriodOpen: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../common/sequences/document-sequence', () => ({
  nextDocumentNumber: jest.fn().mockResolvedValue('EX-2026-0001'),
}));
jest.mock('../../common/prisma/assert-tenant-owned', () => ({
  assertTenantOwned: jest.fn().mockResolvedValue(undefined),
}));

function makeAccounts(usdBalance: number, uzsBalance = 0) {
  return {
    usd: {
      id: 'acc-usd',
      tenantId: 't1',
      accountType: 'USD_CASH',
      name: { uz: 'Dollar kassa', ru: 'Долларовая касса' },
      currency: 'USD',
      balance: usdBalance,
      isActive: true,
    },
    uzs: {
      id: 'acc-uzs',
      tenantId: 't1',
      accountType: 'UZS_CASH',
      name: { uz: 'Naqd kassa', ru: 'Наличная касса' },
      currency: 'UZS',
      balance: uzsBalance,
      isActive: true,
    },
  };
}

function makeDeps(usdBalance: number, uzsBalance = 0) {
  const { usd, uzs } = makeAccounts(usdBalance, uzsBalance);
  const tx = {
    cashAccount: {
      findFirst: jest.fn().mockImplementation(({ where }) => {
        if (where.id === 'acc-usd') return Promise.resolve(usd);
        if (where.id === 'acc-uzs') return Promise.resolve(uzs);
        return Promise.resolve(null);
      }),
      update: jest.fn().mockResolvedValue({}),
    },
    currencyExchange: {
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: 'ex-1',
          ...data,
          fromAccount: usd,
          toAccount: uzs,
        }),
      ),
      findFirst: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    account: {
      findFirst: jest
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve({ id: `gl-${where.code}`, code: where.code }),
        ),
    },
  };
  const prisma = {
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const accountsService = {
    ensureDefaultAccounts: jest.fn().mockResolvedValue([]),
  };
  const journalService = {
    createJournalEntry: jest.fn().mockResolvedValue({}),
    reverseEntriesForSource: jest.fn().mockResolvedValue(undefined),
  };
  const cache = new DashboardCacheService();
  const invalidateSpy = jest.spyOn(cache, 'invalidate');
  const service = new CurrencyExchangeService(
    prisma as unknown as PrismaService,
    accountsService as unknown as AccountsService,
    journalService as unknown as JournalService,
    cache,
  );
  return { service, tx, journalService, invalidateSpy, usd, uzs };
}

describe('CurrencyExchangeService (TZ v1.2 section 14, Tests O/P/Q)', () => {
  it('converts 1 000 USD to 12 700 000 UZS atomically and posts journal + invalidates cache (Test O)', async () => {
    const { service, tx, journalService, invalidateSpy } = makeDeps(2_000, 0);

    const res = await service.create(
      't1',
      {
        fromAccountId: 'acc-usd',
        fromAmount: 1_000,
        toAccountId: 'acc-uzs',
        rate: 12_700,
        rateSource: ExchangeRateSource.CBU,
      },
      'u1',
    );

    expect(res.toAmount).toBe(12_700_000);
    expect(tx.cashAccount.update).toHaveBeenCalledWith({
      where: { id: 'acc-usd', tenantId: 't1' },
      data: { balance: { decrement: 1_000 } },
    });
    expect(tx.cashAccount.update).toHaveBeenCalledWith({
      where: { id: 'acc-uzs', tenantId: 't1' },
      data: { balance: { increment: 12_700_000 } },
    });
    expect(journalService.createJournalEntry).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith('t1');
  });

  it('blocks saving when source account has insufficient balance with clear message (Test P)', async () => {
    const { service, tx } = makeDeps(500, 0);

    await expect(
      service.create('t1', {
        fromAccountId: 'acc-usd',
        fromAmount: 1_000,
        toAccountId: 'acc-uzs',
        rate: 12_700,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create('t1', {
        fromAccountId: 'acc-usd',
        fromAmount: 1_000,
        toAccountId: 'acc-uzs',
        rate: 12_700,
      }),
    ).rejects.toThrow(/500.*USD.*1.*000.*USD/);

    expect(tx.cashAccount.update).not.toHaveBeenCalled();
  });

  it('reverses both accounts and posts storno on cancel (Test Q)', async () => {
    const { service, tx, journalService, invalidateSpy, usd, uzs } = makeDeps(
      1_000,
      12_700_000,
    );
    tx.currencyExchange.findFirst.mockResolvedValue({
      id: 'ex-1',
      tenantId: 't1',
      docNumber: 'EX-2026-0001',
      date: new Date('2026-12-17T05:00:00.000Z'),
      fromAccountId: 'acc-usd',
      fromAmount: 1_000,
      toAccountId: 'acc-uzs',
      toAmount: 12_700_000,
      rate: 12_700,
      rateSource: ExchangeRateSource.CBU,
      feeAmount: null,
      feeCurrency: null,
      status: TransactionStatus.POSTED,
      reversedOfId: null,
      fromAccount: usd,
      toAccount: uzs,
    });

    await service.cancel('t1', 'ex-1', 'u1');

    expect(tx.cashAccount.update).toHaveBeenCalledWith({
      where: { id: 'acc-usd', tenantId: 't1' },
      data: { balance: { increment: 1_000 } },
    });
    expect(tx.cashAccount.update).toHaveBeenCalledWith({
      where: { id: 'acc-uzs', tenantId: 't1' },
      data: { balance: { decrement: 12_700_000 } },
    });
    expect(tx.currencyExchange.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reversedOfId: 'ex-1',
          status: TransactionStatus.CANCELLED,
        }),
      }),
    );
    expect(journalService.reverseEntriesForSource).toHaveBeenCalledWith(
      tx,
      't1',
      'CurrencyExchange',
      'ex-1',
      'cancel',
    );
    expect(invalidateSpy).toHaveBeenCalledWith('t1');
  });

  it('rejects same-currency accounts (must use Transfer)', async () => {
    const { service, tx } = makeDeps(1_000, 0);
    tx.cashAccount.findFirst.mockImplementation(({ where }) =>
      Promise.resolve({
        id: where.id,
        tenantId: 't1',
        currency: 'UZS',
        balance: 5_000_000,
        isActive: true,
        name: { uz: 'Kassa', ru: 'Касса' },
      }),
    );

    await expect(
      service.create('t1', {
        fromAccountId: 'acc-a',
        fromAmount: 100_000,
        toAccountId: 'acc-b',
        rate: 1,
      }),
    ).rejects.toThrow(/O'tkazma/);
  });
});
