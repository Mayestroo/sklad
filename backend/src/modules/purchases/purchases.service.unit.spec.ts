import { Test, TestingModule } from '@nestjs/testing';
import { PurchasesService } from './purchases.service';
import { PrismaService } from '../../common/prisma';
import { BadRequestException } from '@nestjs/common';
import {
  PurchaseDocStatus,
  PurchasePaymentStatus,
  PurchaseReturnStatus,
  ReturnDocStatus,
  CounterpartySettlementSide,
} from '@prisma/client';
import { CounterpartySettlementService } from '../settlements/counterparty-settlement.service';
import { SettlementAllocationService } from '../settlements/settlement-allocation.service';
import { AccountsService } from '../accounting/accounts/accounts.service';
import {
  ExpenseTypeDto,
  ExpenseAllocationMethodDto,
} from './dto/create-purchase-expense.dto';
import { JournalService } from '../accounting/journal/journal.service';

jest.mock('../../common/sequences/document-sequence');
jest.mock('../../common/prisma/assert-tenant-owned');
jest.mock('../../common/accounting-period/period-lock');

/** A journal line as the service hands it to the journal (amounts in the ledger currency). */
type PostedLine = {
  debitAccountId?: string | null;
  creditAccountId?: string | null;
  amount: number;
  description?: string;
};

