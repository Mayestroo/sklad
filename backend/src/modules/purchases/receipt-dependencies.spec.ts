import {
  findReceiptBatchDependencies,
  formatReceiptUsedErrorMessage,
} from './receipt-dependencies';

describe('receipt-dependencies', () => {
  const tenantId = 'tenant-1';
  const receiptId = 'rec-1';

  it('returns empty dependencies when no batch was consumed', async () => {
    const db = {
      productBatch: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'b-1',
            productId: 'p-1',
            initialQty: 100,
            remainingQty: 100,
            product: { name: { uz: 'Qora mama', ru: 'Чёрная мама' } },
          },
        ]),
      },
      batchConsumption: { findMany: jest.fn() },
      productionMaterialBatch: { findMany: jest.fn() },
    };

    const deps = await findReceiptBatchDependencies(
      db as never,
      tenantId,
      receiptId,
    );
    expect(deps).toEqual({
      hasUsedBatches: false,
      usedItems: [],
      consumers: [],
    });
    expect(db.batchConsumption.findMany).not.toHaveBeenCalled();
    expect(db.productionMaterialBatch.findMany).not.toHaveBeenCalled();
  });

  it('groups sales, production, transfer, and inventory consumers and formats localized error messages', async () => {
    const db = {
      productBatch: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'b-1',
            productId: 'p-1',
            initialQty: 100,
            remainingQty: 40,
            product: {
              name: { uz: '10*10*30 qora mama', ru: '10*10*30 чёрная мама' },
            },
          },
          {
            id: 'b-2',
            productId: 'p-1',
            initialQty: 50,
            remainingQty: 30,
            product: {
              name: { uz: '10*10*30 qora mama', ru: '10*10*30 чёрная мама' },
            },
          },
        ]),
      },
      batchConsumption: {
        findMany: jest.fn().mockResolvedValue([
          {
            batchId: 'b-1',
            quantity: 25,
            salesInvoiceItem: {
              invoice: {
                id: 'inv-1',
                invoiceNumber: 'INV-2026-0010',
                invoiceDate: new Date('2026-12-05T00:00:00.000Z'),
                status: 'POSTED',
              },
            },
            purchaseReturnItem: null,
            inventoryDocumentItem: null,
            stockTransferItem: null,
          },
          {
            batchId: 'b-2',
            quantity: 10,
            salesInvoiceItem: {
              invoice: {
                id: 'inv-1',
                invoiceNumber: 'INV-2026-0010',
                invoiceDate: new Date('2026-12-05T00:00:00.000Z'),
                status: 'POSTED',
              },
            },
            purchaseReturnItem: null,
            inventoryDocumentItem: null,
            stockTransferItem: null,
          },
          {
            batchId: 'b-1',
            quantity: 15,
            salesInvoiceItem: null,
            purchaseReturnItem: null,
            inventoryDocumentItem: null,
            stockTransferItem: {
              transfer: {
                id: 'tr-1',
                transferNumber: 'TR-2026-0002',
                transferDate: new Date('2026-12-06T00:00:00.000Z'),
                status: 'RECEIVED',
              },
            },
          },
          {
            batchId: 'b-2',
            quantity: 10,
            salesInvoiceItem: null,
            purchaseReturnItem: null,
            inventoryDocumentItem: {
              document: {
                id: 'doc-1',
                docNumber: 'OUT-2026-0001',
                docDate: new Date('2026-12-07T00:00:00.000Z'),
                docType: 'OUTBOUND',
                docStatus: 'POSTED',
              },
            },
            stockTransferItem: null,
          },
        ]),
      },
      productionMaterialBatch: {
        findMany: jest.fn().mockResolvedValue([
          {
            batchId: 'b-1',
            quantity: 20,
            line: {
              productionDocument: {
                id: 'pr-1',
                docNumber: 'PR-2026-0004',
                docDate: new Date('2026-12-08T00:00:00.000Z'),
                status: 'COMPLETED',
              },
            },
          },
        ]),
      },
    };

    const deps = await findReceiptBatchDependencies(
      db as never,
      tenantId,
      receiptId,
    );

    expect(deps.hasUsedBatches).toBe(true);
    expect(deps.usedItems).toEqual([
      {
        productId: 'p-1',
        productName: { uz: '10*10*30 qora mama', ru: '10*10*30 чёрная мама' },
        usedQuantity: 80,
      },
    ]);
    expect(deps.consumers).toHaveLength(4);
    expect(
      deps.consumers.find((c) => c.type === 'SALES_INVOICE'),
    ).toMatchObject({
      documentId: 'inv-1',
      documentNumber: 'INV-2026-0010',
      quantity: 35,
      href: '/sales/inv-1',
    });
    expect(deps.consumers.find((c) => c.type === 'PRODUCTION')).toMatchObject({
      documentId: 'pr-1',
      documentNumber: 'PR-2026-0004',
      quantity: 20,
    });

    const uzMsg = formatReceiptUsedErrorMessage(deps, 'uz');
    expect(uzMsg).toContain('allaqachon ishlatilgan');
    expect(uzMsg).toContain('Sotuv INV-2026-0010 (35)');
    expect(uzMsg).toContain("Ko'chirish TR-2026-0002 (15)");
    expect(uzMsg).toContain('Ombor chiqimi OUT-2026-0001 (10)');
    expect(uzMsg).toContain('Ishlab chiqarish PR-2026-0004 (20)');
    expect(uzMsg).not.toContain('Нельзя отменить');

    const ruMsg = formatReceiptUsedErrorMessage(deps, 'ru');
    expect(ruMsg).toContain('Нельзя отменить закупку');
    expect(ruMsg).toContain('Продажа INV-2026-0010 (35)');
    expect(ruMsg).toContain('Перемещение TR-2026-0002 (15)');
    expect(ruMsg).toContain('Складское списание OUT-2026-0001 (10)');
    expect(ruMsg).toContain('Производство PR-2026-0004 (20)');
    expect(ruMsg).not.toContain('Xaridni bekor qilib');
  });
});
