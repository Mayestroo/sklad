import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InventoryDocumentsService } from './documents/inventory-documents.service';
import { StockTransfersService } from './transfers/stock-transfers.service';

jest.mock('../../common/sequences/document-sequence');
jest.mock('../../common/prisma/assert-tenant-owned');
jest.mock('../../common/accounting-period/period-lock');

/** Endpoints the mobile app relies on: transfer card, list filters, stocktake with a counted 0. */
describe('StockTransfersService list and card', () => {
  const prisma = {
    stockTransfer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
    },
  };
  const service = new StockTransfersService(
    prisma as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('lists the tenant’s transfers, filtered by status and number/comment search', async () => {
    await service.findAllByTenant('tenant-1', {
      status: 'IN_TRANSIT',
      search: ' tr-00 ',
    });
    const { where } = prisma.stockTransfer.findMany.mock.calls[0][0];
    expect(where).toEqual({
      tenantId: 'tenant-1',
      status: 'IN_TRANSIT',
      OR: [
        { transferNumber: { contains: 'tr-00', mode: 'insensitive' } },
        { comment: { contains: 'tr-00', mode: 'insensitive' } },
      ],
    });
  });

  it('lists everything of the tenant without filters', async () => {
    await service.findAllByTenant('tenant-1');
    expect(prisma.stockTransfer.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
    });
  });

  it('reads one transfer within the tenant only', async () => {
    prisma.stockTransfer.findFirst.mockResolvedValueOnce({
      id: 'tr-1',
      items: [],
    });
    await expect(service.findById('tenant-1', 'tr-1')).resolves.toMatchObject({
      id: 'tr-1',
    });
    expect(prisma.stockTransfer.findFirst.mock.calls[0][0].where).toEqual({
      id: 'tr-1',
      tenantId: 'tenant-1',
    });

    prisma.stockTransfer.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.findById('tenant-1', 'tr-of-another-tenant'),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('InventoryDocumentsService quantities and filters', () => {
  const tx = {
    inventoryDocument: {
      create: jest.fn().mockResolvedValue({ id: 'doc-1' }),
      update: jest
        .fn()
        .mockResolvedValue({ id: 'doc-1', totalAmount: 0, items: [] }),
    },
    inventoryDocumentItem: {
      create: jest.fn().mockResolvedValue({ id: 'line-1' }),
      update: jest.fn().mockResolvedValue({}),
    },
    stockLevel: {
      findUnique: jest.fn().mockResolvedValue({ quantity: 3 }),
      upsert: jest.fn().mockResolvedValue({}),
    },
    productBatch: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'b-1',
          remainingQty: 3,
          landedCost: 100,
          purchasePrice: 100,
          createdAt: new Date('2026-01-01'),
        },
      ]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    batchConsumption: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }) },
    inventoryDocument: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { logAction: jest.fn().mockResolvedValue(undefined) };
  const journal = {
    autoPostInboundDoc: jest.fn().mockResolvedValue(undefined),
  };
  const service = new InventoryDocumentsService(
    prisma as never,
    audit as never,
    journal as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it.each(['INBOUND', 'OUTBOUND'] as const)(
    'refuses a %s line that moves nothing',
    async (docType) => {
      await expect(
        service.createAndPostDocument(
          'tenant-1',
          {
            warehouseId: 'wh-1',
            docType,
            items: [{ productId: 'p-1', quantity: 0, unitPrice: 100 }],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('accepts a stocktake that counted 0 and writes the whole book stock off', async () => {
    await service.createAndPostDocument(
      'tenant-1',
      {
        warehouseId: 'wh-1',
        docType: 'STOCKTAKING',
        items: [{ productId: 'p-1', quantity: 0, unitPrice: 0 }],
      },
      'user-1',
    );
    expect(tx.stockLevel.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { quantity: 0 } }),
    );
    expect(tx.batchConsumption.create).toHaveBeenCalled();
  });

  it('filters the list by type and warehouse within the tenant', async () => {
    await service.findAllByTenant('tenant-1', {
      type: 'STOCKTAKING',
      warehouseId: 'wh-1',
    });
    expect(prisma.inventoryDocument.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
      docType: 'STOCKTAKING',
      warehouseId: 'wh-1',
    });
  });
});