describe('PurchasesService Full Unit & Invariant Test Suite', () => {
  let service: PurchasesService;
  function buildPrisma() {
    return {
      purchaseReceipt: {
        count: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      purchaseReceiptItem: {
        deleteMany: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
      },
      purchaseExpense: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      additionalExpense: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      purchaseReturn: {
        count: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      batchConsumption: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
      productBatch: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      stockLevel: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      counterparty: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      counterpartyBalance: { findMany: jest.fn() },
      cashAccount: {
        findFirst: jest.fn(),
        // Payments re-check the post-decrement balance they get back.
        update: jest.fn().mockResolvedValue({ balance: 0 }),
      },
      account: {
        findFirst: jest.fn(),
      },
      journalEntry: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      product: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
      financeTransaction: {
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: 'finance-1' }),
      },
      settlementAllocation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      counterpartySettlementEntry: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      auditLog: {
        create: jest.fn(),
      },
      // lockDocumentStatus (SELECT ... FOR UPDATE) reads the row status.
      $queryRaw: jest.fn().mockResolvedValue([{ status: 'DRAFT' }]),
      $transaction: jest.fn((cb: (tx: unknown) => unknown): unknown =>
        cb(prisma),
      ),
    };
  }
  let prisma: ReturnType<typeof buildPrisma>;
  let settlementService: { recordMovement: jest.Mock };
  let settlementAllocationService: { recordAllocation: jest.Mock };

  beforeEach(async () => {
    settlementService = {
      recordMovement: jest.fn().mockResolvedValue({ created: true }),
    };
    settlementAllocationService = {
      recordAllocation: jest.fn().mockResolvedValue({ created: true }),
    };
    prisma = buildPrisma();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JournalService,
        PurchasesService,
        { provide: PrismaService, useValue: prisma },
        { provide: CounterpartySettlementService, useValue: settlementService },
        {
          provide: SettlementAllocationService,
          useValue: settlementAllocationService,
        },
        {
          provide: AccountsService,
          useValue: { ensureDefaultAccounts: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<PurchasesService>(PurchasesService);
  });

  // ─── TICKET #13: DRAFT MANAGEMENT & CALCULATIONS ───────────────────

  describe('Ticket #13: Core Draft Management', () => {
    it('should create a purchase receipt draft with correct line totals and auto-generated PUR-YYYY-XXXX number', async () => {
      const tenantId = 'tenant-123';
      const userId = 'user-456';
      const year = new Date().getFullYear();

      prisma.purchaseReceipt.count.mockResolvedValue(0);

      const dto = {
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        exchangeRate: 1,
        docDate: '2026-08-14',
        items: [
          {
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 100000,
            discount: 50000,
            vatRate: 12,
          },
          {
            productId: 'prod-2',
            quantity: 5,
            unitPrice: 200000,
            discount: 0,
            vatRate: 0,
          },
        ],
      };

      prisma.purchaseReceipt.create.mockImplementation(({ data }) => ({
        id: 'receipt-1',
        ...data,
        status: PurchaseDocStatus.DRAFT,
        paymentStatus: PurchasePaymentStatus.UNPAID,
      }));

      await service.createReceipt(tenantId, userId, dto);

      expect(prisma.purchaseReceipt.create).toHaveBeenCalled();
      const createCall = prisma.purchaseReceipt.create.mock.calls[0][0];

      expect(createCall.data.docNumber).toBe(`PUR-${year}-0001`);
      expect(createCall.data.subtotalAmount).toBe(2000000);
      expect(createCall.data.discountAmount).toBe(50000);
      expect(createCall.data.vatAmount).toBe(114000);
      expect(createCall.data.totalAmount).toBe(2064000);
      expect(createCall.data.status).toBe(PurchaseDocStatus.DRAFT);
    });

    it('should throw BadRequestException if currency is missing or unsupported in purchase receipt', async () => {
      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: '',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'JPY',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if purchase receipt currency is USD and exchangeRate is missing, 0, or negative', async () => {
      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'USD',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'USD',
          exchangeRate: 0,
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if purchase receipt item quantity is <= 0 or unitPrice < 0', async () => {
      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'p1', quantity: 0, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createReceipt('tenant-123', 'user-456', {
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'p1', quantity: 1, unitPrice: -50 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should disallow deleting a POSTED receipt', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-1',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
      });

      await expect(
        service.deleteReceipt('tenant-123', 'rec-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should delete a DRAFT receipt cleanly', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-1',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.DRAFT,
      });
      prisma.purchaseReceipt.delete.mockResolvedValue({ id: 'rec-1' });

      const result = await service.deleteReceipt('tenant-123', 'rec-1');
      expect(result).toEqual({
        success: true,
        message: "Xarid hujjati muvaffaqiyatli o'chirildi",
      });
    });
  });

  // ─── TICKET #14: LANDED COST ENGINE & EXPENSE ALLOCATION ───────────

  describe('Ticket #14: Landed Cost Engine & Allocation Methods', () => {
    it('should allocate expenses proportionally BY_AMOUNT and recalculate unit landed costs', async () => {
      const receipt = {
        id: 'rec-1',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.DRAFT,
        currency: 'UZS',
        subtotalAmount: 1000000,
        discountAmount: 0,
        vatAmount: 0,
        additionalExpensesTotal: 0,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 6,
            unitPrice: 100000,
            totalPrice: 600000,
            weight: 1,
          },
          {
            id: 'item-2',
            productId: 'prod-2',
            quantity: 4,
            unitPrice: 100000,
            totalPrice: 400000,
            weight: 1,
          },
        ],
      };

      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.purchaseExpense.create.mockResolvedValue({
        id: 'exp-1',
        amount: 100000,
        currency: 'UZS',
      });
      prisma.purchaseExpense.findMany.mockResolvedValue([
        {
          id: 'exp-1',
          amount: 100000,
          currency: 'UZS',
          allocationMethod: 'BY_AMOUNT',
        },
      ]);
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.addExpense('tenant-123', {
        receiptId: 'rec-1',
        expenseType: ExpenseTypeDto.TRANSPORT,
        amount: 100000,
        currency: 'UZS',
        allocationMethod: ExpenseAllocationMethodDto.BY_AMOUNT,
      });

      // Item 1 gets 60% = 60,000; Landed cost = (600,000 + 60,000) / 6 = 110,000
      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
        where: {
          receipt: { tenantId: 'tenant-123' },
          id: 'item-1',
        },
        data: {
          allocatedExpenses: 60000,
          landedCost: 110000,
        },
      });

      // Item 2 gets 40% = 40,000; Landed cost = (400,000 + 40,000) / 4 = 110,000
      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
        where: { receipt: { tenantId: 'tenant-123' }, id: 'item-2' },
        data: {
          allocatedExpenses: 40000,
          landedCost: 110000,
        },
      });
    });

    it('should allocate expenses proportionally BY_QUANTITY', async () => {
      const receipt = {
        id: 'rec-2',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.DRAFT,
        currency: 'UZS',
        subtotalAmount: 500000,
        discountAmount: 0,
        vatAmount: 0,
        additionalExpensesTotal: 0,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 8,
            unitPrice: 50000,
            totalPrice: 400000,
            weight: 1,
          },
          {
            id: 'item-2',
            productId: 'prod-2',
            quantity: 2,
            unitPrice: 50000,
            totalPrice: 100000,
            weight: 1,
          },
        ],
      };

      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.purchaseExpense.create.mockResolvedValue({
        id: 'exp-2',
        amount: 50000,
        currency: 'UZS',
      });
      prisma.purchaseExpense.findMany.mockResolvedValue([
        {
          id: 'exp-2',
          amount: 50000,
          currency: 'UZS',
          allocationMethod: 'BY_QUANTITY',
        },
      ]);
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.addExpense('tenant-123', {
        receiptId: 'rec-2',
        expenseType: ExpenseTypeDto.CUSTOMS,
        amount: 50000,
        currency: 'UZS',
        allocationMethod: ExpenseAllocationMethodDto.BY_QUANTITY,
      });

      // Item 1 gets 8/10 * 50k = 40,000
      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
        where: {
          receipt: { tenantId: 'tenant-123' },
          id: 'item-1',
        },
        data: {
          allocatedExpenses: 40000,
          landedCost: (400000 + 40000) / 8, // 55,000
        },
      });

      // Item 2 gets 2/10 * 50k = 10,000
      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
        where: { receipt: { tenantId: 'tenant-123' }, id: 'item-2' },
        data: {
          allocatedExpenses: 10000,
          landedCost: (100000 + 10000) / 2, // 55,000
        },
      });
    });

    // ADR 0002 / 0008 / 0023: a receipt expense is in the receipt currency and
    // allocated before posting; anything else goes through an Additional
    // Expense document, which carries its own rate.
    describe('currency and status guards', () => {
      const usdDraft = () => ({
        id: 'rec-usd',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.DRAFT,
        currency: 'USD',
        exchangeRate: 12500,
        subtotalAmount: 1000,
        discountAmount: 0,
        vatAmount: 0,
        additionalExpensesTotal: 0,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 100,
            totalPrice: 1000,
          },
        ],
      });

      it('refuses an expense in a currency other than the receipt currency', async () => {
        prisma.purchaseReceipt.findFirst.mockResolvedValue(usdDraft());

        await expect(
          service.addExpense('tenant-123', {
            receiptId: 'rec-usd',
            expenseType: ExpenseTypeDto.TRANSPORT,
            amount: 500000,
            currency: 'UZS',
          }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.purchaseExpense.create).not.toHaveBeenCalled();
        expect(prisma.purchaseReceiptItem.update).not.toHaveBeenCalled();
      });

      it('refuses an expense on a posted receipt and never touches its batches', async () => {
        prisma.purchaseReceipt.findFirst.mockResolvedValue({
          ...usdDraft(),
          status: PurchaseDocStatus.POSTED,
        });

        await expect(
          service.addExpense('tenant-123', {
            receiptId: 'rec-usd',
            expenseType: ExpenseTypeDto.TRANSPORT,
            amount: 40,
            currency: 'USD',
          }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.purchaseExpense.create).not.toHaveBeenCalled();
        expect(prisma.productBatch.updateMany).not.toHaveBeenCalled();
      });

      it('refuses when the receipt was posted after the first read', async () => {
        prisma.purchaseReceipt.findFirst.mockResolvedValue(usdDraft());
        prisma.$queryRaw.mockResolvedValue([{ status: 'POSTED' }]);

        await expect(
          service.addExpense('tenant-123', {
            receiptId: 'rec-usd',
            expenseType: ExpenseTypeDto.TRANSPORT,
            amount: 40,
            currency: 'USD',
          }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.purchaseExpense.create).not.toHaveBeenCalled();
      });

      it('refuses to sum with an older expense saved in another currency', async () => {
        prisma.purchaseReceipt.findFirst.mockResolvedValue(usdDraft());
        prisma.purchaseExpense.create.mockResolvedValue({ id: 'exp-new' });
        prisma.purchaseExpense.findMany.mockResolvedValue([
          { amount: 500000, currency: 'UZS', allocationMethod: 'BY_AMOUNT' },
          { amount: 40, currency: 'USD', allocationMethod: 'BY_AMOUNT' },
        ]);

        await expect(
          service.addExpense('tenant-123', {
            receiptId: 'rec-usd',
            expenseType: ExpenseTypeDto.TRANSPORT,
            amount: 40,
            currency: 'USD',
          }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.purchaseReceiptItem.update).not.toHaveBeenCalled();
      });

      it('keeps a same-currency allocation in the receipt currency for posting to convert', async () => {
        const receipt = usdDraft();
        prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
        prisma.purchaseExpense.create.mockResolvedValue({ id: 'exp-new' });
        prisma.purchaseExpense.findMany.mockResolvedValue([
          { amount: 40, currency: 'USD', allocationMethod: 'BY_AMOUNT' },
        ]);
        prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
          ...receipt,
          ...data,
        }));

        await service.addExpense('tenant-123', {
          receiptId: 'rec-usd',
          expenseType: ExpenseTypeDto.TRANSPORT,
          amount: 40,
          currency: 'USD',
        });

        // 1000 USD + 40 USD over 10 units = 104 USD; posting converts at 12,500.
        expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
          where: { receipt: { tenantId: 'tenant-123' }, id: 'item-1' },
          data: { allocatedExpenses: 40, landedCost: 104 },
        });
        expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith(
          expect.objectContaining({
            data: { additionalExpensesTotal: 40, totalAmount: 1040 },
          }),
        );
        expect(prisma.productBatch.updateMany).not.toHaveBeenCalled();
      });

      it('spreads each expense by its own method, not the latest one', async () => {
        const receipt = {
          ...usdDraft(),
          currency: 'UZS',
          exchangeRate: 1,
          subtotalAmount: 1000000,
          items: [
            {
              id: 'a',
              productId: 'p1',
              quantity: 8,
              unitPrice: 25000,
              totalPrice: 200000,
            },
            {
              id: 'b',
              productId: 'p2',
              quantity: 2,
              unitPrice: 400000,
              totalPrice: 800000,
            },
          ],
        };
        prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
        prisma.purchaseExpense.create.mockResolvedValue({ id: 'exp-2' });
        prisma.purchaseExpense.findMany.mockResolvedValue([
          { amount: 100000, currency: 'UZS', allocationMethod: 'BY_AMOUNT' },
          { amount: 100000, currency: 'UZS', allocationMethod: 'BY_QUANTITY' },
        ]);
        prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
          ...receipt,
          ...data,
        }));

        await service.addExpense('tenant-123', {
          receiptId: 'rec-usd',
          expenseType: ExpenseTypeDto.CUSTOMS,
          amount: 100000,
          currency: 'UZS',
          allocationMethod: ExpenseAllocationMethodDto.BY_QUANTITY,
        });

        // a: 20% of the first (20,000) + 80% of the second (80,000) = 100,000
        expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
          where: { receipt: { tenantId: 'tenant-123' }, id: 'a' },
          data: { allocatedExpenses: 100000, landedCost: 300000 / 8 },
        });
        // b: 80% of the first (80,000) + 20% of the second (20,000) = 100,000
        expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith({
          where: { receipt: { tenantId: 'tenant-123' }, id: 'b' },
          data: { allocatedExpenses: 100000, landedCost: 900000 / 2 },
        });
      });
    });
  });

  // ─── TICKET #15: POSTING, BATCHES & BHMS JOURNAL ───────────────────

  describe('Ticket #15: Posting Invariants & Rollback Guardrails', () => {
    it('should post receipt: increase stock, create ProductBatch, increase supplier debt, create BHMS journal entries', async () => {
      const receipt = {
        id: 'rec-post',
        tenantId: 'tenant-123',
        docNumber: 'PUR-2026-0005',
        docDate: new Date(),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        warehouseId: 'wh-1',
        counterpartyId: 'supp-1',
        currency: 'UZS',
        status: PurchaseDocStatus.DRAFT,
        subtotalAmount: 1000000,
        discountAmount: 0,
        vatAmount: 120000,
        additionalExpensesTotal: 50000,
        totalAmount: 1170000,
        counterparty: { id: 'supp-1', name: 'Global Tech' },
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 100000,
            totalPrice: 1000000,
            allocatedExpenses: 50000,
            landedCost: 105000,
          },
        ],
        expenses: [
          { id: 'exp-1', supplierId: null, amount: 50000, currency: 'UZS' },
        ],
      };

      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 5,
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.productBatch.create.mockResolvedValue({});
      prisma.counterparty.update.mockResolvedValue({});
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.create.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.postReceipt('tenant-123', 'user-1', 'rec-post');

      // 1. Stock increased by 10
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'stock-1',
        },
        data: { quantity: { increment: 10 } },
      });

      // 2. ProductBatch created with landedCost
      expect(prisma.productBatch.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: 'tenant-123',
          productId: 'prod-1',
          warehouseId: 'wh-1',
          receiptId: 'rec-post',
          initialQty: 10,
          remainingQty: 10,
          purchasePrice: 100000,
          landedCost: 105000,
        }),
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-123',
          counterpartyId: 'supp-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: 1170000,
          sourceDocType: 'PurchaseReceipt',
          sourceDocId: 'rec-post',
        }),
      );

      // 4. Double-entry BHMS journal entry created
      expect(prisma.journalEntry.create).toHaveBeenCalled();
      const jeCall = prisma.journalEntry.create.mock.calls[0][0];
      expect(jeCall.data.lines.create).toHaveLength(2); // Inventory net + VAT line
    });

    it('should correctly handle mixed PRODUCT, RAW_MATERIAL, and SERVICE in postReceipt', async () => {
      const receipt = {
        id: 'rec-mixed',
        tenantId: 'tenant-123',
        docNumber: 'PUR-2026-0008',
        docDate: new Date(),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        warehouseId: 'wh-1',
        counterpartyId: 'supp-1',
        currency: 'UZS',
        status: PurchaseDocStatus.DRAFT,
        subtotalAmount: 350000,
        discountAmount: 0,
        vatAmount: 42000,
        additionalExpensesTotal: 0,
        totalAmount: 392000,
        counterparty: { id: 'supp-1', name: 'Mixed Supplier' },
        items: [
          {
            id: 'item-prod',
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 100000,
            totalPrice: 200000,
            allocatedExpenses: 0,
            product: { id: 'prod-1', type: 'PRODUCT' },
          },
          {
            id: 'item-raw',
            productId: 'raw-1',
            quantity: 5,
            unitPrice: 20000,
            totalPrice: 100000,
            allocatedExpenses: 0,
            product: { id: 'raw-1', type: 'RAW_MATERIAL' },
          },
          {
            id: 'item-srv',
            productId: 'srv-1',
            quantity: 1,
            unitPrice: 50000,
            totalPrice: 50000,
            allocatedExpenses: 0,
            product: { id: 'srv-1', type: 'SERVICE' },
          },
        ],
        expenses: [],
      };

      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 10,
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.productBatch.create.mockResolvedValue({});
      prisma.counterparty.update.mockResolvedValue({});
      prisma.journalEntry.count.mockResolvedValue(1);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.create.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.postReceipt('tenant-123', 'user-1', 'rec-mixed');

      // Stock updated for prod-1 and raw-1, NOT for srv-1
      expect(prisma.stockLevel.update).toHaveBeenCalledTimes(2);
      expect(prisma.productBatch.create).toHaveBeenCalledTimes(2);

      // Journal entry lines: PRODUCT (2910), RAW_MATERIAL (1010), SERVICE (9420), VAT (4410)
      const jeCalls = prisma.journalEntry.create.mock.calls;
      const lastJeCall = jeCalls[jeCalls.length - 1][0];
      const lines = lastJeCall.data.lines.create;
      expect(lines).toHaveLength(4);
      expect(
        lines.find((l: PostedLine) => l.debitAccountId === 'acc-2910')?.amount,
      ).toBe(200000);
      expect(
        lines.find((l: PostedLine) => l.debitAccountId === 'acc-1010')?.amount,
      ).toBe(100000);
      expect(
        lines.find((l: PostedLine) => l.debitAccountId === 'acc-9420')?.amount,
      ).toBe(50000);
      expect(
        lines.find((l: PostedLine) => l.debitAccountId === 'acc-4410')?.amount,
      ).toBe(42000);
    });

    it('should block unposting if payments are already linked to the receipt', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-paid',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
        paidAmount: 500000,
        paymentStatus: PurchasePaymentStatus.PARTIALLY_PAID,
        returnStatus: PurchaseReturnStatus.NONE,
      });

      await expect(
        service.unpostReceipt('tenant-123', 'user-1', 'rec-paid'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should unpost receipt with mixed PRODUCT, RAW_MATERIAL, and SERVICE: decrement stock only for physical items and skip SERVICE', async () => {
      const receipt = {
        id: 'rec-unpost-mixed',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
        docDate: new Date('2026-09-14'),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        currency: 'UZS',
        paidAmount: 0,
        paymentStatus: PurchasePaymentStatus.UNPAID,
        returnStatus: PurchaseReturnStatus.NONE,
        warehouseId: 'wh-1',
        counterpartyId: 'supp-1',
        totalAmount: 392000,
        items: [
          {
            id: 'item-prod',
            productId: 'prod-1',
            quantity: 2,
            product: { id: 'prod-1', type: 'PRODUCT' },
          },
          {
            id: 'item-raw',
            productId: 'raw-1',
            quantity: 5,
            product: { id: 'raw-1', type: 'RAW_MATERIAL' },
          },
          {
            id: 'item-srv',
            productId: 'srv-1',
            quantity: 1,
            product: { id: 'srv-1', type: 'SERVICE' },
          },
        ],
        counterparty: { id: 'supp-1' },
      };

      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockImplementation(({ where }) => {
        if (where.tenantId_warehouseId_productId.productId === 'prod-1') {
          return Promise.resolve({ id: 'stock-prod', quantity: 10 });
        }
        if (where.tenantId_warehouseId_productId.productId === 'raw-1') {
          return Promise.resolve({ id: 'stock-raw', quantity: 20 });
        }
        return Promise.resolve(null);
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.productBatch.deleteMany.mockResolvedValue({});
      prisma.counterparty.update.mockResolvedValue({});
      prisma.journalEntry.deleteMany.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      const res = await service.unpostReceipt(
        'tenant-123',
        'user-1',
        'rec-unpost-mixed',
      );

      expect(res.status).toBe(PurchaseDocStatus.DRAFT);
      // Stock updated for prod-1 (10 -> 8) and raw-1 (20 -> 15), NOT for srv-1
      expect(prisma.stockLevel.update).toHaveBeenCalledTimes(2);
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'stock-prod',
        },
        data: { quantity: 8 },
      });
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-123', id: 'stock-raw' },
        data: { quantity: 15 },
      });

      // Product batches deleted for receipt
      expect(prisma.productBatch.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-123', receiptId: 'rec-unpost-mixed' },
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-123',
          counterpartyId: 'supp-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: -392000,
          entryType: 'PURCHASE_RECEIPT_UNPOSTED',
          sourceDocType: 'PurchaseReceipt',
          sourceDocId: 'rec-unpost-mixed',
        }),
      );

      // Journal entries removed
      // Storno (TZ 10.2): the active entries of the document are looked up and
      // reversed, never deleted.
      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-123',
            sourceDocType: 'PurchaseReceipt',
            sourceDocId: 'rec-unpost-mixed',
          }),
        }),
      );
      expect(prisma.journalEntry.deleteMany).not.toHaveBeenCalled();
    });
  });

  // ─── TICKET #17: PURCHASE RETURNS ──────────────────────────────────

  describe('Ticket #17: Purchase Returns & Inventory Reversal', () => {
    it('should create purchase return, decrement stock, reduce supplier debt, and update returnStatus', async () => {
      prisma.purchaseReturn.count.mockResolvedValue(0);
      prisma.purchaseReturn.create.mockImplementation(({ data }) => ({
        id: 'ret-1',
        ...data,
      }));
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 10,
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.counterparty.update.mockResolvedValue({});
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-1',
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        status: PurchaseDocStatus.POSTED,
        currency: 'UZS',
        exchangeRate: 1,
        totalAmount: 1000000,
        returns: [],
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            returnedQuantity: 0,
            unitPrice: 100000,
            landedCost: 100000,
          },
        ],
        batches: [
          {
            id: 'batch-1',
            productId: 'prod-1',
            remainingQty: 10,
            landedCost: 100000,
            purchasePrice: 100000,
            createdAt: new Date('2026-01-01T00:00:00Z'),
          },
        ],
      });
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-1',
          productId: 'prod-1',
          remainingQty: 10,
          landedCost: 100000,
          purchasePrice: 100000,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]);
      prisma.product.findFirst.mockResolvedValue({
        id: 'prod-1',
        type: 'PRODUCT',
        name: 'Test Product',
      });
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.purchaseReceiptItem.findMany.mockResolvedValue([
        { id: 'item-1', quantity: 10, returnedQuantity: 2 },
      ]);
      prisma.productBatch.update.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});

      await service.createReturn('tenant-123', 'user-1', {
        receiptId: 'rec-1',
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [{ productId: 'prod-1', quantity: 2, unitPrice: 100000 }],
      });

      // Decremented stock by 2 (10 -> 8)
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'stock-1',
        },
        data: { quantity: { decrement: 2 } },
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-123',
          counterpartyId: 'supp-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: -200000,
          entryType: 'PURCHASE_RETURN_POSTED',
          sourceDocType: 'PurchaseReturn',
          sourceDocId: 'ret-1',
        }),
      );

      // Updated return status on receipt to PARTIALLY_RETURNED
      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-123', id: 'rec-1' },
        data: { returnStatus: PurchaseReturnStatus.PARTIALLY_RETURNED },
      });
    });

    it('should disallow returning more than remaining batch quantity', async () => {
      prisma.product.findFirst.mockResolvedValue({
        id: 'prod-1',
        type: 'PRODUCT',
        name: 'Test Product',
      });
      prisma.stockLevel.findUnique.mockResolvedValue({ quantity: 10 });
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-1',
        status: PurchaseDocStatus.POSTED,
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        // Nothing returned yet, so only the batch remainder (2 of 10, the rest was sold) limits the return.
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            returnedQuantity: 0,
          },
        ],
        batches: [
          {
            id: 'batch-1',
            productId: 'prod-1',
            remainingQty: 2,
            landedCost: 100000,
            purchasePrice: 100000,
            createdAt: new Date('2026-01-01T00:00:00Z'),
          },
        ],
      });
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-1',
          productId: 'prod-1',
          remainingQty: 2,
          landedCost: 100000,
          purchasePrice: 100000,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]);

      const attempt = service.createReturn('tenant-123', 'user-1', {
        receiptId: 'rec-1',
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [{ productId: 'prod-1', quantity: 5, unitPrice: 100000 }],
      });
      await expect(attempt).rejects.toThrow(BadRequestException);
      await expect(attempt).rejects.toThrow('partiyada qolgan miqdordan (2)');
    });

    it('should disallow returning SERVICE items in purchase return', async () => {
      prisma.purchaseReturn.count.mockResolvedValue(0);
      prisma.product.findFirst.mockResolvedValue({
        id: 'srv-1',
        type: 'SERVICE',
        name: 'Test Service',
      });
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-srv',
        status: PurchaseDocStatus.POSTED,
        totalAmount: 50000,
        returns: [],
        items: [
          {
            id: 'item-srv',
            productId: 'srv-1',
            quantity: 1,
            returnedQuantity: 0,
            unitPrice: 50000,
            product: { id: 'srv-1', type: 'SERVICE' },
          },
        ],
        batches: [],
      });

      await expect(
        service.createReturn('tenant-123', 'user-1', {
          receiptId: 'rec-srv',
          counterpartyId: 'supp-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'srv-1', quantity: 1, unitPrice: 50000 }],
        }),
      ).rejects.toThrow('Xizmat (SERVICE)');
    });

    it('should cancel posted return: restore stock, product batch remainingQty, and supplier debt', async () => {
      prisma.financeTransaction.findFirst.mockResolvedValue(null);
      prisma.purchaseReturn.findFirst.mockResolvedValue({
        id: 'ret-1',
        exchangeRate: 1,
        returnDate: new Date('2026-09-14'),
        status: ReturnDocStatus.POSTED,
        counterpartyId: 'supp-1',
        currency: 'UZS',
        warehouseId: 'wh-1',
        receiptId: 'rec-1',
        totalAmount: 200000,
        items: [{ productId: 'prod-1', quantity: 2, totalPrice: 200000 }],
        receipt: {
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              quantity: 10,
              returnedQuantity: 2,
            },
          ],
          batches: [
            {
              id: 'batch-1',
              productId: 'prod-1',
              remainingQty: 8,
              landedCost: 100000,
              purchasePrice: 100000,
              createdAt: new Date('2026-01-01T00:00:00Z'),
            },
          ],
        },
      });
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 8,
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.productBatch.update.mockResolvedValue({});
      prisma.counterparty.update.mockResolvedValue({});
      prisma.purchaseReceiptItem.findMany.mockResolvedValue([
        { id: 'item-1', quantity: 10, returnedQuantity: 0 },
      ]);
      prisma.purchaseReceipt.update.mockResolvedValue({});
      prisma.purchaseReturn.update.mockResolvedValue({
        id: 'ret-1',
        status: ReturnDocStatus.CANCELLED,
      });
      prisma.auditLog.create.mockResolvedValue({});

      const result = await service.cancelReturn(
        'tenant-123',
        'user-1',
        'ret-1',
      );
      expect(result.status).toBe(ReturnDocStatus.CANCELLED);
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-123',
          counterpartyId: 'supp-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: 200000,
          entryType: 'PURCHASE_RETURN_CANCELLED',
          sourceDocType: 'PurchaseReturn',
          sourceDocId: 'ret-1',
        }),
      );
    });

    it('should create standalone return and consume FIFO batches', async () => {
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 15,
      });
      prisma.product.findFirst.mockResolvedValue({
        id: 'prod-raw',
        type: 'RAW_MATERIAL',
        name: 'Iron Sheet',
      });
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-1',
          createdAt: new Date('2026-01-01T00:00:01Z'),
          initialQty: 10,
          remainingQty: 5,
          purchasePrice: 50000,
          landedCost: 55000,
        },
      ]);
      prisma.purchaseReturn.create.mockResolvedValue({
        id: 'ret-standalone',
        currency: 'UZS',
        exchangeRate: 1,
        returnNumber: 'RET-2026-0002',
        returnDate: new Date('2026-02-01T00:00:00.000Z'),
        status: ReturnDocStatus.POSTED,
        totalAmount: 150000,
        items: [
          {
            productId: 'prod-raw',
            quantity: 3,
            unitPrice: 50000,
            totalPrice: 150000,
          },
        ],
      });
      prisma.account.findFirst.mockResolvedValue({ id: 'acc-1' });
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.journalEntry.create.mockResolvedValue({});

      const res = await service.createReturn('tenant-123', 'user-1', {
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: ReturnDocStatus.POSTED,
        items: [{ productId: 'prod-raw', quantity: 3, unitPrice: 50000 }],
      });

      expect(res.status).toBe(ReturnDocStatus.POSTED);
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'stock-1',
        },
        data: { quantity: { decrement: 3 } },
      });
      expect(prisma.productBatch.updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'batch-1',
          remainingQty: { gte: 3 },
        },
        data: { remainingQty: { decrement: 3 } },
      });
      expect(prisma.journalEntry.create).toHaveBeenCalled();
    });

    it('should create a DRAFT return and approve it later', async () => {
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 10,
      });
      prisma.product.findFirst.mockResolvedValue({
        id: 'prod-1',
        type: 'PRODUCT',
        name: 'Item 1',
      });
      prisma.purchaseReturn.create.mockResolvedValue({
        id: 'ret-draft',
        currency: 'UZS',
        exchangeRate: 1,
        status: ReturnDocStatus.DRAFT,
        totalAmount: 100000,
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 100000 }],
      });

      // 1. Create Draft
      const draft = await service.createReturn('tenant-123', 'user-1', {
        counterpartyId: 'supp-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: ReturnDocStatus.DRAFT,
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 100000 }],
      });
      expect(draft.status).toBe(ReturnDocStatus.DRAFT);

      // Stock should NOT be decremented yet during draft creation
      expect(prisma.stockLevel.update).not.toHaveBeenCalled();

      // 2. Approve Draft
      prisma.purchaseReturn.findFirst.mockResolvedValue({
        id: 'ret-draft',
        currency: 'UZS',
        exchangeRate: 1,
        status: ReturnDocStatus.DRAFT,
        warehouseId: 'wh-1',
        counterpartyId: 'supp-1',
        totalAmount: 100000,
        items: [
          {
            id: 'ret-item-draft',
            productId: 'prod-1',
            quantity: 1,
            unitPrice: 100000,
            totalPrice: 100000,
          },
        ],
      });
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-draft',
          remainingQty: 5,
          landedCost: 100000,
          purchasePrice: 100000,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]);
      prisma.purchaseReturn.update.mockResolvedValue({
        id: 'ret-draft',
        status: ReturnDocStatus.POSTED,
      });

      const approved = await service.approveReturn(
        'tenant-123',
        'user-1',
        'ret-draft',
      );
      expect(approved.status).toBe(ReturnDocStatus.POSTED);
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-123',
          id: 'stock-1',
        },
        data: { quantity: { decrement: 1 } },
      });
    });
  });

  describe('Purchase payment exchange-rate accounting', () => {
    it('records settlement-rate loss separately from the receipt-rate payable reduction', async () => {
      const receipt = {
        id: 'receipt-usd',
        tenantId: 'tenant-123',
        docNumber: 'PUR-USD-0001',
        status: PurchaseDocStatus.POSTED,
        currency: 'USD',
        exchangeRate: 12000,
        totalAmount: 100,
        paidAmount: 0,
        paymentStatus: PurchasePaymentStatus.UNPAID,
        counterpartyId: 'supplier-1',
        counterparty: { name: 'Supplier' },
      };
      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'usd-bank',
        tenantId: 'tenant-123',
        accountType: 'BANK',
        currency: 'USD',
        balance: 200,
        isActive: true,
      });
      prisma.account.findFirst.mockImplementation(
        ({ where }: { where: { code: string } }) =>
          Promise.resolve({ id: `account-${where.code}`, code: where.code }),
      );
      prisma.purchaseReceipt.update.mockResolvedValue(receipt);

      await service.payPurchaseReceipt('tenant-123', 'user-1', receipt.id, {
        amount: 100,
        cashAccountId: 'usd-bank',
        exchangeRate: 13000,
      });

      expect(prisma.financeTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'USD',
            exchangeRate: 13000,
            amount: 100,
          }),
        }),
      );
      const journalArgs = prisma.journalEntry.create.mock.calls[0][0];
      expect(journalArgs.data.lines.create).toEqual([
        expect.objectContaining({
          debitAccountId: 'account-6010',
          creditAccountId: 'account-5210',
          amount: 1200000,
        }),
        expect.objectContaining({
          debitAccountId: 'account-9620',
          creditAccountId: 'account-5210',
          amount: 100000,
        }),
      ]);
    });

    it('requires a payment exchange rate when settling a USD purchase receipt', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'receipt-usd',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
        currency: 'USD',
        exchangeRate: 12000,
        totalAmount: 100,
        paidAmount: 0,
        paymentStatus: PurchasePaymentStatus.UNPAID,
        counterpartyId: 'supplier-1',
        counterparty: { name: 'Supplier' },
      });
      prisma.cashAccount.findFirst.mockResolvedValue({
        id: 'usd-bank',
        tenantId: 'tenant-123',
        accountType: 'BANK',
        currency: 'USD',
        balance: 200,
        isActive: true,
      });

      await expect(
        service.payPurchaseReceipt('tenant-123', 'user-1', 'receipt-usd', {
          amount: 100,
          cashAccountId: 'usd-bank',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  // ─── TICKET #18: MULTI-CURRENCY PURCHASES SUMMARY & KPI SEPARATION ─────

  describe('Multi-Currency Purchases Summary (ADR 0023)', () => {
    it('should return segregated currency totals for purchases, debts, and returns without flattening to UZS', async () => {
      // Mock receipts: 1 in UZS (12,000,000 UZS), 1 in USD ($1,500)
      prisma.purchaseReceipt.findMany.mockImplementation(({ where }) => {
        if (where?.paymentStatus) {
          // Unpaid receipts for debt by currency
          return Promise.resolve([
            { totalAmount: 2000000, paidAmount: 0, currency: 'UZS' },
            { totalAmount: 500, paidAmount: 0, currency: 'USD' },
          ]);
        }
        // Monthly posted receipts
        return Promise.resolve([
          { totalAmount: 12000000, currency: 'UZS', exchangeRate: 1 },
          { totalAmount: 1500, currency: 'USD', exchangeRate: 12800 },
        ]);
      });

      // Mock returns: 1 in USD ($200)
      prisma.purchaseReturn.findMany.mockResolvedValue([
        { totalAmount: 200, currency: 'USD' },
      ]);

      // Debt totals are based on the currency-specific settlement projection.
      prisma.counterpartyBalance.findMany.mockResolvedValue([
        { counterpartyId: 'supp-1', currency: 'UZS', supplierDebt: 2000000 },
        { counterpartyId: 'supp-2', currency: 'USD', supplierDebt: 500 },
      ]);
      prisma.counterparty.count.mockResolvedValue(2);

      const stats = await service.getSummaryStats('tenant-123');

      // Assert segregated currency lists exist and accurately reflect native amounts
      expect(stats.monthlyPurchasesByCurrency).toEqual([
        { currency: 'UZS', amount: 12000000 },
        { currency: 'USD', amount: 1500 },
      ]);
      expect(stats.totalSupplierDebtByCurrency).toEqual([
        { currency: 'UZS', amount: 2000000 },
        { currency: 'USD', amount: 500 },
      ]);
      expect(stats.monthlyReturnsByCurrency).toEqual([
        { currency: 'USD', amount: 200 },
      ]);
      expect(stats.monthlyPurchasesCount).toBe(2);
      expect(stats.suppliersWithDebtCount).toBe(2);
    });
  });
  /** A receipt expense row as the receipt query returns it. */
  type ReceiptExpense = Record<string, unknown> & { amount: number };

  describe('Receipt expenses are owed to their own supplier', () => {
    const draftWithExpenses = (
      expenses: Record<string, unknown>[],
      totalAmount: number,
    ) => ({
      id: 'rec-split',
      tenantId: 'tenant-123',
      docNumber: 'PUR-2026-0042',
      docDate: new Date('2026-11-20T00:00:00.000Z'),
      updatedAt: new Date('2026-11-20T08:00:00.000Z'),
      warehouseId: 'wh-1',
      counterpartyId: 'supp-1',
      currency: 'UZS',
      exchangeRate: 1,
      status: PurchaseDocStatus.DRAFT,
      subtotalAmount: 1000000,
      discountAmount: 0,
      vatAmount: 0,
      additionalExpensesTotal: expenses.reduce(
        (s, e) => s + Number(e.amount),
        0,
      ),
      totalAmount,
      counterparty: { id: 'supp-1', name: 'Global Tech' },
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          quantity: 10,
          unitPrice: 100000,
          totalPrice: 1000000,
          allocatedExpenses: 80000,
          landedCost: 108000,
          product: { id: 'prod-1', type: 'PRODUCT' },
        },
      ],
      expenses,
    });

    const preparePosting = (receipt: object) => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockResolvedValue(null);
      prisma.stockLevel.create.mockResolvedValue({});
      prisma.productBatch.create.mockResolvedValue({});
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.create.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));
    };

    it('posting books a carrier expense to the carrier, not to the receipt supplier', async () => {
      // Saved before the split: the stored total still holds the carrier's 30,000.
      const receipt = draftWithExpenses(
        [
          { id: 'exp-own', supplierId: null, amount: 50000, currency: 'UZS' },
          {
            id: 'exp-carrier',
            supplierId: 'carrier-1',
            amount: 30000,
            currency: 'UZS',
          },
        ],
        1080000,
      );
      preparePosting(receipt);

      await service.postReceipt('tenant-123', 'user-1', 'rec-split');

      const movements = settlementService.recordMovement.mock.calls.map(
        (c) => c[1],
      );
      expect(movements).toEqual([
        expect.objectContaining({
          counterpartyId: 'supp-1',
          amount: 1050000,
          sourceDocType: 'PurchaseReceipt',
          entryType: 'PURCHASE_RECEIPT_POSTED',
        }),
        expect.objectContaining({
          counterpartyId: 'carrier-1',
          currency: 'UZS',
          side: CounterpartySettlementSide.SUPPLIER,
          amount: 30000,
          sourceDocType: 'PurchaseExpense',
          sourceDocId: 'exp-carrier',
          entryType: 'PURCHASE_EXPENSE_POSTED',
        }),
      ]);

      // The receipt total becomes the receipt supplier's payable.
      const statusUpdate = prisma.purchaseReceipt.update.mock.calls.at(-1)[0];
      expect(statusUpdate.data.totalAmount).toBe(1050000);

      // Inventory still carries every expense, and 6010 is credited in full.
      const lines = prisma.journalEntry.create.mock.calls[0][0].data.lines
        .create as { amount: unknown }[];
      const credited = lines.reduce((s, l) => s + Number(l.amount), 0);
      expect(credited).toBe(1080000);
    });

    it('an expense whose supplier is the receipt supplier stays on its payable', async () => {
      const receipt = draftWithExpenses(
        [{ id: 'exp-1', supplierId: 'supp-1', amount: 80000, currency: 'UZS' }],
        1080000,
      );
      preparePosting(receipt);

      await service.postReceipt('tenant-123', 'user-1', 'rec-split');

      expect(settlementService.recordMovement).toHaveBeenCalledTimes(1);
      expect(settlementService.recordMovement.mock.calls[0][1]).toEqual(
        expect.objectContaining({ counterpartyId: 'supp-1', amount: 1080000 }),
      );
    });

    it('unposting reverses what the ledger holds for each expense supplier', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        ...draftWithExpenses(
          [{ id: 'exp-carrier' }, { id: 'exp-own' }],
          1050000,
        ),
        status: PurchaseDocStatus.POSTED,
        paymentStatus: 'UNPAID',
        returnStatus: 'NONE',
        paidAmount: 0,
      });
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 10,
      });
      prisma.stockLevel.update.mockResolvedValue({});
      prisma.counterpartySettlementEntry.findMany.mockResolvedValue([
        {
          sourceDocId: 'exp-carrier',
          counterpartyId: 'carrier-1',
          currency: 'UZS',
          amount: 30000,
        },
      ]);
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockResolvedValue({});

      await service.unpostReceipt('tenant-123', 'user-1', 'rec-split');

      expect(prisma.counterpartySettlementEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-123',
            sourceDocType: 'PurchaseExpense',
            sourceDocId: { in: ['exp-carrier', 'exp-own'] },
          }),
        }),
      );
      const movements = settlementService.recordMovement.mock.calls.map(
        (c) => c[1],
      );
      expect(movements).toEqual([
        expect.objectContaining({ counterpartyId: 'supp-1', amount: -1050000 }),
        expect.objectContaining({
          counterpartyId: 'carrier-1',
          amount: -30000,
          entryType: 'PURCHASE_EXPENSE_UNPOSTED',
          sourceDocId: 'exp-carrier',
        }),
      ]);
    });

    it('a draft expense from another supplier goes into landed cost but not the receipt total', async () => {
      const receipt = draftWithExpenses([], 1000000);
      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.counterparty.count.mockResolvedValue(1);
      prisma.counterparty.findMany.mockResolvedValue([{ id: 'carrier-1' }]);
      prisma.purchaseExpense.create.mockResolvedValue({ id: 'exp-carrier' });
      prisma.purchaseExpense.findMany.mockResolvedValue([
        {
          id: 'exp-carrier',
          supplierId: 'carrier-1',
          amount: 30000,
          currency: 'UZS',
          allocationMethod: 'BY_AMOUNT',
        },
      ]);
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.addExpense('tenant-123', {
        receiptId: 'rec-split',
        expenseType: ExpenseTypeDto.TRANSPORT,
        supplierId: 'carrier-1',
        amount: 30000,
        currency: 'UZS',
        allocationMethod: ExpenseAllocationMethodDto.BY_AMOUNT,
      });

      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { allocatedExpenses: 30000, landedCost: 103000 },
        }),
      );
      expect(prisma.purchaseReceipt.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { additionalExpensesTotal: 30000, totalAmount: 1000000 },
        }),
      );
    });
  });

  describe('Editing a draft keeps its receipt expenses on the lines', () => {
    const existingDraft = (expenses: ReceiptExpense[]) => ({
      id: 'rec-edit',
      tenantId: 'tenant-123',
      docNumber: 'PUR-2026-0050',
      docDate: new Date('2026-11-20T00:00:00.000Z'),
      updatedAt: new Date('2026-11-20T08:00:00.000Z'),
      warehouseId: 'wh-1',
      counterpartyId: 'supp-1',
      currency: 'UZS',
      exchangeRate: 1,
      status: PurchaseDocStatus.DRAFT,
      additionalExpensesTotal: expenses.reduce((s, e) => s + e.amount, 0),
      expenses,
    });
    const editDto = (overrides: Record<string, unknown> = {}) => ({
      counterpartyId: 'supp-1',
      warehouseId: 'wh-1',
      currency: 'UZS',
      items: [
        { productId: 'prod-1', quantity: 10, unitPrice: 30000, weight: 1 },
        { productId: 'prod-2', quantity: 5, unitPrice: 140000, weight: 4 },
      ],
      ...overrides,
    });

    beforeEach(() => {
      prisma.product.findMany = jest.fn().mockResolvedValue([
        { id: 'prod-1', sku: 'P1', weight: null },
        { id: 'prod-2', sku: 'P2', weight: null },
      ]);
      prisma.purchaseReceiptItem.deleteMany.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => data);
    });

    it('spreads the expenses again over the new lines, by each expense method', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue(
        existingDraft([
          {
            id: 'exp-amount',
            supplierId: null,
            amount: 100000,
            currency: 'UZS',
            allocationMethod: 'BY_AMOUNT',
          },
          {
            id: 'exp-weight',
            supplierId: 'carrier-1',
            amount: 30000,
            currency: 'UZS',
            allocationMethod: 'BY_WEIGHT',
          },
        ]),
      );

      await service.updateReceipt('tenant-123', 'rec-edit', editDto());

      const data = prisma.purchaseReceipt.update.mock.calls[0][0].data;
      const [line1, line2] = data.items.create;
      // BY_AMOUNT: 300,000 / 700,000 → 30,000 / 70,000.
      // BY_WEIGHT: 10 kg / 20 kg → 10,000 / 20,000.
      expect(line1.allocatedExpenses).toBe(40000);
      expect(line2.allocatedExpenses).toBe(90000);
      expect(line1.landedCost).toBe(34000);
      expect(line2.landedCost).toBe(158000);
      expect(data.additionalExpensesTotal).toBe(130000);
      // The carrier's 30,000 stays off the receipt supplier's total.
      expect(data.totalAmount).toBe(1100000);
    });

    it('a draft without expenses keeps zero shares', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue(existingDraft([]));

      await service.updateReceipt('tenant-123', 'rec-edit', editDto());

      const data = prisma.purchaseReceipt.update.mock.calls[0][0].data;
      expect(
        data.items.create.map(
          (i: { allocatedExpenses: number }) => i.allocatedExpenses,
        ),
      ).toEqual([0, 0]);
      expect(data.items.create[0].landedCost).toBe(30000);
      expect(data.additionalExpensesTotal).toBe(0);
    });

    it('refuses to change the currency under expenses in the old currency', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue(
        existingDraft([
          {
            id: 'exp-amount',
            supplierId: null,
            amount: 100000,
            currency: 'UZS',
            allocationMethod: 'BY_AMOUNT',
          },
        ]),
      );

      await expect(
        service.updateReceipt(
          'tenant-123',
          'rec-edit',
          editDto({ currency: 'USD', exchangeRate: 12500 }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.purchaseReceipt.update).not.toHaveBeenCalled();
    });

    it('posting a draft whose lines lost their shares spreads them again', async () => {
      const receipt = {
        ...existingDraft([
          {
            id: 'exp-amount',
            supplierId: null,
            amount: 80000,
            currency: 'UZS',
            allocationMethod: 'BY_AMOUNT',
          },
        ]),
        subtotalAmount: 1000000,
        discountAmount: 0,
        vatAmount: 0,
        totalAmount: 1080000,
        counterparty: { id: 'supp-1', name: 'Global Tech' },
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 100000,
            totalPrice: 1000000,
            allocatedExpenses: 0,
            landedCost: 100000,
            product: { id: 'prod-1', type: 'PRODUCT' },
          },
        ],
      };
      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockResolvedValue(null);
      prisma.stockLevel.create.mockResolvedValue({});
      prisma.productBatch.create.mockResolvedValue({});
      prisma.purchaseReceiptItem.update.mockResolvedValue({});
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.create.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.postReceipt('tenant-123', 'user-1', 'rec-edit');

      expect(prisma.purchaseReceiptItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { receipt: { tenantId: 'tenant-123' }, id: 'item-1' },
        }),
      );
      const itemUpdate = prisma.purchaseReceiptItem.update.mock.calls[0][0];
      expect(Number(itemUpdate.data.allocatedExpenses)).toBe(80000);
      expect(Number(itemUpdate.data.landedCost)).toBe(108000);
      // The batch cost and the journal carry the same 80,000.
      const batch = prisma.productBatch.create.mock.calls[0][0].data;
      expect(Number(batch.landedCost)).toBe(108000);
      const lines = prisma.journalEntry.create.mock.calls[0][0].data.lines
        .create as { amount: unknown }[];
      expect(lines.reduce((s, l) => s + Number(l.amount), 0)).toBe(1080000);
    });
    it('posting drops an expenses total no receipt expense stands behind', async () => {
      // Left over after an Additional Expense was cancelled with a different amount.
      const receipt = {
        ...existingDraft([]),
        additionalExpensesTotal: 71994,
        subtotalAmount: 1000000,
        discountAmount: 0,
        vatAmount: 0,
        totalAmount: 1000000,
        counterparty: { id: 'supp-1', name: 'Global Tech' },
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 100000,
            totalPrice: 1000000,
            allocatedExpenses: 0,
            landedCost: 100000,
            product: { id: 'prod-1', type: 'PRODUCT' },
          },
        ],
      };
      prisma.purchaseReceipt.findFirst.mockResolvedValue(receipt);
      prisma.stockLevel.findUnique.mockResolvedValue(null);
      prisma.stockLevel.create.mockResolvedValue({});
      prisma.productBatch.create.mockResolvedValue({});
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.create.mockResolvedValue({});
      prisma.auditLog.create.mockResolvedValue({});
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...receipt,
        ...data,
      }));

      await service.postReceipt('tenant-123', 'user-1', 'rec-edit');

      const lines = prisma.journalEntry.create.mock.calls[0][0].data.lines
        .create as { amount: unknown }[];
      expect(lines.reduce((s, l) => s + Number(l.amount), 0)).toBe(1000000);
      const statusUpdate = prisma.purchaseReceipt.update.mock.calls.at(-1)[0];
      expect(Number(statusUpdate.data.additionalExpensesTotal)).toBe(0);
    });
  });

  describe('updateReceiptMetadata', () => {
    it('updates non-financial fields on a posted receipt without touching stock, batches, or journal', async () => {
      const existing = {
        id: 'rec-posted',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
        contractNumber: 'OLD-1',
        contractDate: null,
        comment: 'old comment',
        gtdNumber: null,
        gtdDate: null,
        customsPost: null,
      };
      prisma.purchaseReceipt.findFirst.mockResolvedValue(existing);
      prisma.purchaseReceipt.update.mockImplementation(({ data }) => ({
        ...existing,
        ...data,
      }));
      prisma.auditLog.create.mockResolvedValue({});

      const updated = await service.updateReceiptMetadata(
        'tenant-123',
        'user-1',
        'rec-posted',
        {
          contractNumber: 'NEW-2',
          contractDate: '2026-12-04',
          comment: 'updated note',
          gtdNumber: 'GTD-99',
          customsPost: 'Toshkent-Avto',
        },
      );

      expect(updated.contractNumber).toBe('NEW-2');
      expect(updated.comment).toBe('updated note');
      expect(updated.gtdNumber).toBe('GTD-99');
      expect(prisma.stockLevel.update).not.toHaveBeenCalled();
      expect(prisma.productBatch.deleteMany).not.toHaveBeenCalled();
      expect(prisma.journalEntry.create).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    });

    it('rejects editing metadata on a cancelled receipt', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-cancelled',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.CANCELLED,
      });

      await expect(
        service.updateReceiptMetadata('tenant-123', 'user-1', 'rec-cancelled', {
          comment: 'nope',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid contractDate', async () => {
      prisma.purchaseReceipt.findFirst.mockResolvedValue({
        id: 'rec-posted',
        tenantId: 'tenant-123',
        status: PurchaseDocStatus.POSTED,
      });

      await expect(
        service.updateReceiptMetadata('tenant-123', 'user-1', 'rec-posted', {
          contractDate: 'not-a-date',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
