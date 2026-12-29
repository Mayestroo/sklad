import { BadRequestException } from '@nestjs/common';
import { InventoryDocumentsService } from './inventory-documents.service';
import type { PrismaService } from '../../../common/prisma';
import type { AuditService } from '../../audit/audit.service';
import type { JournalService } from '../../accounting/journal/journal.service';

describe('InventoryDocumentsService.cancelDocument', () => {
  const tenantId = 'tenant-1';
  const userId = 'user-1';

  const makeService = () => {
    const tx = {
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn().mockResolvedValue(1),
      inventoryDocument: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      productBatch: {
        findMany: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      batchConsumption: {
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      stockLevel: {
        findUnique: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
      },
      accountingPeriod: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
    };
    const audit = { logAction: jest.fn().mockResolvedValue(undefined) };
    const journal = {
      reverseEntriesForSource: jest.fn().mockResolvedValue(undefined),
    };
    const service = new InventoryDocumentsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      journal as unknown as JournalService,
    );
    return { service, tx, audit, journal };
  };

  it('cancels an OUTBOUND document by restoring consumed batches and stock', async () => {
    const { service, tx, journal } = makeService();
    tx.$queryRaw.mockResolvedValue([{ doc_status: 'POSTED' }]);
    tx.inventoryDocument.findFirst.mockResolvedValue({
      id: 'doc-1',
      tenantId,
      docNumber: 'OUT-2026-0001',
      docType: 'OUTBOUND',
      docStatus: 'POSTED',
      docDate: new Date('2026-12-05T00:00:00.000Z'),
      warehouseId: 'wh-1',
      items: [
        {
          id: 'li-1',
          productId: 'p-1',
          quantity: 5,
          product: { name: { uz: 'P1' } },
        },
      ],
    });
    tx.productBatch.findMany.mockResolvedValue([]);
    tx.batchConsumption.findMany.mockResolvedValue([
      { id: 'bc-1', batchId: 'b-1', quantity: 5 },
    ]);
    tx.productBatch.update.mockResolvedValue({});
    tx.batchConsumption.deleteMany.mockResolvedValue({ count: 1 });
    tx.stockLevel.upsert.mockResolvedValue({});
    tx.inventoryDocument.update.mockResolvedValue({
      id: 'doc-1',
      docNumber: 'OUT-2026-0001',
      docStatus: 'CANCELLED',
    });

    const res = await service.cancelDocument(tenantId, 'doc-1', userId, 'uz');
    expect(res.docStatus).toBe('CANCELLED');
    expect(tx.productBatch.update).toHaveBeenCalledWith({
      where: { tenantId, id: 'b-1' },
      data: { remainingQty: { increment: 5 } },
    });
    expect(tx.stockLevel.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { quantity: { increment: 5 } },
      }),
    );
    expect(journal.reverseEntriesForSource).toHaveBeenCalledWith(
      tx,
      tenantId,
      'InventoryDocument',
      'doc-1',
      'cancel',
    );
  });

  it('refuses to cancel an INBOUND document when its created batch was consumed', async () => {
    const { service, tx } = makeService();
    tx.$queryRaw.mockResolvedValue([{ doc_status: 'POSTED' }]);
    tx.inventoryDocument.findFirst.mockResolvedValue({
      id: 'doc-2',
      tenantId,
      docNumber: 'IN-2026-0001',
      docType: 'INBOUND',
      docStatus: 'POSTED',
      docDate: new Date('2026-12-05T00:00:00.000Z'),
      warehouseId: 'wh-1',
      items: [
        {
          id: 'li-2',
          productId: 'p-1',
          quantity: 10,
          product: { name: { uz: 'P1' } },
        },
      ],
    });
    tx.productBatch.findMany.mockResolvedValue([
      {
        id: 'b-in',
        productId: 'p-1',
        initialQty: 10,
        remainingQty: 3,
        product: { name: { uz: 'P1' } },
      },
    ]);

    await expect(
      service.cancelDocument(tenantId, 'doc-2', userId, 'uz'),
    ).rejects.toThrow(BadRequestException);
    expect(tx.productBatch.deleteMany).not.toHaveBeenCalled();
    expect(tx.inventoryDocument.update).not.toHaveBeenCalled();
  });
});
