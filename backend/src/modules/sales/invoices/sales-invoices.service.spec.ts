import { Test, TestingModule } from '@nestjs/testing';
import { SalesInvoicesService } from './sales-invoices.service';
import { PrismaService } from '../../../common/prisma';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import {
  SalesDocStatus,
  SalesPaymentStatus,
  SalesReturnStatus,
  SalesReturnDocStatus,
} from '@prisma/client';
import { AccountsService } from '../../accounting/accounts/accounts.service';
import { JournalService } from '../../accounting/journal/journal.service';

jest.mock('../../../common/sequences/document-sequence');
jest.mock('../../../common/prisma/assert-tenant-owned');
jest.mock('../../../common/accounting-period/period-lock');

/** A journal line as the service hands it to the journal (amounts in the ledger currency). */
type PostedLine = {
  debitAccountId?: string | null;
  creditAccountId?: string | null;
  amount: number;
  description?: string;
};

describe('SalesInvoicesService Unit & Invariant Test Suite', () => {
  let service: SalesInvoicesService;
  function buildPrisma() {
    return {
      counterpartyBalance: { findMany: jest.fn() },
      salesInvoice: {
        count: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        aggregate: jest.fn(),
      },
      salesInvoiceItem: {
        update: jest.fn(),
        updateMany: jest.fn(),
        // A return reads the sale lines again inside its posting transaction:
        // mirror the invoice the test set up, without recording a call.
        findMany: jest.fn(async (): Promise<unknown[]> => {
          const impl = prisma.salesInvoice.findFirst.getMockImplementation();
          const invoice = (impl ? await impl({}) : undefined) as
            { items?: unknown[] } | undefined;
          return invoice?.items ?? [];
        }),
      },
      salesReturnItem: {
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      salesReturn: {
        count: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn(),
      },
      productBatch: {
        delete: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
      batchConsumption: {
        create: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      stockLevel: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      counterparty: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn(),
      },
      product: {
        count: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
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
      auditLog: {
        create: jest.fn(),
      },
      financeTransaction: {
        findMany: jest.fn(),
      },
      settlementAllocation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      priceList: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      productPrice: {
        upsert: jest.fn(),
        findUnique: jest.fn(),
      },
      company: {
        findUnique: jest.fn(),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(
        async (cb: (tx: unknown) => unknown): Promise<unknown> =>
          Promise.resolve(cb(prisma)),
      ),
    };
  }
  let prisma: ReturnType<typeof buildPrisma>;
  let settlementService: { recordMovement: jest.Mock };

  beforeEach(async () => {
    settlementService = {
      recordMovement: jest.fn().mockResolvedValue({ created: true }),
    };
    prisma = buildPrisma();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JournalService,
        { provide: AccountsService, useValue: {} },
        SalesInvoicesService,
        { provide: PrismaService, useValue: prisma },
        { provide: CounterpartySettlementService, useValue: settlementService },
      ],
    }).compile();

    service = module.get<SalesInvoicesService>(SalesInvoicesService);
  });

  describe('1. Draft Creation & Discount Calculation', () => {
    it('should create a draft invoice with accurate subtotal, discount, vat, and total amounts', async () => {
      prisma.salesInvoice.count.mockResolvedValue(0);
      prisma.salesInvoice.create.mockImplementation(({ data }) => ({
        id: 'inv-1',
        ...data,
      }));

      const dto = {
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [
          {
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 500000,
            discount: 1, // 1% = 50,000 UZS line discount
            vatRate: 12, // 12% VAT
          },
        ],
      };

      const res = await service.createInvoice('tenant-1', 'user-1', dto);

      expect(res.id).toBe('inv-1');
      expect(prisma.salesInvoice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            invoiceNumber: expect.stringMatching(/^INV-\d{4}-\d{4}$/),
            status: SalesDocStatus.DRAFT,
            subtotalAmount: 5000000,
            discountAmount: 50000,
            vatAmount: (4950000 * 12) / 100, // 594,000 UZS
            totalAmount: 4950000 + 594000, // 5,544,000 UZS
          }),
        }),
      );
    });

    it('updates a draft through the edit endpoint with percent discount and VAT totals', async () => {
      prisma.$queryRaw = jest.fn().mockResolvedValue([{ status: 'DRAFT' }]);
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-draft',
        tenantId: 'tenant-1',
        status: SalesDocStatus.DRAFT,
        invoiceDate: new Date('2026-10-01'),
        totalAmount: 0,
        items: [],
      });
      prisma.salesInvoice.update.mockImplementation(({ data }) => ({
        id: 'inv-draft',
        status: SalesDocStatus.DRAFT,
        ...data,
        items: data.items.create,
      }));

      const result = await service.updateInvoice(
        'tenant-1',
        'user-1',
        'inv-draft',
        {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [
            {
              productId: 'prod-1',
              quantity: 2,
              unitPrice: 100000,
              discount: 10,
              vatRate: 12,
            },
          ],
        },
      );

      expect(result.totalAmount).toBe(201600);
      expect(prisma.salesInvoice.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inv-draft', tenantId: 'tenant-1' },
          data: expect.objectContaining({
            subtotalAmount: 200000,
            discountAmount: 20000,
            vatAmount: 21600,
          }),
        }),
      );
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });

    describe('draft edit (PATCH /sales/invoices/:id, plan T4)', () => {
      const draftDto = {
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 100 }],
      };
      const stored = (status: SalesDocStatus) => ({
        id: 'inv-x',
        tenantId: 'tenant-1',
        status,
        invoiceDate: new Date('2026-10-01'),
        items: [],
      });
      const expectNoPostingEffects = () => {
        expect(prisma.stockLevel.update).not.toHaveBeenCalled();
        expect(prisma.journalEntry.create).not.toHaveBeenCalled();
        expect(settlementService.recordMovement).not.toHaveBeenCalled();
      };

      beforeEach(() => {
        prisma.$queryRaw = jest.fn().mockResolvedValue([{ status: 'DRAFT' }]);
        prisma.salesInvoice.update.mockImplementation(({ data }) => ({
          id: 'inv-x',
          status: SalesDocStatus.DRAFT,
          ...data,
          items: data.items.create,
        }));
      });

      it('replaces a draft under a row lock without stock, ledger or settlement effects', async () => {
        prisma.salesInvoice.findFirst.mockResolvedValue(
          stored(SalesDocStatus.DRAFT),
        );

        await service.updateInvoice('tenant-1', 'user-1', 'inv-x', draftDto);

        expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
        expect(prisma.salesInvoice.update).toHaveBeenCalledTimes(1);
        expectNoPostingEffects();
      });

      it('404s for an invoice of another tenant or a missing one', async () => {
        prisma.salesInvoice.findFirst.mockResolvedValue(null);
        await expect(
          service.updateInvoice('tenant-1', 'user-1', 'inv-x', draftDto),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.salesInvoice.update).not.toHaveBeenCalled();
      });

      it.each([SalesDocStatus.POSTED, SalesDocStatus.CANCELLED])(
        'refuses to edit a %s invoice',
        async (status) => {
          prisma.salesInvoice.findFirst.mockResolvedValue(stored(status));
          await expect(
            service.updateInvoice('tenant-1', 'user-1', 'inv-x', draftDto),
          ).rejects.toThrow(BadRequestException);
          expect(prisma.salesInvoice.update).not.toHaveBeenCalled();
          expectNoPostingEffects();
        },
      );

      it('refuses when the invoice was posted after it was read (status re-checked under the lock)', async () => {
        prisma.salesInvoice.findFirst.mockResolvedValue(
          stored(SalesDocStatus.DRAFT),
        );
        prisma.$queryRaw = jest.fn().mockResolvedValue([{ status: 'POSTED' }]);

        await expect(
          service.updateInvoice('tenant-1', 'user-1', 'inv-x', draftDto),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.salesInvoice.update).not.toHaveBeenCalled();
      });

      it('rolls back as a whole when replacing the lines fails', async () => {
        prisma.salesInvoice.findFirst.mockResolvedValue(
          stored(SalesDocStatus.DRAFT),
        );
        prisma.salesInvoice.update.mockRejectedValue(new Error('db down'));

        await expect(
          service.updateInvoice('tenant-1', 'user-1', 'inv-x', draftDto),
        ).rejects.toThrow('db down');
        expect(prisma.auditLog.create).not.toHaveBeenCalled();
        expectNoPostingEffects();
      });
    });

    it('should throw BadRequestException if items array is empty', async () => {
      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if currency is missing or unsupported', async () => {
      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: '',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'EUR',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if currency is USD and exchangeRate is missing, 0, or negative', async () => {
      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'USD',
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'USD',
          exchangeRate: 0,
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'USD',
          exchangeRate: -1,
          items: [{ productId: 'p1', quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should accept currency USD with valid positive exchangeRate', async () => {
      prisma.salesInvoice.count.mockResolvedValue(0);
      prisma.salesInvoice.create.mockImplementation(({ data }) => ({
        id: 'inv-usd',
        ...data,
      }));

      const res = await service.createInvoice('tenant-1', 'user-1', {
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'USD',
        exchangeRate: 12850,
        items: [{ productId: 'p1', quantity: 2, unitPrice: 50 }],
      });

      expect(res.id).toBe('inv-usd');
      expect(prisma.salesInvoice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'USD',
            exchangeRate: 12850,
          }),
        }),
      );
    });

    it('should throw BadRequestException if item quantity is zero or negative', async () => {
      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'p1', quantity: 0, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'p1', quantity: -5, unitPrice: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if item unitPrice is negative or invalid', async () => {
      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [{ productId: 'p1', quantity: 1, unitPrice: -10 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createInvoice('tenant-1', 'user-1', {
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [
            { productId: 'p1', quantity: 1, unitPrice: 'invalid' as never },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('2. Post Invoice, Stock Validation & FIFO Landed Cost (COGS)', () => {
    it('should reject posting if available stock in warehouse is insufficient (Stock Invariant)', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        exchangeRate: 1,
        status: SalesDocStatus.DRAFT,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            product: { name: { uz: 'LED Lamp' } },
          },
        ],
      });

      // Only 5 in stock
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 5,
      });

      await expect(
        service.postInvoice('tenant-1', 'user-1', 'inv-1'),
      ).rejects.toThrow('"LED Lamp" uchun omborda yetarli miqdor');
    });

    it('names a product with only a Russian name in the insufficient-stock error', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        exchangeRate: 1,
        status: SalesDocStatus.DRAFT,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            product: { name: { ru: 'Цемент М400' } },
          },
        ],
      });
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 5,
      });

      await expect(
        service.postInvoice('tenant-1', 'user-1', 'inv-1'),
      ).rejects.toThrow('"Цемент М400" uchun');
    });

    it('should consume batches via FIFO, calculate accurate COGS and economic gross profit, and post journal entries', async () => {
      const mockInvoice = {
        id: 'inv-1',
        tenantId: 'tenant-1',
        invoiceNumber: 'INV-2026-0001',
        invoiceDate: new Date(),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        warehouseId: 'wh-1',
        counterpartyId: 'cust-1',
        currency: 'UZS',
        status: SalesDocStatus.DRAFT,
        vatAmount: 0,
        totalAmount: 5000000, // 10 units @ 500,000 UZS
        counterparty: { id: 'cust-1', name: 'ABC Trade' },
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 500000,
            totalPrice: 5000000,
            vatAmount: 0,
            product: { name: { uz: 'LED Lamp' } },
          },
        ],
      };

      prisma.salesInvoice.findFirst.mockResolvedValue(mockInvoice);
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 20,
      });

      // 2 batches in FIFO order:
      // Batch 1: 6 units @ landedCost 300,000 UZS
      // Batch 2: 8 units @ landedCost 400,000 UZS
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-1',
          createdAt: new Date('2026-01-01T00:00:01Z'),
          remainingQty: 6,
          landedCost: 300000,
          purchasePrice: 280000,
        },
        {
          id: 'batch-2',
          createdAt: new Date('2026-01-01T00:00:02Z'),
          remainingQty: 8,
          landedCost: 400000,
          purchasePrice: 380000,
        },
      ]);

      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.count.mockResolvedValue(0);

      prisma.salesInvoice.update.mockImplementation(({ data }) => ({
        ...mockInvoice,
        ...data,
      }));

      const res = await service.postInvoice('tenant-1', 'user-1', 'inv-1');

      // Expected COGS: (6 * 300,000) + (4 * 400,000) = 1,800,000 + 1,600,000 = 3,400,000 UZS
      // Gross Profit: 5,000,000 - 3,400,000 = 1,600,000 UZS
      expect(prisma.productBatch.updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          id: 'batch-1',
          remainingQty: { gte: 6 },
        },
        data: { remainingQty: { decrement: 6 } },
      });
      expect(prisma.productBatch.updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          id: 'batch-2',
          remainingQty: { gte: 4 },
        },
        data: { remainingQty: { decrement: 4 } },
      });

      expect(prisma.batchConsumption.create).toHaveBeenCalledTimes(2);
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: expect.anything(),
        data: { quantity: { decrement: 10 } },
      });

      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-1',
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: 'CUSTOMER',
          amount: 5000000,
          entryType: 'SALES_INVOICE_POSTED',
          sourceDocType: 'SalesInvoice',
          sourceDocId: 'inv-1',
        }),
      );

      expect(prisma.journalEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            sourceDocType: 'SalesInvoice',
            sourceDocId: 'inv-1',
            lines: {
              create: expect.arrayContaining([
                expect.objectContaining({
                  debitAccountId: 'acc-4010',
                  creditAccountId: 'acc-9010',
                  amount: 5000000,
                }),
                expect.objectContaining({
                  debitAccountId: 'acc-9110',
                  creditAccountId: 'acc-2910',
                  amount: 3400000,
                }),
              ]),
            },
          }),
        }),
      );

      expect(res.status).toBe(SalesDocStatus.POSTED);
      expect(res.totalCogs).toBe(3400000);
      expect(res.grossProfit).toBe(1600000);
    });

    it('calculates USD invoice gross profit and below-cost comparison in base UZS', async () => {
      const invoice = {
        id: 'inv-usd',
        tenantId: 'tenant-1',
        invoiceNumber: 'INV-2026-USD',
        invoiceDate: new Date('2026-10-01'),
        updatedAt: new Date('2026-10-01T00:00:00.000Z'),
        warehouseId: 'wh-1',
        counterpartyId: 'cust-1',
        currency: 'USD',
        exchangeRate: 12500,
        status: SalesDocStatus.DRAFT,
        vatAmount: 12,
        totalAmount: 112,
        counterparty: { id: 'cust-1', name: 'USD Customer' },
        items: [
          {
            id: 'item-usd',
            productId: 'prod-usd',
            quantity: 1,
            unitPrice: 100,
            discount: 0,
            vatAmount: 12,
            totalPrice: 112,
            product: { name: { uz: 'USD product' } },
          },
        ],
      };
      prisma.salesInvoice.findFirst.mockResolvedValue(invoice);
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-usd',
        quantity: 5,
        reservedQuantity: 0,
      });
      prisma.productBatch.findMany.mockResolvedValue([
        {
          id: 'batch-usd-cost',
          createdAt: new Date('2026-01-01T00:00:03Z'),
          remainingQty: 1,
          landedCost: 1_000_000,
          purchasePrice: 1_000_000,
        },
      ]);
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.count.mockResolvedValue(0);
      prisma.salesInvoice.update.mockImplementation(({ data }) => ({
        ...invoice,
        ...data,
      }));

      const result = await service.postInvoice('tenant-1', 'user-1', 'inv-usd');

      expect(result.totalCogs).toBe(1_000_000);
      expect(result.grossProfit).toBe(250_000);
      expect(prisma.salesInvoiceItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            lineGrossProfit: 250_000,
            isBelowCost: false,
          }),
        }),
      );
      expect(prisma.journalEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            lines: {
              create: expect.arrayContaining([
                expect.objectContaining({
                  debitAccountId: 'acc-4010',
                  creditAccountId: 'acc-9010',
                  amount: 1_250_000,
                }),
                expect.objectContaining({
                  debitAccountId: 'acc-4010',
                  creditAccountId: 'acc-6410',
                  amount: 150_000,
                }),
              ]),
            },
          }),
        }),
      );
    });
  });

  describe('3. Sales Rollback Invariant & Unposting', () => {
    it('should reject unposting if invoice has paidAmount > 0 (Rollback Invariant)', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        status: SalesDocStatus.POSTED,
        paidAmount: 2000000,
        paymentStatus: SalesPaymentStatus.PARTIALLY_PAID,
        returnStatus: SalesReturnStatus.NONE,
      });

      await expect(
        service.unpostInvoice('tenant-1', 'user-1', 'inv-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject unposting if invoice has returns registered against it', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        status: SalesDocStatus.POSTED,
        paidAmount: 0,
        paymentStatus: SalesPaymentStatus.UNPAID,
        returnStatus: SalesReturnStatus.PARTIALLY_RETURNED,
      });

      await expect(
        service.unpostInvoice('tenant-1', 'user-1', 'inv-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should safely unpost invoice by restoring stock, restoring batch quantities, and deleting journal entries', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        status: SalesDocStatus.POSTED,
        invoiceDate: new Date('2026-09-22T12:00:00.000Z'),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        paidAmount: 0,
        paymentStatus: SalesPaymentStatus.UNPAID,
        returnStatus: SalesReturnStatus.NONE,
        counterpartyId: 'cust-1',
        currency: 'UZS',
        totalAmount: 5000000,
        warehouseId: 'wh-1',
        items: [{ productId: 'prod-1', quantity: 10 }],
      });

      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 10,
      });

      prisma.batchConsumption.findMany.mockResolvedValue([
        { batchId: 'batch-1', quantity: 6 },
        { batchId: 'batch-2', quantity: 4 },
      ]);

      prisma.salesInvoice.update.mockImplementation(({ data }) => ({
        id: 'inv-1',
        ...data,
      }));

      const res = await service.unpostInvoice('tenant-1', 'user-1', 'inv-1');

      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'stock-1' },
        data: { quantity: { increment: 10 } },
      });
      expect(prisma.productBatch.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'batch-1' },
        data: { remainingQty: { increment: 6 } },
      });
      expect(prisma.productBatch.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'batch-2' },
        data: { remainingQty: { increment: 4 } },
      });
      expect(prisma.batchConsumption.deleteMany).toHaveBeenCalled();
      // Storno (TZ 10.2): the active entries of the document are looked up and
      // reversed, never deleted.
      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-1',
            sourceDocType: 'SalesInvoice',
            sourceDocId: 'inv-1',
          }),
        }),
      );
      expect(prisma.journalEntry.deleteMany).not.toHaveBeenCalled();
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-1',
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: 'CUSTOMER',
          amount: -5000000,
          entryType: 'SALES_INVOICE_UNPOSTED',
          sourceDocType: 'SalesInvoice',
          sourceDocId: 'inv-1',
        }),
      );
      expect(res.status).toBe(SalesDocStatus.DRAFT);
    });
  });

  describe('4. Sales Returns (Qaytarishlar) at Historical Landed Cost', () => {
    it('should restore stock, create new batch with historical unitCogs, reduce debt, and generate reversal journal entries', async () => {
      prisma.salesReturn.count.mockResolvedValue(0);
      const originalInvoice = {
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        totalAmount: 5000000,
        invoiceDate: new Date('2026-09-22T12:00:00.000Z'),
        updatedAt: new Date('2026-09-23T12:00:00.000Z'),
        items: [
          {
            productId: 'prod-1',
            quantity: 10,
            totalPrice: 5000000,
            vatAmount: 0,
            unitCogs: 340000, // Historical landed cost from sale
          },
        ],
        returns: [],
      };
      prisma.salesInvoice.findFirst.mockResolvedValue(originalInvoice);
      prisma.salesInvoice.findUnique.mockResolvedValue(originalInvoice);

      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));
      prisma.journalEntry.count.mockResolvedValue(0);

      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'stock-1',
        quantity: 5,
      });

      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-1',
        ...data,
      }));

      const res = await service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 500000,
          },
        ],
      });

      expect(res.totalAmount).toBe(1000000); // 2 * 500,000 UZS
      expect(res.totalCogs).toBe(680000); // 2 * 340,000 UZS historical COGS

      // Stock level increment
      expect(prisma.stockLevel.update).toHaveBeenCalledWith({
        where: expect.anything(),
        data: { quantity: { increment: 2 } },
      });

      // ProductBatch created with historical landed cost
      expect(prisma.productBatch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productId: 'prod-1',
            warehouseId: 'wh-1',
            initialQty: 2,
            remainingQty: 2,
            purchasePrice: 340000,
            landedCost: 340000,
          }),
        }),
      );

      // Counterparty debt reduced
      expect(settlementService.recordMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          tenantId: 'tenant-1',
          counterpartyId: 'cust-1',
          currency: 'UZS',
          side: 'CUSTOMER',
          amount: -1000000,
          entryType: 'SALES_RETURN_POSTED',
          sourceDocType: 'SalesReturn',
        }),
      );

      // Parent invoice updated to PARTIALLY_RETURNED
      expect(prisma.salesInvoice.update).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: 'inv-1' },
        data: { returnStatus: SalesReturnStatus.PARTIALLY_RETURNED },
      });
    });

    const postedInvoiceFor = (items: Record<string, unknown>[]) => ({
      id: 'inv-1',
      tenantId: 'tenant-1',
      counterpartyId: 'cust-1',
      warehouseId: 'wh-1',
      currency: 'UZS',
      exchangeRate: 1,
      status: SalesDocStatus.POSTED,
      totalAmount: 5000000,
      items,
      returns: [],
    });
    const returnTwoOfProd1 = () =>
      service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        items: [{ productId: 'prod-1', quantity: 2, unitPrice: 500000 }],
      });

    it('restocks at the FIFO cost of the batches the sale consumed', async () => {
      const invoice = postedInvoiceFor([
        {
          productId: 'prod-1',
          quantity: 10,
          totalPrice: 5000000,
          vatAmount: 0,
          unitCogs: 999999, // stale; the recorded consumptions are exact
          batchConsumptions: [
            { quantity: 4, unitCost: 300000 },
            { quantity: 6, unitCost: 350000 },
          ],
        },
      ]);
      prisma.salesInvoice.findFirst.mockResolvedValue(invoice);
      prisma.account.findFirst.mockResolvedValue(null);
      prisma.stockLevel.findUnique.mockResolvedValue({ id: 's', quantity: 0 });
      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-1',
        ...data,
      }));

      const res = await returnTwoOfProd1();

      // (4*300,000 + 6*350,000) / 10 = 330,000 per unit
      expect(res.totalCogs).toBe(660000);
      expect(prisma.productBatch.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ landedCost: 330000 }),
      });
      // The consumptions are read through the tenant-scoped invoice only.
      expect(prisma.salesInvoice.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: 'tenant-1' }),
          include: expect.objectContaining({
            items: {
              include: {
                batchConsumptions: expect.objectContaining({
                  where: { tenantId: 'tenant-1' },
                }),
              },
            },
          }),
        }),
      );
    });

    it("never reads a product's catalog cost, so another tenant's product cannot leak into a return", async () => {
      // The sale posted 0 COGS for this line and recorded no consumptions.
      // The old code then read product.costPrice by id alone (no tenantId).
      const otherTenantProduct = {
        id: 'prod-1',
        tenantId: 'tenant-OTHER',
        costPrice: 777000,
        costPriceExchangeRate: 1,
      };
      prisma.product.findUnique.mockResolvedValue(otherTenantProduct);
      prisma.product.findFirst.mockResolvedValue(otherTenantProduct);
      prisma.salesInvoice.findFirst.mockResolvedValue(
        postedInvoiceFor([
          {
            productId: 'prod-1',
            quantity: 10,
            totalPrice: 5000000,
            vatAmount: 0,
            unitCogs: 0,
            batchConsumptions: [],
          },
        ]),
      );
      prisma.account.findFirst.mockResolvedValue(null);
      prisma.stockLevel.findUnique.mockResolvedValue({ id: 's', quantity: 0 });
      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-1',
        ...data,
      }));

      const res = await returnTwoOfProd1();

      expect(prisma.product.findUnique).not.toHaveBeenCalled();
      expect(prisma.product.findFirst).not.toHaveBeenCalled();
      // Reverses exactly what the sale expensed: nothing.
      expect(res.totalCogs).toBe(0);
      expect(prisma.productBatch.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ landedCost: 0, purchasePrice: 0 }),
      });
      // Every invoice read during posting is tenant-scoped.
      expect(prisma.salesInvoice.findUnique).not.toHaveBeenCalled();
      for (const [args] of prisma.salesInvoice.findFirst.mock.calls) {
        expect(args.where.tenantId).toBe('tenant-1');
      }
    });

    it('should calculate returnable items accurately and respect previous returns', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        items: [
          {
            productId: 'prod-1',
            quantity: 10,
            unitPrice: 50000,
            vatRate: 12,
            vatAmount: 60000,
            totalPrice: 560000,
            unitCogs: 30000,
            product: {
              name: { uz: 'Mahsulot 1' },
              sku: 'SKU-1',
              unitOfMeasure: 'piece',
            },
          },
          {
            productId: 'prod-2',
            quantity: 5,
            unitPrice: 80000,
            vatRate: 0,
            vatAmount: 0,
            totalPrice: 400000,
            unitCogs: 60000,
            product: {
              name: { uz: 'Mahsulot 2' },
              sku: 'SKU-2',
              unitOfMeasure: 'piece',
            },
          },
        ],
        returns: [
          {
            status: SalesReturnDocStatus.POSTED,
            items: [{ productId: 'prod-1', quantity: 3 }],
          },
        ],
      });

      const items = await service.getInvoiceReturnableItems(
        'tenant-1',
        'inv-1',
      );
      expect(items).toHaveLength(2);
      expect(items[0].soldQuantity).toBe(10);
      expect(items[0].returnedQuantity).toBe(3);
      expect(items[0].returnableQuantity).toBe(7);
      expect(items[0].unitPrice).toBe(50000);
      expect(items[0].unitVatAmount).toBe(6000);
      expect(items[0].vatRate).toBe(12);

      expect(items[1].soldQuantity).toBe(5);
      expect(items[1].returnedQuantity).toBe(0);
      expect(items[1].returnableQuantity).toBe(5);
    });

    it('should reject return if item quantity exceeds returnable quantity (Over-Return Invariant)', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        totalAmount: 500000,
        items: [
          {
            productId: 'prod-1',
            quantity: 5,
            unitPrice: 100000,
            unitCogs: 70000,
          },
        ],
        returns: [
          {
            status: SalesReturnDocStatus.POSTED,
            items: [{ productId: 'prod-1', quantity: 3 }],
          },
        ],
      });

      // Remaining is 5 - 3 = 2. Trying to return 3 must fail.
      await expect(
        service.createReturn('tenant-1', 'user-1', {
          invoiceId: 'inv-1',
          counterpartyId: 'cust-1',
          warehouseId: 'wh-1',
          currency: 'UZS',
          items: [
            {
              productId: 'prod-1',
              quantity: 3, // exceeds remaining 2
              unitPrice: 100000,
            },
          ],
        }),
      ).rejects.toThrow('Over-return invariant');
    });

    it('should create return in DRAFT status without altering stock or balances', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        items: [{ productId: 'prod-1', quantity: 10, unitCogs: 50000 }],
        returns: [],
      });
      prisma.salesReturn.count.mockResolvedValue(0);
      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-draft',
        ...data,
      }));

      const res = await service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesReturnDocStatus.DRAFT,
        items: [{ productId: 'prod-1', quantity: 2, unitPrice: 70000 }],
      });

      expect(res.status).toBe(SalesReturnDocStatus.DRAFT);
      expect(prisma.stockLevel.update).not.toHaveBeenCalled();
      expect(prisma.counterparty.update).not.toHaveBeenCalled();
      expect(prisma.journalEntry.create).not.toHaveBeenCalled();
    });

    it('lists each returnable line with its source discount and VAT rates (plan T3.6)', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 100,
            discount: 10,
            vatRate: 12,
            vatAmount: 21.6,
            totalPrice: 201.6,
            unitCogs: 40,
            product: { name: { uz: 'M1' }, sku: 'S1', unitOfMeasure: 'piece' },
          },
        ],
        returns: [],
      });

      const [item] = await service.getInvoiceReturnableItems(
        'tenant-1',
        'inv-1',
      );

      expect(item).toMatchObject({
        discount: 10,
        vatRate: 12,
        unitPrice: 90,
        unitVatAmount: 10.8,
        unitTotalPrice: 100.8,
      });
    });

    it('derives a return line from the source line, keeps its discount and ignores the client price (plan T3.6)', async () => {
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 100,
            discount: 10,
            vatRate: 12,
            vatAmount: 21.6,
            totalPrice: 201.6,
            unitCogs: 40,
          },
        ],
        returns: [],
      });
      prisma.salesReturn.count.mockResolvedValue(0);
      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-draft',
        ...data,
      }));

      await service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesReturnDocStatus.DRAFT,
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 9999 }],
      });

      const { data } = prisma.salesReturn.create.mock.calls[0][0];
      expect(data.items.create[0]).toMatchObject({
        unitPrice: 90,
        discount: 10,
        vatRate: 12,
        vatAmount: 10.8,
        totalPrice: 100.8,
      });
      expect(data.totalAmount).toBe(100.8);
    });

    it('prorates partial returns cumulatively so they add up to the source line exactly (plan T3.7)', async () => {
      // 3 sold for 612.16 incl. 65.50 VAT. Three single returns of 204.05
      // would give back 612.15; the second one carries the cent: 204.06.
      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesDocStatus.POSTED,
        items: [
          {
            productId: 'prod-1',
            quantity: 3,
            unitPrice: 182.22,
            discount: 0,
            vatRate: 12,
            vatAmount: 65.5,
            totalPrice: 612.16,
            unitCogs: 40,
          },
        ],
        returns: [
          {
            status: SalesReturnDocStatus.POSTED,
            items: [{ productId: 'prod-1', quantity: 1 }],
          },
        ],
      });
      prisma.salesReturn.count.mockResolvedValue(0);
      prisma.salesReturn.create.mockImplementation(({ data }) => ({
        id: 'sret-draft',
        ...data,
      }));

      await service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        status: SalesReturnDocStatus.DRAFT,
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 0 }],
      });

      const { data } = prisma.salesReturn.create.mock.calls[0][0];
      expect(data.items.create[0]).toMatchObject({
        vatAmount: 21.84,
        totalPrice: 204.06,
      });
      expect(data.totalAmount).toBe(204.06);
    });

    it('should route defective items to defect warehouse on confirm', async () => {
      prisma.salesReturn.update.mockImplementation(({ where, data }) => ({
        id: where.id,
        ...data,
      }));
      prisma.salesReturn.findFirst.mockResolvedValue({
        id: 'sret-draft-1',
        returnNumber: 'RET-2026-0001',
        returnDate: new Date(),
        counterpartyId: 'cust-1',
        warehouseId: 'wh-main',
        defectWarehouseId: 'wh-defect',
        currency: 'UZS',
        reason: 'Defective item',
        status: SalesReturnDocStatus.DRAFT,
        totalAmount: 200000,
        totalCogs: 140000,
        invoiceId: 'inv-1',
        items: [
          {
            id: 'sret-item-1',
            productId: 'prod-1',
            quantity: 1,
            unitPrice: 100000,
            totalPrice: 100000,
            unitCogs: 70000,
            lineCogs: 70000,
            isDefective: false,
          },
          {
            id: 'sret-item-2',
            productId: 'prod-2',
            quantity: 1,
            unitPrice: 100000,
            totalPrice: 100000,
            unitCogs: 70000,
            lineCogs: 70000,
            isDefective: true,
          },
        ],
      });

      prisma.salesInvoice.findFirst.mockResolvedValue({
        id: 'inv-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-main',
        currency: 'UZS',
        exchangeRate: 1,
        status: SalesDocStatus.POSTED,
        totalAmount: 500000,
        items: [
          {
            productId: 'prod-1',
            quantity: 5,
            totalPrice: 250000,
            vatAmount: 0,
            unitCogs: 70000,
          },
          {
            productId: 'prod-2',
            quantity: 5,
            totalPrice: 250000,
            vatAmount: 0,
            unitCogs: 70000,
          },
        ],
        returns: [],
      });
      prisma.salesInvoice.findUnique.mockResolvedValue({
        id: 'inv-1',
        currency: 'UZS',
        exchangeRate: 1,
        items: [
          {
            productId: 'prod-1',
            quantity: 5,
            totalPrice: 250000,
            vatAmount: 0,
          },
          {
            productId: 'prod-2',
            quantity: 5,
            totalPrice: 250000,
            vatAmount: 0,
          },
        ],
        returns: [],
      });

      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'st-1',
        quantity: 10,
      });

      await service.confirmReturn('tenant-1', 'user-1', 'sret-draft-1');

      // prod-1 (healthy) restocked in wh-main
      expect(prisma.productBatch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productId: 'prod-1',
            warehouseId: 'wh-main',
          }),
        }),
      );

      // prod-2 (defective) restocked in wh-defect
      expect(prisma.productBatch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productId: 'prod-2',
            warehouseId: 'wh-defect',
          }),
        }),
      );
    });

    it('should reject cancellation if restocked goods were already consumed (Rollback Guardrail)', async () => {
      prisma.salesReturn.findFirst.mockResolvedValue({
        id: 'sret-posted-1',
        status: SalesReturnDocStatus.POSTED,
        warehouseId: 'wh-main',
        items: [{ productId: 'prod-1', quantity: 5, isDefective: false }],
      });

      // Warehouse stock only has 2 available (< 5 required to reverse)
      prisma.stockLevel.findUnique.mockResolvedValue({
        id: 'st-1',
        quantity: 2,
      });

      await expect(
        service.cancelReturn('tenant-1', 'user-1', 'sret-posted-1'),
      ).rejects.toThrow('Rollback Guardrail');
    });

    it('cancelling a posted USD return with VAT reverses the posting in UZS, line by line', async () => {
      // In-memory journal so post + cancel can be checked as a ledger.
      const journal: Array<Record<string, unknown> & { lines: PostedLine[] }> =
        [];
      prisma.journalEntry.create.mockImplementation(({ data }) => {
        const entry = {
          id: `je-${journal.length + 1}`,
          ...data,
          lines: data.lines.create,
        };
        journal.push(entry);
        return entry;
      });
      prisma.journalEntry.findMany = jest.fn(
        ({
          where,
        }: {
          where: {
            tenantId: string;
            sourceDocType: string;
            sourceDocId: string;
          };
        }) =>
          journal.filter(
            (e) =>
              e.tenantId === where.tenantId &&
              e.sourceDocType === where.sourceDocType &&
              e.sourceDocId === where.sourceDocId,
          ),
      );
      prisma.productBatch.findFirst = jest.fn().mockResolvedValue(null);
      prisma.productBatch.delete = jest.fn();
      prisma.account.findFirst.mockImplementation(({ where }) => ({
        id: `acc-${where.code}`,
        code: where.code,
      }));

      // 10 units sold for 1,120 USD incl. 120 USD VAT at 12,500 UZS/USD.
      prisma.salesInvoice.findFirst.mockResolvedValue({
        ...postedInvoiceFor([
          {
            productId: 'prod-1',
            quantity: 10,
            totalPrice: 1120,
            vatRate: 12,
            vatAmount: 120,
            unitCogs: 1000000,
          },
        ]),
        currency: 'USD',
        exchangeRate: 12500,
        totalAmount: 1120,
      });
      prisma.stockLevel.findUnique.mockResolvedValue({ id: 's', quantity: 0 });
      let posted: Record<string, unknown> | undefined;
      prisma.salesReturn.create.mockImplementation(({ data }) => {
        posted = { id: 'sret-usd', ...data, items: data.items.create };
        return posted;
      });

      await service.createReturn('tenant-1', 'user-1', {
        invoiceId: 'inv-1',
        counterpartyId: 'cust-1',
        warehouseId: 'wh-1',
        currency: 'USD',
        returnDate: '2026-03-15',
        items: [{ productId: 'prod-1', quantity: 2, unitPrice: 112 }],
      });
      expect(journal).toHaveLength(1);
      const postingLines = journal[0].lines;
      // 200 USD net + 24 USD VAT at 12,500; COGS 2 x 1,000,000 UZS.
      expect(postingLines).toEqual([
        expect.objectContaining({
          debitAccountId: 'acc-9010',
          creditAccountId: 'acc-4010',
          amount: 2500000,
        }),
        expect.objectContaining({
          debitAccountId: 'acc-6410',
          creditAccountId: 'acc-4010',
          amount: 300000,
        }),
        expect.objectContaining({
          debitAccountId: 'acc-2910',
          creditAccountId: 'acc-9110',
          amount: 2000000,
        }),
      ]);

      // Cancel: the restocked goods are still there.
      prisma.salesReturn.findFirst.mockResolvedValue(posted);
      prisma.stockLevel.findUnique.mockResolvedValue({ id: 's', quantity: 2 });
      await service.cancelReturn('tenant-1', 'user-1', 'sret-usd');

      expect(journal).toHaveLength(2);
      const reversal = journal[1];
      expect(reversal.sourceDocType).toBe('SalesReturnCancel');
      // F5: the reversal is dated by the return, never by the cancel moment.
      expect(reversal.entryDate).toEqual(journal[0].entryDate);
      expect(reversal.entryDate).toEqual(new Date('2026-03-15'));
      expect(reversal.sourceDocId).toBe('sret-usd');
      expect(reversal.lines).toHaveLength(postingLines.length);
      postingLines.forEach((line: PostedLine, i: number) => {
        expect(reversal.lines[i]).toEqual(
          expect.objectContaining({
            debitAccountId: line.creditAccountId,
            creditAccountId: line.debitAccountId,
            amount: line.amount,
          }),
        );
      });

      const balance = new Map<string | null | undefined, number>();
      for (const entry of journal) {
        for (const l of entry.lines) {
          balance.set(
            l.debitAccountId,
            (balance.get(l.debitAccountId) ?? 0) + l.amount,
          );
          balance.set(
            l.creditAccountId,
            (balance.get(l.creditAccountId) ?? 0) - l.amount,
          );
        }
      }
      for (const [account, net] of balance) {
        expect([account, net]).toEqual([account, 0]);
      }
    });

    it('should reject cancellation of a return with an active refund allocation', async () => {
      prisma.salesReturn.findFirst.mockResolvedValue({
        id: 'sret-posted-1',
        tenantId: 'tenant-1',
        counterpartyId: 'cust-1',
        currency: 'USD',
        status: SalesReturnDocStatus.POSTED,
        totalAmount: 100,
        items: [],
      });
      prisma.settlementAllocation.findMany.mockResolvedValue([{ amount: 100 }]);

      await expect(
        service.cancelReturn('tenant-1', 'user-1', 'sret-posted-1'),
      ).rejects.toThrow('settlement allocation');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('Sales summary currency correctness', () => {
    it('reports profit in UZS and reverses the base-currency profit for returned goods', async () => {
      prisma.salesInvoice.findMany.mockResolvedValue([
        {
          totalAmount: 112000,
          vatAmount: 12000,
          totalCogs: 200000000,
          grossProfit: 1000000000,
          currency: 'USD',
          exchangeRate: 12000,
        },
      ]);
      prisma.salesReturn.findMany.mockResolvedValue([
        {
          totalAmount: 11200,
          totalCogs: 20000000,
          currency: 'USD',
          invoice: { currency: 'USD', exchangeRate: 12000 },
          items: [{ vatAmount: 1200 }],
        },
      ]);
      prisma.counterpartyBalance = { findMany: jest.fn() };
      prisma.counterpartyBalance.findMany.mockResolvedValue([]);

      const summary = await service.getSummaryStats('tenant-1');

      expect(summary.monthlyGrossProfit).toBe(900000000);
      expect(summary.monthlyGrossProfitByCurrency).toEqual([
        { currency: 'UZS', amount: 900000000 },
      ]);
      expect(summary.monthlyGrossProfitMargin).toBe(83.33);
      expect(summary.monthlySalesByCurrency).toEqual([
        { currency: 'USD', amount: 112000 },
      ]);
    });
  });

  describe('Price Lists & Dynamic Pricing Engine', () => {
    describe('bulkSetPrices', () => {
      it('should bulk upsert prices for a valid price list', async () => {
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-1',
          tenantId: 'tenant-1',
        });
        prisma.productPrice.upsert.mockResolvedValue({
          id: 'pp-1',
          price: 150000,
        });
        // Both products are the tenant's own.
        prisma.product.count = jest.fn().mockResolvedValue(2);

        const res = await service.bulkSetPrices('tenant-1', 'pl-1', [
          { productId: 'prod-1', price: 150000 },
          { productId: 'prod-2', price: 250000 },
        ]);

        expect(prisma.product.count).toHaveBeenCalledWith({
          where: { tenantId: 'tenant-1', id: { in: ['prod-1', 'prod-2'] } },
        });
        expect(prisma.productPrice.upsert).toHaveBeenCalledTimes(2);
        expect(res.length).toBe(2);
      });
    });

    describe('updatePriceList', () => {
      it('should unset previous default when setting a new default price list', async () => {
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-2',
          tenantId: 'tenant-1',
        });
        prisma.priceList.updateMany.mockResolvedValue({ count: 1 });
        prisma.priceList.update.mockResolvedValue({
          id: 'pl-2',
          isDefault: true,
        });

        await service.updatePriceList('tenant-1', 'pl-2', { isDefault: true });

        expect(prisma.priceList.updateMany).toHaveBeenCalledWith({
          where: { tenantId: 'tenant-1', isDefault: true, id: { not: 'pl-2' } },
          data: { isDefault: false },
        });
        expect(prisma.priceList.update).toHaveBeenCalledWith({
          where: { tenantId: 'tenant-1', id: 'pl-2' },
          data: expect.objectContaining({ isDefault: true }),
        });
      });
    });

    describe('deletePriceList', () => {
      it('should soft delete by setting isActive=false if referenced in orders/invoices/customers', async () => {
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-1',
          tenantId: 'tenant-1',
          _count: { salesOrders: 2, salesInvoices: 0, counterparties: 1 },
        });
        prisma.priceList.update.mockResolvedValue({
          id: 'pl-1',
          isActive: false,
        });

        await service.deletePriceList('tenant-1', 'pl-1');

        expect(prisma.priceList.update).toHaveBeenCalledWith({
          where: { tenantId: 'tenant-1', id: 'pl-1' },
          data: { isActive: false },
        });
      });

      it('should hard delete if not referenced in any documents', async () => {
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-unused',
          tenantId: 'tenant-1',
          _count: { salesOrders: 0, salesInvoices: 0, counterparties: 0 },
        });
        prisma.priceList.delete.mockResolvedValue({ id: 'pl-unused' });

        await service.deletePriceList('tenant-1', 'pl-unused');

        expect(prisma.priceList.delete).toHaveBeenCalledWith({
          where: {
            tenantId: 'tenant-1',
            id: 'pl-unused',
          },
        });
      });
    });

    describe('resolveProductPrice', () => {
      it('should return base price with 0% discount when multi-tier pricing is disabled in company settings', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'tenant-1',
          settings: { sales: { enableMultiTierPriceLists: false } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-1',
          salePrice: 200000,
          salePriceCurrency: 'UZS',
        });

        const res = await service.resolveProductPrice('tenant-1', 'prod-1', {
          counterpartyId: 'cp-optom',
        });

        expect(res.resolvedPrice).toBe(200000);
        expect(res.discountPercent).toBe(0);
        expect(res.isTierPrice).toBe(false);
      });

      it('should resolve customer tier price and compute discount percentage when enabled', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'tenant-1',
          settings: { sales: { enableMultiTierPriceLists: true } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-1',
          salePrice: 200000,
          salePriceCurrency: 'UZS',
        });
        prisma.counterparty.findFirst.mockResolvedValue({
          id: 'cp-1',
          priceListId: 'pl-optom',
        });
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-optom',
          name: { uz: 'Optom' },
          currency: 'UZS',
        });
        prisma.productPrice.findUnique.mockResolvedValue({
          id: 'pp-1',
          price: 150000,
        });

        const res = await service.resolveProductPrice('tenant-1', 'prod-1', {
          counterpartyId: 'cp-1',
        });

        expect(res.resolvedPrice).toBe(150000);
        expect(res.basePrice).toBe(200000);
        expect(res.discountPercent).toBe(25); // ((200000 - 150000) / 200000) * 100
        expect(res.markupPercent).toBe(0);
        expect(res.isTierPrice).toBe(true);
      });

      it('should compute markup percentage when tier price exceeds base price', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'tenant-1',
          settings: { sales: { enableMultiTierPriceLists: true } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-1',
          salePrice: 200000,
          salePriceCurrency: 'UZS',
        });
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-nasiya',
          name: { uz: 'Nasiya' },
          currency: 'UZS',
        });
        prisma.productPrice.findUnique.mockResolvedValue({
          id: 'pp-2',
          price: 220000,
        });

        const res = await service.resolveProductPrice('tenant-1', 'prod-1', {
          priceListId: 'pl-nasiya',
        });

        expect(res.resolvedPrice).toBe(220000);
        expect(res.basePrice).toBe(200000);
        expect(res.discountPercent).toBe(0);
        expect(res.markupPercent).toBe(10); // ((220000 - 200000) / 200000) * 100
        expect(res.isTierPrice).toBe(true);
      });

      it('should apply multi-currency conversion when priceList currency differs from order currency', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'tenant-1',
          settings: { sales: { enableMultiTierPriceLists: true } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-1',
          salePrice: 130000,
          salePriceCurrency: 'UZS',
        });
        prisma.priceList.findFirst.mockResolvedValue({
          id: 'pl-usd',
          currency: 'USD',
          name: { uz: 'USD Optom' },
        });
        // 10 USD tier price
        prisma.productPrice.findUnique.mockResolvedValue({
          id: 'pp-usd',
          price: 10,
        });

        const res = await service.resolveProductPrice('tenant-1', 'prod-1', {
          priceListId: 'pl-usd',
          currency: 'UZS',
          exchangeRate: 12800,
        });

        // 10 USD * 12800 = 128,000 UZS
        expect(res.resolvedPrice).toBe(128000);
        expect(res.currency).toBe('UZS');
        expect(res.isTierPrice).toBe(true);
      });

      it('converts the base sale price from its saved currency into document currency', async () => {
        prisma.company.findUnique.mockResolvedValue({
          settings: { sales: { enableMultiTierPriceLists: false } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-usd',
          salePrice: 10,
          salePriceCurrency: 'USD',
        });

        const result = await service.resolveProductPrice(
          'tenant-1',
          'prod-usd',
          {
            currency: 'UZS',
            exchangeRate: 12800,
          },
        );

        expect(result).toMatchObject({
          resolvedPrice: 128000,
          basePrice: 10,
          baseCurrency: 'USD',
          currency: 'UZS',
        });
      });

      it('does not silently label a nonzero base price when its currency is unresolved', async () => {
        prisma.company.findUnique.mockResolvedValue({
          settings: { sales: { enableMultiTierPriceLists: false } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-legacy',
          salePrice: 10,
          salePriceCurrency: null,
        });

        await expect(
          service.resolveProductPrice('tenant-1', 'prod-legacy', {
            currency: 'USD',
          }),
        ).rejects.toThrow(BadRequestException);
      });
      it('refuses to invent a currency when neither the product nor the request names one', async () => {
        prisma.company.findUnique.mockResolvedValue({
          settings: { sales: { enableMultiTierPriceLists: false } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-free',
          salePrice: 0,
          salePriceCurrency: null,
        });

        await expect(
          service.resolveProductPrice('tenant-1', 'prod-free', {}),
        ).rejects.toThrow(BadRequestException);
      });

      it('prices a zero, currency-less product in the requested document currency', async () => {
        prisma.company.findUnique.mockResolvedValue({
          settings: { sales: { enableMultiTierPriceLists: false } },
        });
        prisma.product.findFirst.mockResolvedValue({
          id: 'prod-free',
          salePrice: 0,
          salePriceCurrency: null,
        });

        await expect(
          service.resolveProductPrice('tenant-1', 'prod-free', {
            currency: 'USD',
          }),
        ).resolves.toMatchObject({ resolvedPrice: 0, currency: 'USD' });
      });
    });
  });
});
