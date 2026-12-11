import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FinanceService } from './finance.service';
import { JournalService } from '../accounting/journal/journal.service';
import { AccountsService } from '../accounting/accounts/accounts.service';
import { PrismaService } from '../../common/prisma';
import {
  TransactionDirection,
  TransactionStatus,
  SalesDocStatus,
  SalesPaymentStatus,
  PurchaseDocStatus,
  PurchasePaymentStatus,
  ServicePaymentStatus,
  CounterpartySettlementSide,
  SettlementAllocationTarget,
} from '@prisma/client';
import { CounterpartySettlementService } from '../settlements/counterparty-settlement.service';
import { SettlementAllocationService } from '../settlements/settlement-allocation.service';
jest.mock('../../common/accounting-period/period-lock');

/** A journal line as the service hands it to the journal (amounts in the ledger currency). */
type PostedLine = {
  debitAccountId?: string | null;
  creditAccountId?: string | null;
  amount: number;
  description?: string;
};

describe('FinanceService Settlement Unit Test Suite', () => {
  let service: FinanceService;
  function buildPrisma() {
    return {
      journalEntry: { findMany: jest.fn() },
      payment: { findFirst: jest.fn(), updateMany: jest.fn() },
      company: { findUnique: jest.fn() },
      cashAccount: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn(),
        // The service re-checks the post-decrement balance it gets back.
        update: jest.fn().mockResolvedValue({ balance: 0 }),
      },
      financeTransaction: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      counterparty: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cp-1',
          tenantId: 'tenant-1',
          type: 'CUSTOMER',
        }),
        update: jest.fn(),
        findMany: jest.fn(),
      },
      counterpartyBalance: {
        findMany: jest.fn(),
        upsert: jest.fn(),
        findUnique: jest.fn(),
      },
      settlementAllocation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      counterpartySettlementEntry: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ledger-entry-1' }),
      },
      salesInvoice: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      salesOrder: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      purchaseReceipt: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      serviceAct: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      salesReturn: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      purchaseReturn: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      additionalExpense: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      // Chart-of-accounts lookups for Finance journal postings: id = code.
      account: {
        findFirst: jest.fn(async ({ where }: { where: { code: string } }) => ({
          id: `acct-${where.code}`,
          code: where.code,
        })),
      },
      $transaction: jest.fn(
        async (cb: (tx: unknown) => unknown): Promise<unknown> =>
          Promise.resolve(cb(prisma)),
      ),
    };
  }
  let prisma: ReturnType<typeof buildPrisma>;
  let settlementService: { recordMovement: jest.Mock };
  let journalService: {
    reverseEntriesForSource: jest.Mock;
    createJournalEntry: jest.Mock;
    reverseEntry?: jest.Mock;
  };
  let allocationService: {
    recordAllocation: jest.Mock;
    reverseAllocation: jest.Mock;
  };

  beforeEach(async () => {
    journalService = {
      reverseEntriesForSource: jest.fn().mockResolvedValue(undefined),
      createJournalEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };
    settlementService = {
      recordMovement: jest.fn().mockResolvedValue({ created: true }),
    };
    allocationService = {
      recordAllocation: jest.fn().mockResolvedValue({ created: true }),
      reverseAllocation: jest.fn().mockResolvedValue({ created: true }),
    };
    prisma = buildPrisma();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FinanceService,
        { provide: PrismaService, useValue: prisma },
        { provide: CounterpartySettlementService, useValue: settlementService },
        { provide: SettlementAllocationService, useValue: allocationService },
        { provide: JournalService, useValue: journalService },
        {
          provide: AccountsService,
          useValue: { ensureDefaultAccounts: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<FinanceService>(FinanceService);
  });

  describe('Dashboard settlement projections', () => {
    it('creates the three separate default accounts with their own denominations', async () => {
      prisma.cashAccount.findMany.mockResolvedValue([]);

      await service.ensureDefaultAccounts('tenant-1');

      expect(prisma.cashAccount.upsert).toHaveBeenCalledTimes(3);
      expect(
        prisma.cashAccount.upsert.mock.calls.map(
          ([args]: [
            { create: { accountType: string; currency: string } },
          ]) => ({
            accountType: args.create.accountType,
            currency: args.create.currency,
          }),
        ),
      ).toEqual([
        { accountType: 'UZS_CASH', currency: 'UZS' },
        { accountType: 'USD_CASH', currency: 'USD' },
        { accountType: 'BANK', currency: 'UZS' },
      ]);
    });

    it('keeps cash-flow dashboard totals separate by native currency', async () => {
      const usdCash = {
        id: 'usd-cash',
        accountType: 'USD_CASH',
        name: { uz: 'USD', ru: 'USD' },
        currency: 'USD',
        balance: 250,
      };
      const uzsCash = {
        id: 'uzs-cash',
        accountType: 'UZS_CASH',
        name: { uz: 'UZS', ru: 'UZS' },
        currency: 'UZS',
        balance: 800000,
      };
      const bank = {
        id: 'bank',
        accountType: 'BANK',
        name: { uz: 'Bank', ru: 'Банк' },
        currency: 'UZS',
        balance: 1200000,
      };
      prisma.cashAccount.findMany.mockResolvedValue([usdCash, uzsCash, bank]);
      const now = new Date();
      prisma.financeTransaction.findMany.mockResolvedValue([
        {
          accountId: usdCash.id,
          account: usdCash,
          direction: TransactionDirection.INCOME,
          amount: 100,
          currency: 'USD',
          transactionDate: now,
        },
        {
          accountId: usdCash.id,
          account: usdCash,
          direction: TransactionDirection.EXPENSE,
          amount: 20,
          currency: 'USD',
          transactionDate: now,
        },
        {
          accountId: uzsCash.id,
          account: uzsCash,
          direction: TransactionDirection.INCOME,
          amount: 500000,
          currency: 'UZS',
          transactionDate: now,
        },
      ]);
      prisma.counterpartyBalance.findMany = jest.fn();
      prisma.counterpartyBalance.findMany.mockResolvedValue([]);
      prisma.purchaseReceipt.findFirst.mockResolvedValue(null);
      prisma.salesInvoice.findFirst.mockResolvedValue(null);
      prisma.company = { findUnique: jest.fn().mockResolvedValue(null) };

      const metrics = await service.getDashboardMetrics('tenant-1');

      expect(metrics.today.byCurrency).toEqual([
        { currency: 'USD', income: 100, expense: 20, netCashFlow: 80 },
        { currency: 'UZS', income: 500000, expense: 0, netCashFlow: 500000 },
      ]);
      expect(metrics.today.income).toBe(0);
      expect(metrics.balances.accountCurrencies).toEqual({
        dollarKassa: 'USD',
        naqdKassa: 'UZS',
        hisobRaqam: 'UZS',
      });
      expect(metrics.balances.totalLiquidUZSEquivalent).toBe(2000000);
    });

    it('returns finance summaries per account instead of merging same-currency tills', async () => {
      const accounts = [
        {
          id: 'uzs-cash',
          accountType: 'UZS_CASH',
          name: { uz: 'UZS kassa', ru: 'UZS касса' },
          currency: 'UZS',
          balance: 500,
        },
        {
          id: 'uzs-bank',
          accountType: 'BANK',
          name: { uz: 'Bank hisobi', ru: 'Банковский счёт' },
          currency: 'UZS',
          balance: 800,
        },
      ];
      prisma.cashAccount.findMany.mockResolvedValue(accounts);
      prisma.financeTransaction.findMany.mockResolvedValue([
        {
          accountId: 'uzs-cash',
          account: accounts[0],
          direction: TransactionDirection.INCOME,
          amount: 300,
          currency: 'UZS',
        },
        {
          accountId: 'uzs-bank',
          account: accounts[1],
          direction: TransactionDirection.EXPENSE,
          amount: 100,
          currency: 'UZS',
        },
        {
          accountId: 'uzs-cash',
          account: accounts[0],
          transferToId: 'uzs-bank',
          transferToAmount: 50,
          transferToAccount: accounts[1],
          direction: TransactionDirection.TRANSFER,
          amount: 50,
          currency: 'UZS',
        },
      ]);

      const summary = await service.getSummary('tenant-1', {});

      expect(summary.summaryByAccount).toEqual([
        {
          accountId: 'uzs-cash',
          accountType: 'UZS_CASH',
          name: accounts[0].name,
          currency: 'UZS',
          totalIncome: 300,
          totalExpense: 0,
          transferIn: 0,
          transferOut: 50,
          netCashFlow: 250,
        },
        {
          accountId: 'uzs-bank',
          accountType: 'BANK',
          name: accounts[1].name,
          currency: 'UZS',
          totalIncome: 0,
          totalExpense: 100,
          transferIn: 50,
          transferOut: 0,
          netCashFlow: -50,
        },
      ]);
      expect(summary.summaryByCurrency).toEqual([
        {
          currency: 'UZS',
          totalIncome: 300,
          totalExpense: 100,
          netCashFlow: 200,
        },
      ]);
    });

    it('includes the destination account when filtering transfer summaries by target currency', async () => {
      const accounts = [
        {
          id: 'uzs-cash',
          accountType: 'UZS_CASH',
          name: { uz: 'UZS kassa', ru: 'UZS касса' },
          currency: 'UZS',
          balance: 0,
        },
        {
          id: 'usd-cash',
          accountType: 'USD_CASH',
          name: { uz: 'USD kassa', ru: 'USD касса' },
          currency: 'USD',
          balance: 10,
        },
      ];
      prisma.cashAccount.findMany.mockResolvedValue(accounts);
      prisma.financeTransaction.findMany.mockResolvedValue([
        {
          accountId: 'uzs-cash',
          account: accounts[0],
          transferToId: 'usd-cash',
          transferToAmount: 10,
          transferToAccount: accounts[1],
          direction: TransactionDirection.TRANSFER,
          amount: 128000,
          currency: 'UZS',
        },
      ]);

      const summary = await service.getSummary('tenant-1', { currency: 'USD' });

      expect(summary.summaryByCurrency).toEqual([]);
      expect(summary.summaryByAccount).toEqual([
        expect.objectContaining({
          accountId: 'usd-cash',
          currency: 'USD',
          transferIn: 10,
          transferOut: 0,
          netCashFlow: 10,
        }),
      ]);
    });

    it('keeps same-currency cash and bank flows separate by account', async () => {
      const cashAccount = {
        id: 'uzs-cash',
        accountType: 'UZS_CASH',
        name: { uz: 'UZS kassa', ru: 'UZS касса' },
        currency: 'UZS',
        balance: 300000,
      };
      const bankAccount = {
        id: 'uzs-bank',
        accountType: 'BANK',
        name: { uz: 'Bank hisobi', ru: 'Банковский счёт' },
        currency: 'UZS',
        balance: 700000,
      };
      prisma.cashAccount.findMany.mockResolvedValue([cashAccount, bankAccount]);
      const now = new Date();
      prisma.financeTransaction.findMany.mockResolvedValue([
        {
          accountId: cashAccount.id,
          account: cashAccount,
          direction: TransactionDirection.INCOME,
          amount: 120000,
          currency: 'UZS',
          transactionDate: now,
        },
        {
          accountId: bankAccount.id,
          account: bankAccount,
          direction: TransactionDirection.EXPENSE,
          amount: 45000,
          currency: 'UZS',
          transactionDate: now,
        },
      ]);
      prisma.counterpartyBalance.findMany = jest.fn().mockResolvedValue([]);
      prisma.purchaseReceipt.findFirst.mockResolvedValue(null);
      prisma.salesInvoice.findFirst.mockResolvedValue(null);
      prisma.company = { findUnique: jest.fn().mockResolvedValue(null) };

      const metrics = await service.getDashboardMetrics('tenant-1');

      expect(metrics.month.byAccount).toEqual([
        {
          accountId: 'uzs-cash',
          accountType: 'UZS_CASH',
          name: cashAccount.name,
          currency: 'UZS',
          income: 120000,
          expense: 0,
          transferIn: 0,
          transferOut: 0,
          netCashFlow: 120000,
        },
        {
          accountId: 'uzs-bank',
          accountType: 'BANK',
          name: bankAccount.name,
          currency: 'UZS',
          income: 0,
          expense: 45000,
          transferIn: 0,
          transferOut: 0,
          netCashFlow: -45000,
        },
      ]);
    });

    it('shows a currency conversion as outflow in the source till and inflow in the target till', async () => {
      const uzsCash = {
        id: 'uzs-cash',
        accountType: 'UZS_CASH',
        name: { uz: 'UZS kassa', ru: 'UZS касса' },
        currency: 'UZS',
        balance: 0,
      };
      const usdCash = {
        id: 'usd-cash',
        accountType: 'USD_CASH',
        name: { uz: 'USD kassa', ru: 'USD касса' },
        currency: 'USD',
        balance: 10,
      };
      const bank = {
        id: 'uzs-bank',
        accountType: 'BANK',
        name: { uz: 'Bank', ru: 'Банк' },
        currency: 'UZS',
        balance: 0,
      };
      prisma.cashAccount.findMany.mockResolvedValue([uzsCash, usdCash, bank]);
      prisma.financeTransaction.findMany.mockResolvedValue([
        {
          accountId: uzsCash.id,
          account: uzsCash,
          transferToId: usdCash.id,
          transferToAccount: usdCash,
          direction: TransactionDirection.TRANSFER,
          amount: 128000,
          transferToAmount: 10,
          currency: 'UZS',
          transactionDate: new Date(),
        },
      ]);
      prisma.counterpartyBalance.findMany = jest.fn().mockResolvedValue([]);
      prisma.purchaseReceipt.findFirst.mockResolvedValue(null);
      prisma.salesInvoice.findFirst.mockResolvedValue(null);
      prisma.company = { findUnique: jest.fn().mockResolvedValue(null) };

      const metrics = await service.getDashboardMetrics('tenant-1');

      expect(metrics.month.byAccount).toEqual([
        expect.objectContaining({
          accountId: 'uzs-cash',
          currency: 'UZS',
          transferOut: 128000,
          netCashFlow: -128000,
        }),
        expect.objectContaining({
          accountId: 'usd-cash',
          currency: 'USD',
          transferIn: 10,
          netCashFlow: 10,
        }),
        expect.objectContaining({
          accountId: 'uzs-bank',
          currency: 'UZS',
          transferIn: 0,
          transferOut: 0,
          netCashFlow: 0,
        }),
      ]);
      expect(metrics.month.byCurrency).toEqual([]);
    });

    it('returns receivables, payables, and advances by native currency', async () => {
      prisma.cashAccount.findMany.mockResolvedValue([]);
      prisma.financeTransaction.findMany.mockResolvedValue([]);
      prisma.counterpartyBalance.findMany = jest.fn().mockResolvedValue([
        { currency: 'USD', customerDebt: 100, supplierDebt: 20 },
        { currency: 'UZS', customerDebt: -30, supplierDebt: -40 },
      ]);
      prisma.purchaseReceipt.findFirst = jest.fn().mockResolvedValue(null);
      prisma.salesInvoice = {
        ...prisma.salesInvoice,
        findFirst: jest.fn().mockResolvedValue(null),
      };
      prisma.company = { findUnique: jest.fn().mockResolvedValue(null) };

      const metrics = await service.getDashboardMetrics('tenant-1');

      expect(metrics.debts).toEqual({
        receivables: 0,
        payables: 0,
        receivablesByCurrency: [
          { currency: 'USD', amount: 80 },
          { currency: 'UZS', amount: 10 },
        ],
        payablesByCurrency: [],
        customerAdvancesByCurrency: [{ currency: 'UZS', amount: 30 }],
        supplierAdvancesByCurrency: [{ currency: 'UZS', amount: 40 }],
      });
    });
  });

  describe('Direct Sales Invoice Payment Settlement', () => {
    it('should directly update paidAmount and transition paymentStatus to PAID when amount satisfies debt', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        currency: 'UZS',
        balance: 1000000,
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-1',
        amount: 5000000,
      });
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        totalAmount: 5000000,
        paidAmount: 0,
      });

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 5000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        sourceDocType: 'SalesInvoice',
        sourceDocId: 'inv-1',
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-1',
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.CUSTOMER,
          amount: -5000000,
        }),
      );
      expect(allocationService.recordAllocation).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-1',
          counterpartyId: 'cust-1',
          financeTransactionId: 'tx-1',
          targetType: SettlementAllocationTarget.SALES_INVOICE,
          targetId: 'inv-1',
          amount: 5000000,
        }),
      );

      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-1' },
        data: {
          paidAmount: 5000000,
          paymentStatus: SalesPaymentStatus.PAID,
        },
      });
    });

    it('requires a settlement side for an unlinked counterparty income', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        balance: 1000,
        currency: 'UZS',
      });
      prisma.counterparty.findFirst.mockResolvedValue({
        id: 'cp-both',
        tenantId: 'tenant-1',
        type: 'BOTH',
      });

      await expect(
        service.createIncome('tenant-1', {
          accountId: 'acc-1',
          amount: 100,
          currency: 'UZS',
          counterpartyId: 'cp-both',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('requires an explicit exchange rate for a direct USD cash transaction', async () => {
      await expect(
        service.createIncome('tenant-1', {
          accountId: 'usd-cash',
          amount: 100,
          currency: 'USD',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
    });

    it('stores the explicit UZS-per-USD rate with a direct USD cash transaction', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'usd-cash',
        accountType: 'USD_CASH',
        currency: 'USD',
        balance: 0,
        isActive: true,
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'usd-income-1',
      });

      await service.createIncome('tenant-1', {
        accountId: 'usd-cash',
        amount: 25,
        currency: 'USD',
        exchangeRate: 12950,
      });

      expect(prisma.financeTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'USD',
            exchangeRate: 12950,
            accountId: 'usd-cash',
          }),
        }),
      );
    });

    it('classifies a supplier refund separately from customer income', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'USD_CASH',
        balance: 1000,
        currency: 'USD',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-supplier-refund',
        amount: 100,
      });
      prisma.counterparty.findFirst.mockResolvedValue({
        id: 'cp-both',
        tenantId: 'tenant-1',
        type: 'BOTH',
      });
      prisma.counterpartyBalance.findUnique.mockResolvedValue({
        supplierDebt: -250,
        customerDebt: 0,
      });

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 100,
        currency: 'USD',
        exchangeRate: 12800,
        counterpartyId: 'cp-both',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          side: CounterpartySettlementSide.SUPPLIER,
          amount: 100,
          currency: 'USD',
        }),
      );
      expect(prisma.counterparty.update).not.toHaveBeenCalled();
    });
  });

  describe('Sales Order Pre-Payment Settlement', () => {
    it('should accept prepayment on SalesOrder and transition status to PAYMENT_CONFIRMED when 100% paid', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        balance: 500000,
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-ord-1',
        amount: 10000000,
      });
      prisma.salesOrder.findFirst.mockResolvedValue({
        id: 'ord-1',
        counterpartyId: 'cust-1',
        currency: 'UZS',
        totalAmount: 10000000,
        paidAmount: 0,
        paymentCondition: 'PREPAID_100',
        status: 'AWAITING_PAYMENT',
      });

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 10000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        sourceDocType: 'SalesOrder',
        sourceDocId: 'ord-1',
      });

      expect(prisma.salesOrder.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'ord-1' },
        data: {
          paidAmount: 10000000,
          status: 'PAYMENT_CONFIRMED',
        },
      });
    });
  });

  describe('FIFO Auto-Allocation Settlement across open Invoices', () => {
    it('should auto-distribute unassigned customer payment across open invoices via FIFO order', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        currency: 'UZS',
        balance: 0,
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-2',
        amount: 4000000,
      });

      prisma.salesInvoice.findMany.mockResolvedValue([
        {
          id: 'inv-1',
          totalAmount: 3000000,
          paidAmount: 1000000,
          invoiceDate: new Date('2026-01-01'),
        },
        {
          id: 'inv-2',
          totalAmount: 5000000,
          paidAmount: 0,
          invoiceDate: new Date('2026-01-05'),
        },
      ]);
      prisma.salesInvoice.findFirst.mockImplementation(({ where }) => ({
        id: where.id,
        totalAmount: where.id === 'inv-1' ? 3000000 : 5000000,
        paidAmount: where.id === 'inv-1' ? 1000000 : 0,
      }));

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 4000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
      });

      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-1' },
        data: {
          paidAmount: 3000000,
          paymentStatus: SalesPaymentStatus.PAID,
        },
      });

      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-2' },
        data: {
          paidAmount: 2000000,
          paymentStatus: SalesPaymentStatus.PARTIALLY_PAID,
        },
      });
    });
  });

  describe('Advance (oldindan to\x27lov)', () => {
    beforeEach(() => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        currency: 'UZS',
        balance: 10000000,
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-adv',
        amount: 4000000,
      });
      prisma.salesInvoice.findMany.mockResolvedValue([
        {
          id: 'inv-1',
          totalAmount: 3000000,
          paidAmount: 0,
          invoiceDate: new Date('2026-01-01'),
        },
      ]);
    });

    it('keeps an advance receipt on the customer instead of closing open invoices by FIFO', async () => {
      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 4000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
        isAdvance: true,
      });

      expect(prisma.salesInvoice.update).not.toHaveBeenCalled();
      expect(prisma.financeTransaction.create).toHaveBeenCalled();
    });

    it('rejects an advance receipt on the supplier side', async () => {
      await expect(
        service.createIncome('tenant-1', {
          accountId: 'acc-1',
          amount: 4000000,
          currency: 'UZS',
          counterpartyId: 'cust-1',
          settlementSide: CounterpartySettlementSide.SUPPLIER,
          isAdvance: true,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
    });

    it('rejects an advance without a counterparty', async () => {
      await expect(
        service.createExpense('tenant-1', {
          accountId: 'acc-1',
          amount: 100,
          currency: 'UZS',
          isAdvance: true,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Direct Purchase Receipt Settlement (Expense)', () => {
    it('does not post a UZS expense into an account configured as USD cash', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'cash-usd',
        accountType: 'USD_CASH',
        currency: 'UZS',
        balance: 1000,
        isActive: true,
      });

      await expect(
        service.createExpense('tenant-1', {
          accountId: 'cash-usd',
          amount: 100,
          currency: 'UZS',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
    });

    it('should reduce supplierDebt and update PurchaseReceipt to PAID', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-bank',
        accountType: 'BANK',
        balance: 20000000,
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-exp-1',
        amount: 15000000,
      });
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rcp-1',
        counterpartyId: 'supp-1',
        currency: 'UZS',
        status: PurchaseDocStatus.POSTED,
        totalAmount: 15000000,
        paidAmount: 0,
      });

      await service.createExpense('tenant-1', {
        accountId: 'acc-bank',
        amount: 15000000,
        currency: 'UZS',
        counterpartyId: 'supp-1',
        sourceDocType: 'PurchaseReceipt',
        sourceDocId: 'rcp-1',
      });

      expect(prisma.cashAccount.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'acc-bank' },
        data: { balance: { decrement: 15000000 } },
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          counterpartyId: 'supp-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: -15000000,
        }),
      );
      expect(allocationService.recordAllocation).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          targetType: SettlementAllocationTarget.PURCHASE_RECEIPT,
          targetId: 'rcp-1',
          financeTransactionId: 'tx-exp-1',
          amount: 15000000,
        }),
      );

      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'rcp-1' },
        data: {
          paidAmount: 15000000,
          paymentStatus: PurchasePaymentStatus.PAID,
        },
      });
    });

    it('should reject expense if cash account has insufficient funds', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-cash',
        accountType: 'UZS_CASH',
        balance: 100000,
        currency: 'UZS',
      });

      await expect(
        service.createExpense('tenant-1', {
          accountId: 'acc-cash',
          amount: 500000,
          currency: 'UZS',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Cash account transfers', () => {
    it('rejects a transfer when an account type is denominated in the wrong currency', async () => {
      prisma.cashAccount.findFirst
        .mockResolvedValueOnce({
          id: 'from-usd',
          accountType: 'USD_CASH',
          currency: 'UZS',
          balance: 1000,
          isActive: true,
        })
        .mockResolvedValueOnce({
          id: 'to-bank',
          accountType: 'BANK',
          currency: 'UZS',
          balance: 0,
          isActive: true,
        });

      await expect(
        service.createTransfer('tenant-1', {
          fromAccountId: 'from-usd',
          toAccountId: 'to-bank',
          amount: 100,
          currency: 'UZS',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
    });

    it('debits and credits same-currency accounts by the same native amount', async () => {
      prisma.cashAccount.findFirst
        .mockResolvedValueOnce({
          id: 'from-uzs-cash',
          accountType: 'UZS_CASH',
          currency: 'UZS',
          balance: 1000,
          isActive: true,
        })
        .mockResolvedValueOnce({
          id: 'to-uzs-bank',
          accountType: 'BANK',
          currency: 'UZS',
          balance: 0,
          isActive: true,
        });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'transfer-1' });

      await service.createTransfer('tenant-1', {
        fromAccountId: 'from-uzs-cash',
        toAccountId: 'to-uzs-bank',
        amount: 100,
        currency: 'UZS',
      });

      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(1, {
        where: {
          tenantId: 'tenant-1',
          id: 'from-uzs-cash',
        },
        data: { balance: { decrement: 100 } },
      });
      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(2, {
        where: { tenantId: 'tenant-1', id: 'to-uzs-bank' },
        data: { balance: { increment: 100 } },
      });
    });

    it('records UZS-to-USD conversions in each account’s own currency', async () => {
      prisma.cashAccount.findFirst
        .mockResolvedValueOnce({
          id: 'from-uzs-cash',
          accountType: 'UZS_CASH',
          currency: 'UZS',
          balance: 128000,
          isActive: true,
        })
        .mockResolvedValueOnce({
          id: 'to-usd-cash',
          accountType: 'USD_CASH',
          currency: 'USD',
          balance: 0,
          isActive: true,
        });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'exchange-1' });

      await service.createTransfer('tenant-1', {
        fromAccountId: 'from-uzs-cash',
        toAccountId: 'to-usd-cash',
        amount: 128000,
        currency: 'UZS',
        exchangeRate: 12800,
        targetAmount: 10,
      });

      expect(prisma.financeTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: 128000,
            currency: 'UZS',
            transferToAmount: 10,
            transferExchangeRate: 12800,
            exchangeRate: 1,
          }),
        }),
      );
      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(1, {
        where: {
          tenantId: 'tenant-1',
          id: 'from-uzs-cash',
        },
        data: { balance: { decrement: 128000 } },
      });
      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(2, {
        where: { tenantId: 'tenant-1', id: 'to-usd-cash' },
        data: { balance: { increment: 10 } },
      });
    });
  });

  describe('FIFO Auto-Allocation across open Purchase Receipts', () => {
    it('should allocate supplier payment across open purchase receipts via FIFO', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-bank',
        accountType: 'BANK',
        balance: 10000000,
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-exp-fifo',
        amount: 6000000,
      });

      prisma.purchaseReceipt.findMany.mockResolvedValue([
        {
          id: 'rcp-1',
          docDate: new Date('2026-01-01'),
          totalAmount: 4000000,
          paidAmount: 0,
        },
        {
          id: 'rcp-2',
          docDate: new Date('2026-01-05'),
          totalAmount: 5000000,
          paidAmount: 0,
        },
      ]);
      prisma.purchaseReceipt.findFirst.mockImplementation(({ where }) => ({
        id: where.id,
        totalAmount: where.id === 'rcp-1' ? 4000000 : 5000000,
        paidAmount: 0,
      }));

      await service.createExpense('tenant-1', {
        accountId: 'acc-bank',
        amount: 6000000,
        currency: 'UZS',
        counterpartyId: 'supp-1',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
      });

      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'rcp-1' },
        data: {
          paidAmount: 4000000,
          paymentStatus: PurchasePaymentStatus.PAID,
        },
      });

      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'rcp-2' },
        data: {
          paidAmount: 2000000,
          paymentStatus: PurchasePaymentStatus.PARTIALLY_PAID,
        },
      });
    });

    it('allocates only the unpaid rest of a partially paid additional expense', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-bank',
        accountType: 'BANK',
        balance: 10000000,
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-exp-ae',
        amount: 500,
      });
      prisma.additionalExpense.findMany.mockResolvedValue([
        {
          id: 'ae-1',
          docDate: new Date('2026-01-01'),
          amount: 1000,
          vatAmount: 0,
        },
      ]);
      prisma.additionalExpense.findFirst.mockResolvedValue({
        id: 'ae-1',
        amount: 1000,
        vatAmount: 0,
      });
      // 700 already paid earlier (900 allocated, 200 of it reversed).
      prisma.settlementAllocation.findMany.mockResolvedValueOnce([
        { targetId: 'ae-1', amount: 900 },
        { targetId: 'ae-1', amount: -200 },
      ]);

      await service.createExpense('tenant-1', {
        accountId: 'acc-bank',
        amount: 500,
        currency: 'UZS',
        counterpartyId: 'supp-1',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
      });

      expect(allocationService.recordAllocation).toHaveBeenCalledTimes(1);
      expect(allocationService.recordAllocation).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ targetId: 'ae-1', amount: 300 }),
      );
    });

    it('rolls back an expense when a concurrent withdrawal leaves the locked balance negative', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-bank',
        accountType: 'BANK',
        balance: 1000, // stale pre-check value
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'tx-race' });
      prisma.cashAccount.update.mockResolvedValue({ balance: -400 });

      await expect(
        service.createExpense('tenant-1', {
          accountId: 'acc-bank',
          amount: 1000,
          currency: 'UZS',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Reversal side effects', () => {
    it('re-closes the sales order payment gate when its prepayment is cancelled', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-order',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 1000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
        sourceDocType: 'SalesOrder',
        sourceDocId: 'so-1',
      });
      prisma.settlementAllocation.findMany.mockResolvedValue([
        {
          id: 'alloc-1',
          amount: 1000,
          targetType: 'SALES_ORDER',
          targetId: 'so-1',
          reversesAllocationId: null,
        },
      ]);
      prisma.salesOrder.findFirst.mockResolvedValue({
        id: 'so-1',
        paidAmount: 1000,
        totalAmount: 1000,
        status: 'PAYMENT_CONFIRMED',
        paymentCondition: 'PREPAID_100',
        requiredPaymentPercent: null,
      });

      await service.cancelTransaction('tenant-1', 'tx-order');

      expect(prisma.salesOrder.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'so-1' },
        data: { paidAmount: 0, status: 'AWAITING_PAYMENT' },
      });
    });

    it('removes the Payment journal entry when a customer payment is cancelled', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-pay',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 1000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
        sourceDocType: 'PAYMENT',
        sourceDocId: 'pay-1',
      });
      prisma.payment = {
        findFirst: jest
          .fn()
          .mockResolvedValue({ invoiceId: null, orderId: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      };

      await service.cancelTransaction('tenant-1', 'tx-pay');

      expect(journalService.reverseEntriesForSource).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'Payment',
        'pay-1',
        'cancel',
      );
      // The Payment itself is marked cancelled so it stops counting as active.
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'pay-1', tenantId: 'tenant-1', cancelledAt: null },
        data: { cancelledAt: expect.any(Date) },
      });
    });

    it('removes only its own entry when a legacy purchase payment is cancelled', async () => {
      const paidOn = new Date('2026-10-05');
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-legacy',
        tenantId: 'tenant-1',
        direction: TransactionDirection.EXPENSE,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 300,
        currency: 'USD',
        counterpartyId: 'supp-1',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
        sourceDocType: 'PurchaseReceipt',
        sourceDocId: 'rcp-1',
        docNumber: 'FT-0007',
        transactionDate: paidOn,
      });
      prisma.journalEntry = {
        // Two payments of the same receipt share the legacy key.
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'je-other',
            lines: [
              {
                description:
                  'Yetkazib beruvchi qarzi kamaymasi / Kassadan chiqim (200 USD)',
              },
            ],
          },
          {
            id: 'je-mine',
            lines: [
              {
                description:
                  'Yetkazib beruvchi qarzi kamaymasi / Kassadan chiqim (300 USD)',
              },
            ],
          },
        ]),
      };
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rcp-1',
        totalAmount: 500,
        paidAmount: 500,
      });
      journalService.reverseEntry = jest.fn().mockResolvedValue(undefined);

      await service.cancelTransaction('tenant-1', 'tx-legacy');

      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: 'tenant-1',
            sourceDocType: 'PurchasePayment',
            sourceDocId: 'rcp-1',
            entryDate: paidOn,
            status: 'POSTED',
            reversedOfId: null,
          },
        }),
      );
      expect(journalService.reverseEntry).toHaveBeenCalledTimes(1);
      expect(journalService.reverseEntry).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'je-mine',
        'cancel',
      );
    });
  });

  describe('Journal postings (ADR 0006)', () => {
    const journalLines = () =>
      journalService.createJournalEntry.mock.calls[0][1].lines.map(
        (line: PostedLine) => [
          line.debitAccountId,
          line.creditAccountId,
          line.amount,
        ],
      );

    it('posts a counterparty-less income against other operating income (9390)', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        currency: 'UZS',
        balance: 0,
      });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'tx-other' });

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 250000,
        currency: 'UZS',
      });

      expect(journalService.createJournalEntry).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          sourceDocType: 'FinanceTransaction',
          sourceDocId: 'tx-other',
        }),
        prisma,
      );
      expect(journalLines()).toEqual([['acct-5010', 'acct-9390', 250000]]);
    });

    it('posts a supplier expense against payables (6010)', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-bank',
        accountType: 'BANK',
        currency: 'UZS',
        balance: 1000000,
      });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'tx-sup' });

      await service.createExpense('tenant-1', {
        accountId: 'acc-bank',
        amount: 400000,
        currency: 'UZS',
        counterpartyId: 'supp-1',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
      });

      expect(journalLines()).toEqual([['acct-6010', 'acct-5110', 400000]]);
    });

    it('books the exchange gain when a USD invoice is paid at a higher rate', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-usd',
        accountType: 'USD_CASH',
        currency: 'USD',
        balance: 0,
      });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'tx-usd' });
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-usd',
        counterpartyId: 'cust-1',
        currency: 'USD',
        exchangeRate: 12000,
        status: SalesDocStatus.POSTED,
        totalAmount: 100,
        paidAmount: 0,
      });

      await service.createIncome('tenant-1', {
        accountId: 'acc-usd',
        amount: 100,
        currency: 'USD',
        exchangeRate: 12500,
        counterpartyId: 'cust-1',
        sourceDocType: 'SalesInvoice',
        sourceDocId: 'inv-usd',
      });

      // Cash at 12,500 = 1,250,000; receivable cleared at 12,000 = 1,200,000.
      expect(journalLines()).toEqual([
        ['acct-5020', 'acct-4010', 1200000],
        ['acct-5020', 'acct-9540', 50000],
      ]);
    });

    it('posts a UZS-to-USD conversion at its UZS value', async () => {
      prisma.cashAccount.findFirst
        .mockResolvedValueOnce({
          id: 'acc-uzs',
          accountType: 'UZS_CASH',
          currency: 'UZS',
          balance: 5000000,
          isActive: true,
        })
        .mockResolvedValueOnce({
          id: 'acc-usd',
          accountType: 'USD_CASH',
          currency: 'USD',
          balance: 0,
          isActive: true,
        });
      prisma.financeTransaction.create.mockResolvedValue({ id: 'tx-fx' });

      await service.createTransfer('tenant-1', {
        fromAccountId: 'acc-uzs',
        toAccountId: 'acc-usd',
        amount: 1250000,
        currency: 'UZS',
        exchangeRate: 12500,
      });

      expect(journalLines()).toEqual([['acct-5020', 'acct-5010', 1250000]]);
    });

    it('removes its own journal entry when the transaction is cancelled', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-plain',
        tenantId: 'tenant-1',
        direction: TransactionDirection.EXPENSE,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 100,
        currency: 'UZS',
      });

      await service.cancelTransaction('tenant-1', 'tx-plain');

      expect(journalService.reverseEntriesForSource).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'FinanceTransaction',
        'tx-plain',
        'cancel',
      );
    });

    it('refuses to reverse an additional expense paid at posting from Finance', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-ae',
        tenantId: 'tenant-1',
        direction: TransactionDirection.EXPENSE,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 100,
        currency: 'UZS',
        counterpartyId: 'carrier-1',
        settlementSide: null,
        sourceDocType: 'AdditionalExpense',
        sourceDocId: 'ae-1',
      });

      await expect(
        service.cancelTransaction('tenant-1', 'tx-ae'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
    });
  });

  describe('Journal backfill', () => {
    const uzsCash = {
      id: 'acc-1',
      accountType: 'UZS_CASH',
      currency: 'UZS',
    };
    const row = (overrides: Record<string, unknown>) => ({
      tenantId: 'tenant-1',
      status: TransactionStatus.POSTED,
      isDeleted: false,
      direction: TransactionDirection.INCOME,
      amount: 1000,
      currency: 'UZS',
      exchangeRate: 1,
      transactionDate: new Date('2026-10-01'),
      account: uzsCash,
      transferToAccount: null,
      settlementSide: null,
      sourceDocType: null,
      docNumber: null,
      ...overrides,
    });

    beforeEach(() => {
      prisma.journalEntry = {
        findMany: jest.fn().mockResolvedValue([{ sourceDocId: 'tx-done' }]),
      };
      prisma.financeTransaction.findMany.mockResolvedValue([
        row({ id: 'tx-manual' }),
        row({ id: 'tx-done' }),
        row({ id: 'tx-payment', sourceDocType: 'PAYMENT' }),
        row({ id: 'tx-ob', sourceDocType: 'OpeningBalanceDocument' }),
        row({ id: 'tx-ae', sourceDocType: 'AdditionalExpense' }),
        row({
          id: 'tx-purchase',
          direction: TransactionDirection.EXPENSE,
          sourceDocType: 'PurchaseReceipt',
          docNumber: 'FT-1',
          settlementSide: CounterpartySettlementSide.SUPPLIER,
        }),
      ]);
    });

    it('posts only the transactions no module has journaled', async () => {
      const report = await service.backfillJournalEntries('tenant-1', {
        apply: true,
      });

      expect(report.posted).toBe(1);
      expect(report.failures).toEqual([]);
      expect(Object.values(report.skipped).reduce((a, b) => a + b, 0)).toBe(5);
      expect(journalService.createJournalEntry).toHaveBeenCalledTimes(1);
      expect(journalService.createJournalEntry).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          sourceDocType: 'FinanceTransaction',
          sourceDocId: 'tx-manual',
          entryDate: new Date('2026-10-01'),
        }),
        prisma,
      );
    });

    it('rolls every posting back on a dry run and reports failures', async () => {
      journalService.createJournalEntry.mockRejectedValueOnce(
        new BadRequestException('Period 2026-10 is closed'),
      );
      const failing = await service.backfillJournalEntries('tenant-1', {
        apply: false,
      });
      expect(failing.posted).toBe(0);
      expect(failing.failures).toEqual([
        {
          id: 'tx-manual',
          date: '2026-10-01',
          error: 'Period 2026-10 is closed',
        },
      ]);

      const ok = await service.backfillJournalEntries('tenant-1', {
        apply: false,
      });
      expect(ok.posted).toBe(1);
      expect(ok.failures).toEqual([]);
    });
  });

  describe('Cancel Transaction (Storno) Invariants', () => {
    it('should safely cancel income, restore customer debt and invoice paidAmount', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-inc',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 2000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
        sourceDocType: 'SalesInvoice',
        sourceDocId: 'inv-1',
      });
      prisma.cashAccount.findUnique.mockResolvedValue({
        id: 'acc-1',
        balance: 3000000, // plenty of funds to reverse 2M
      });
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        totalAmount: 5000000,
        paidAmount: 2000000,
      });

      const res = await service.cancelTransaction('tenant-1', 'tx-inc', {
        reason: 'Client cancelled transaction',
      });

      expect(res.status).toBe(TransactionStatus.CANCELLED);

      expect(prisma.cashAccount.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'acc-1' },
        data: { balance: { decrement: 2000000 } },
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.CUSTOMER,
          amount: 2000000,
          entryType: 'FINANCE_TRANSACTION_CANCELLED',
          sourceDocId: 'tx-inc',
          reversesEntryId: 'ledger-entry-1',
        }),
      );

      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-1' },
        data: {
          paidAmount: 0,
          paymentStatus: SalesPaymentStatus.UNPAID,
        },
      });
      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-inc',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          status: TransactionStatus.CANCELLED,
        }),
      });
      expect(
        prisma.financeTransaction.updateMany.mock.calls[0][0].data,
      ).not.toHaveProperty('isDeleted');
    });

    it('should block income cancellation if cash balance would go negative', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-inc-block',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 2000000,
      });
      // Only 500k left: the locked decrement of 2M comes back negative.
      prisma.cashAccount.update.mockResolvedValue({
        id: 'acc-1',
        balance: -1500000,
      });

      await expect(
        service.cancelTransaction('tenant-1', 'tx-inc-block'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects when the POSTED compare-and-set no longer matches', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-stale-cancel',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 100,
      });
      prisma.cashAccount.findUnique.mockResolvedValue({
        id: 'acc-1',
        balance: 500,
      });
      prisma.financeTransaction.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.cancelTransaction('tenant-1', 'tx-stale-cancel'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-stale-cancel',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          status: TransactionStatus.CANCELLED,
          cancelledById: null,
          cancellationReason: null,
        }),
      });
      expect(
        prisma.financeTransaction.updateMany.mock.calls[0][0].data,
      ).not.toHaveProperty('isDeleted');
    });
  });

  describe('Deleted Finance Transactions', () => {
    it('reverses posted income and marks it deleted atomically', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-delete',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 2000000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        settlementSide: CounterpartySettlementSide.CUSTOMER,
        sourceDocType: 'SalesInvoice',
        sourceDocId: 'inv-1',
      });
      prisma.cashAccount.findUnique.mockResolvedValue({
        id: 'acc-1',
        balance: 3000000,
      });
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        totalAmount: 5000000,
        paidAmount: 2000000,
      });

      const result = await service.deleteTransaction(
        'tenant-1',
        'tx-delete',
        'user-1',
      );

      expect(result).toEqual({
        success: true,
        id: 'tx-delete',
        status: TransactionStatus.CANCELLED,
        isDeleted: true,
      });
      expect(prisma.cashAccount.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'acc-1' },
        data: { balance: { decrement: 2000000 } },
      });
      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-delete',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          status: TransactionStatus.CANCELLED,
          cancelledById: 'user-1',
          isDeleted: true,
        }),
      });
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.CUSTOMER,
          amount: 2000000,
          entryType: 'FINANCE_TRANSACTION_DELETED',
          sourceDocId: 'tx-delete',
          reversesEntryId: 'ledger-entry-1',
        }),
      );
      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-1' },
        data: { paidAmount: 0, paymentStatus: SalesPaymentStatus.UNPAID },
      });
    });

    it('restores expense cash, supplier debt, and receipt balance before soft deletion', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-expense',
        tenantId: 'tenant-1',
        direction: TransactionDirection.EXPENSE,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 2000000,
        currency: 'UZS',
        counterpartyId: 'supplier-1',
        settlementSide: CounterpartySettlementSide.SUPPLIER,
        sourceDocType: 'PurchaseReceipt',
        sourceDocId: 'receipt-1',
      });
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'receipt-1',
        totalAmount: 5000000,
        paidAmount: 2000000,
      });

      await service.deleteTransaction('tenant-1', 'tx-expense', 'user-1');

      expect(prisma.cashAccount.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'acc-1' },
        data: { balance: { increment: 2000000 } },
      });
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          counterpartyId: 'supplier-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: 2000000,
          entryType: 'FINANCE_TRANSACTION_DELETED',
          sourceDocId: 'tx-expense',
          reversesEntryId: 'ledger-entry-1',
        }),
      );
      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'receipt-1' },
        data: { paidAmount: 0, paymentStatus: PurchasePaymentStatus.UNPAID },
      });
      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-expense',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          isDeleted: true,
          status: TransactionStatus.CANCELLED,
        }),
      });
    });

    it('reverses both cash-account movements before soft deleting a transfer', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-transfer',
        tenantId: 'tenant-1',
        direction: TransactionDirection.TRANSFER,
        status: TransactionStatus.POSTED,
        accountId: 'acc-source',
        transferToId: 'acc-destination',
        amount: 100,
        transferToAmount: 120,
        currency: 'USD',
      });
      prisma.cashAccount.findUnique.mockResolvedValue({
        id: 'acc-destination',
        balance: 200,
      });

      await service.deleteTransaction('tenant-1', 'tx-transfer', 'user-1');

      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(1, {
        where: {
          tenantId: 'tenant-1',
          id: 'acc-destination',
        },
        data: { balance: { decrement: 120 } },
      });
      expect(prisma.cashAccount.update).toHaveBeenNthCalledWith(2, {
        where: { tenantId: 'tenant-1', id: 'acc-source' },
        data: { balance: { increment: 100 } },
      });
      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-transfer',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          isDeleted: true,
          status: TransactionStatus.CANCELLED,
        }),
      });
    });

    it('rejects a delete when the POSTED compare-and-set affects no row', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-stale-delete',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 100,
      });
      prisma.cashAccount.findUnique.mockResolvedValue({
        id: 'acc-1',
        balance: 500,
      });
      prisma.financeTransaction.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.deleteTransaction('tenant-1', 'tx-stale-delete', 'user-1'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.financeTransaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'tx-stale-delete',
          tenantId: 'tenant-1',
          isDeleted: false,
          status: TransactionStatus.POSTED,
        },
        data: expect.objectContaining({
          status: TransactionStatus.CANCELLED,
          cancelledById: 'user-1',
          isDeleted: true,
        }),
      });
    });

    it('discards transaction-local cash reversal when the settlement ledger write fails', async () => {
      const failure = new Error('settlement ledger write failed');
      settlementService.recordMovement.mockRejectedValueOnce(failure);
      const initialPersistedState = {
        cashBalance: 500,
        counterparty: { customerDebt: 250, debtBalance: 400 },
        counterpartyBalance: { customerDebt: 75 },
        transaction: {
          status: TransactionStatus.POSTED,
          isDeleted: false,
        },
      };
      let persistedState = {
        cashBalance: initialPersistedState.cashBalance,
        counterparty: { ...initialPersistedState.counterparty },
        counterpartyBalance: { ...initialPersistedState.counterpartyBalance },
        transaction: { ...initialPersistedState.transaction },
      };
      let transactionState: typeof persistedState | undefined;
      const transactionClient = {
        financeTransaction: {
          findFirst: jest.fn().mockImplementation(async () => ({
            id: 'tx-failed-reversal',
            tenantId: 'tenant-1',
            direction: TransactionDirection.INCOME,
            status: transactionState?.transaction.status,
            isDeleted: transactionState?.transaction.isDeleted,
            accountId: 'acc-1',
            amount: 100,
            currency: 'UZS',
            counterpartyId: 'cust-1',
            settlementSide: CounterpartySettlementSide.CUSTOMER,
          })),
          updateMany: jest.fn().mockImplementation(async ({ where, data }) => {
            if (
              where.id !== 'tx-failed-reversal' ||
              where.tenantId !== 'tenant-1' ||
              where.isDeleted !== transactionState?.transaction.isDeleted ||
              where.status !== transactionState?.transaction.status ||
              transactionState?.transaction.status !==
                TransactionStatus.POSTED ||
              transactionState?.transaction.isDeleted !== false
            ) {
              return { count: 0 };
            }

            transactionState.transaction.status = data.status;
            if (data.isDeleted !== undefined) {
              transactionState.transaction.isDeleted = data.isDeleted;
            }
            return { count: 1 };
          }),
        },
        cashAccount: {
          findUnique: jest.fn().mockImplementation(async () => ({
            id: 'acc-1',
            balance: transactionState?.cashBalance,
          })),
          update: jest.fn().mockImplementation(async ({ data }) => {
            const balanceChange = data.balance;
            if (balanceChange.decrement !== undefined) {
              transactionState!.cashBalance -= balanceChange.decrement;
            }
            if (balanceChange.increment !== undefined) {
              transactionState!.cashBalance += balanceChange.increment;
            }
            return { id: 'acc-1', balance: transactionState!.cashBalance };
          }),
        },
        counterpartySettlementEntry: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ledger-entry-1' }),
        },
        counterparty: {
          update: jest.fn().mockImplementation(async ({ data }) => {
            for (const field of ['customerDebt', 'debtBalance'] as const) {
              if (data[field].increment !== undefined) {
                transactionState!.counterparty[field] += data[field].increment;
              }
              if (data[field].decrement !== undefined) {
                transactionState!.counterparty[field] -= data[field].decrement;
              }
            }
          }),
        },
        counterpartyBalance: { upsert: jest.fn().mockRejectedValue(failure) },
      };
      prisma.$transaction.mockImplementation(
        async (callback: (tx: unknown) => unknown) => {
          const workingState = {
            cashBalance: persistedState.cashBalance,
            counterparty: { ...persistedState.counterparty },
            counterpartyBalance: { ...persistedState.counterpartyBalance },
            transaction: { ...persistedState.transaction },
          };
          transactionState = workingState;

          const result = await callback(transactionClient);
          persistedState = workingState;
          return result;
        },
      );

      await expect(
        service.deleteTransaction('tenant-1', 'tx-failed-reversal', 'user-1'),
      ).rejects.toThrow('settlement ledger write failed');

      expect(transactionState).toEqual({
        cashBalance: 400,
        counterparty: { customerDebt: 250, debtBalance: 400 },
        counterpartyBalance: { customerDebt: 75 },
        transaction: {
          status: TransactionStatus.POSTED,
          isDeleted: false,
        },
      });
      expect(persistedState).toEqual(initialPersistedState);
      expect(transactionClient.cashAccount.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'acc-1' },
        data: { balance: { decrement: 100 } },
      });
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        transactionClient,
        expect.objectContaining({
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.CUSTOMER,
          amount: 100,
          reversesEntryId: 'ledger-entry-1',
        }),
      );
      expect(
        transactionClient.financeTransaction.updateMany,
      ).not.toHaveBeenCalled();
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
      expect(prisma.counterparty.update).not.toHaveBeenCalled();
      expect(prisma.counterpartyBalance.upsert).not.toHaveBeenCalled();
      expect(prisma.financeTransaction.update).not.toHaveBeenCalled();
      expect(prisma.financeTransaction.updateMany).not.toHaveBeenCalled();
    });

    it('does not mark income deleted when reversal would make cash negative', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-insufficient',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.POSTED,
        accountId: 'acc-1',
        amount: 2000000,
      });
      prisma.cashAccount.update.mockResolvedValue({
        id: 'acc-1',
        balance: -1500000,
      });

      await expect(
        service.deleteTransaction('tenant-1', 'tx-insufficient', 'user-1'),
      ).rejects.toThrow(BadRequestException);
      // The throw rolls back the decrement; the row is never marked deleted.
      expect(prisma.financeTransaction.update).not.toHaveBeenCalled();
      expect(prisma.financeTransaction.updateMany).not.toHaveBeenCalled();
    });

    it('moves an already-cancelled transaction to trash without repeating the reversal', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-cancelled',
        tenantId: 'tenant-1',
        direction: TransactionDirection.INCOME,
        status: TransactionStatus.CANCELLED,
        accountId: 'acc-1',
        amount: 2000000,
      });

      await service.deleteTransaction('tenant-1', 'tx-cancelled', 'user-1');

      expect(prisma.financeTransaction.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          id: 'tx-cancelled',
        },
        data: { isDeleted: true },
      });
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
      expect(prisma.salesInvoice.update).not.toHaveBeenCalled();
    });

    it('restores a deleted transaction to the journal without reapplying its financial effect', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue({
        id: 'tx-restore',
        tenantId: 'tenant-1',
        status: TransactionStatus.CANCELLED,
        isDeleted: true,
      });
      prisma.financeTransaction.update.mockResolvedValue({
        id: 'tx-restore',
        status: TransactionStatus.CANCELLED,
        isDeleted: false,
      });

      const result = await service.restoreTransaction('tenant-1', 'tx-restore');

      expect(result).toEqual({
        id: 'tx-restore',
        status: TransactionStatus.CANCELLED,
        isDeleted: false,
      });
      expect(prisma.financeTransaction.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'tx-restore' },
        data: { isDeleted: false },
      });
      expect(prisma.cashAccount.update).not.toHaveBeenCalled();
    });

    it('lists journal and deleted transactions with opposite soft-delete filters', async () => {
      prisma.financeTransaction.count.mockResolvedValue(0);
      prisma.financeTransaction.findMany.mockResolvedValue([]);

      await service.getTransactions('tenant-1', { page: 1, limit: 25 });
      await service.getDeletedTransactions('tenant-1', { page: 1, limit: 25 });

      expect(prisma.financeTransaction.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-1',
            isDeleted: false,
          }),
        }),
      );
      expect(prisma.financeTransaction.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-1',
            isDeleted: true,
          }),
        }),
      );
    });

    it('includes incoming transfers when filtering the journal by destination account', async () => {
      prisma.financeTransaction.count.mockResolvedValue(1);
      prisma.financeTransaction.findMany.mockResolvedValue([]);

      await service.getTransactions('tenant-1', {
        page: 1,
        limit: 25,
        accountId: 'destination-account',
      });

      expect(prisma.financeTransaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [
              {
                OR: [
                  { accountId: 'destination-account' },
                  { transferToId: 'destination-account' },
                ],
              },
            ],
          }),
        }),
      );
    });
  });

  describe('ServiceAct Settlement in Finance', () => {
    it('should reconcile income payment to ServiceAct, updating paidAmount and paymentStatus to PAID', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        accountType: 'UZS_CASH',
        balance: 500000,
        currency: 'UZS',
      });
      prisma.financeTransaction.create.mockResolvedValue({
        id: 'tx-srv-1',
        amount: 1200000,
      });
      prisma.serviceAct.findFirst.mockResolvedValue({
        id: 'act-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        currency: 'UZS',
        status: 'POSTED',
        type: 'PROVIDED',
        totalAmount: 1200000,
        paidAmount: 0,
      });

      await service.createIncome('tenant-1', {
        accountId: 'acc-1',
        amount: 1200000,
        currency: 'UZS',
        counterpartyId: 'cust-1',
        sourceDocType: 'ServiceAct',
        sourceDocId: 'act-1',
      });

      expect(prisma.serviceAct.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'act-1' },
        data: {
          paidAmount: 1200000,
          paymentStatus: ServicePaymentStatus.PAID,
        },
      });
    });
  });
  describe('insufficient-funds message (D8 money format)', () => {
    it('shows the balance and the request in the shared money format', async () => {
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        tenantId: 'tenant-1',
        accountType: 'UZS_CASH',
        currency: 'UZS',
        balance: 8000,
        isActive: true,
      });
      const nb = String.fromCharCode(0xa0);

      const error = await service
        .createExpense('tenant-1', {
          accountId: 'acc-1',
          amount: 12000.5,
          currency: 'UZS',
          transactionTypeId: 'tt-1',
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const message = (error as BadRequestException).message;
      expect(message).toContain(`Mavjud: 8${nb}000${nb}UZS`);
      expect(message).toContain(`12${nb}000,50${nb}UZS`);
    });
  });
});
