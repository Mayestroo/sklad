import { BadRequestException } from '@nestjs/common';
import { StockTransfersService } from './stock-transfers.service';
import type { PrismaService } from '../../../common/prisma';
import type { AuditService } from '../../audit/audit.service';
import type { JournalService } from '../../accounting/journal/journal.service';

describe('StockTransfersService.cancelTransfer', () => {
  const tenantId = 'tenant-1';
  const userId = 'user-1';

  const makeService = () => {
    const tx = {
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn().mockResolvedValue(1),
      stockTransfer: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      batchConsumption: {
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      productBatch: {
        findMany: jest.fn(),
        update: jest.fn(),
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
    const service = new StockTransfersService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      journal as unknown as JournalService,
    );
    return { service, tx, audit, journal };
  };

  it('cancels an IN_TRANSIT transfer, restores source batches/stock, and reverses journal entries', async () => {
    const { service, tx, journal, audit } = makeService();
    tx.$queryRaw.mockResolvedValue([{ status: 'IN_TRANSIT' }]);
    tx.stockTransfer.findFirst.mockResolvedValue({
      id: 'tr-1',
      tenantId,
      transferNumber: 'TR-2026-0001',
      transferDate: new Date('2026-12-05T00:00:00.000Z'),
      receivedAt: null,
      status: 'IN_TRANSIT',
      sourceWarehouseId: 'wh-src',
      targetWarehouseId: 'wh-dst',
      items: [
        {
          id: 'item-1',
          productId: 'p-1',
          quantity: 10,
          product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
        },
      ],
    });
    tx.batchConsumption.findMany.mockResolvedValue([
      { id: 'bc-1', batchId: 'b-src', quantity: 10 },
    ]);
    tx.productBatch.update.mockResolvedValue({});
    tx.batchConsumption.deleteMany.mockResolvedValue({ count: 1 });
    tx.stockLevel.upsert.mockResolvedValue({});
    tx.stockTransfer.update.mockResolvedValue({
      id: 'tr-1',
      transferNumber: 'TR-2026-0001',
      status: 'CANCELLED',
    });

    const res = await service.cancelTransfer(tenantId, 'tr-1', userId, 'uz');
    expect(res.status).toBe('CANCELLED');
    expect(tx.productBatch.update).toHaveBeenCalledWith({
      where: { tenantId, id: 'b-src' },
      data: { remainingQty: { increment: 10 } },
    });
    expect(tx.batchConsumption.deleteMany).toHaveBeenCalledWith({
      where: { tenantId, stockTransferItemId: 'item-1' },
    });
    expect(tx.stockLevel.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { quantity: { increment: 10 } },
      }),
    );
    expect(journal.reverseEntriesForSource).toHaveBeenCalledWith(
      tx,
      tenantId,
      'StockTransfer',
      'tr-1',
      'cancel',
    );
    expect(audit.logAction).toHaveBeenCalledTimes(1);
  });

  it('refuses to cancel a RECEIVED transfer when target batch was already consumed', async () => {
    const { service, tx } = makeService();
    tx.$queryRaw.mockResolvedValue([{ status: 'RECEIVED' }]);
    tx.stockTransfer.findFirst.mockResolvedValue({
      id: 'tr-2',
      tenantId,
      transferNumber: 'TR-2026-0002',
      transferDate: new Date('2026-12-05T00:00:00.000Z'),
      receivedAt: new Date('2026-12-06T00:00:00.000Z'),
      status: 'RECEIVED',
      sourceWarehouseId: 'wh-src',
      targetWarehouseId: 'wh-dst',
      items: [
        {
          id: 'item-2',
          productId: 'p-1',
          quantity: 10,
          product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
        },
      ],
    });
    tx.batchConsumption.findMany.mockResolvedValue([
      { id: 'bc-2', batchId: 'b-src', quantity: 10 },
    ]);
    tx.productBatch.findMany.mockResolvedValue([
      {
        id: 'b-dst',
        productId: 'p-1',
        initialQty: 10,
        remainingQty: 4,
        product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
      },
    ]);

    await expect(
      service.cancelTransfer(tenantId, 'tr-2', userId, 'uz'),
    ).rejects.toThrow(BadRequestException);
    expect(tx.productBatch.deleteMany).not.toHaveBeenCalled();
    expect(tx.stockTransfer.update).not.toHaveBeenCalled();
  });

  it('cancels a RECEIVED transfer when target batch is untouched', async () => {
    const { service, tx, journal } = makeService();
    tx.$queryRaw.mockResolvedValue([{ status: 'RECEIVED' }]);
    tx.stockTransfer.findFirst.mockResolvedValue({
      id: 'tr-3',
      tenantId,
      transferNumber: 'TR-2026-0003',
      transferDate: new Date('2026-12-05T00:00:00.000Z'),
      receivedAt: new Date('2026-12-06T00:00:00.000Z'),
      status: 'RECEIVED',
      sourceWarehouseId: 'wh-src',
      targetWarehouseId: 'wh-dst',
      items: [
        {
          id: 'item-3',
          productId: 'p-1',
          quantity: 10,
          product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
        },
      ],
    });
    tx.batchConsumption.findMany.mockResolvedValue([
      { id: 'bc-3', batchId: 'b-src', quantity: 10 },
    ]);
    tx.productBatch.findMany.mockResolvedValue([
      {
        id: 'b-dst',
        productId: 'p-1',
        initialQty: 10,
        remainingQty: 10,
        product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
      },
    ]);
    tx.stockLevel.findUnique.mockResolvedValue({ id: 'sl-dst', quantity: 12 });
    tx.stockLevel.update.mockResolvedValue({});
    tx.productBatch.deleteMany.mockResolvedValue({ count: 1 });
    tx.productBatch.update.mockResolvedValue({});
    tx.batchConsumption.deleteMany.mockResolvedValue({ count: 1 });
    tx.stockLevel.upsert.mockResolvedValue({});
    tx.stockTransfer.update.mockResolvedValue({
      id: 'tr-3',
      transferNumber: 'TR-2026-0003',
      status: 'CANCELLED',
    });

    const res = await service.cancelTransfer(tenantId, 'tr-3', userId, 'uz');
    expect(res.status).toBe('CANCELLED');
    expect(tx.productBatch.deleteMany).toHaveBeenCalledWith({
      where: { tenantId, id: { in: ['b-dst'] } },
    });
    expect(tx.stockLevel.update).toHaveBeenCalledWith({
      where: { tenantId, id: 'sl-dst' },
      data: { quantity: 2 },
    });
    expect(journal.reverseEntriesForSource).toHaveBeenCalledTimes(1);
  });
});
