import * as ExcelJS from 'exceljs';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { PurchaseImportAccessGuard } from './purchase-import-access.guard';
import {
  extractRowsFromMatrix,
  parsePurchaseImportFile,
} from './purchase-import-parser';
import {
  PurchaseImportMatcherService,
  type CatalogProductIndexItem,
  type MatcherContext,
} from './purchase-import-matcher.service';
import { PurchaseImportService } from './purchase-import.service';
import {
  buildProductDisplayName,
  guessColumnMapping,
  normalizeForMatch,
} from '../../../../../shared/purchases/import-normalizer';

function makeExecContext(
  roles: string[],
  permissions: string[],
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        user: { roles, permissions },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('PurchaseImportAccessGuard (TZ §14, Test P)', () => {
  const guard = new PurchaseImportAccessGuard();

  it('allows admin, accountant, and warehouse_manager with inventory:create', () => {
    expect(guard.canActivate(makeExecContext(['company_admin'], []))).toBe(
      true,
    );
    expect(guard.canActivate(makeExecContext(['super_admin'], []))).toBe(true);
    expect(
      guard.canActivate(makeExecContext(['accountant'], ['inventory:view'])),
    ).toBe(true);
    expect(
      guard.canActivate(
        makeExecContext(['warehouse_manager'], ['inventory:create']),
      ),
    ).toBe(true);
  });

  it('rejects salesperson, cashier, and viewer (Test P)', () => {
    expect(() =>
      guard.canActivate(
        makeExecContext(['salesperson'], ['sales:create', 'inventory:view']),
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(makeExecContext(['cashier'], ['finance:create'])),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(makeExecContext(['viewer'], ['inventory:view'])),
    ).toThrow(ForbiddenException);
  });
});

describe('Purchase import end-to-end flow scenarios (Tests A, G, H, I, K, L, O)', () => {
  it('parses a realistic 20-row Grilyato Excel workbook cleanly (Test A)', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Накладная');
    ws.addRow([
      'Поставщик: ООО Грильято Плюс, Накладная № GR-42 от 19.12.2026',
    ]);
    ws.addRow([]);
    ws.addRow([
      'Артикул',
      'Наименование',
      'Цвет',
      'Размер',
      'Тип',
      'Кол-во',
      'Ед. изм.',
      'Цена',
      'Сумма',
    ]);
    for (let i = 1; i <= 20; i++) {
      ws.addRow([
        `GR-${i}`,
        'Грильято',
        i % 2 === 0 ? 'чёрный' : 'белый',
        i % 3 === 0 ? '10*10*40' : '10x10x40',
        i % 2 === 0 ? 'мама' : 'папа',
        10 + i,
        'dona',
        15000,
        (10 + i) * 15000,
      ]);
    }
    ws.addRow(['Итого', '', '', '', '', 410, '', '', 6150000]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await parsePurchaseImportFile(buf, 'grilyato_20.xlsx');
    expect(parsed.supplierDocNumber).toBe('GR-42');
    expect(parsed.supplierDocDate).toBe('2026-12-19');

    const extracted = extractRowsFromMatrix(
      parsed.rows,
      parsed.suggestedHeaderRow,
    );
    expect(extracted.dataRows.length).toBe(20);
    expect(extracted.fileTotalAmount).toBe(6150000);

    const colMap = guessColumnMapping(extracted.headers);
    expect(colMap['1']).toBe('name');
    expect(colMap['2']).toBe('color');
    expect(colMap['3']).toBe('size');
    expect(colMap['4']).toBe('variant');

    const built = buildProductDisplayName({
      name: extracted.dataRows[1].cells[1],
      color: extracted.dataRows[1].cells[2],
      size: extracted.dataRows[1].cells[3],
      variant: extracted.dataRows[1].cells[4],
    });
    expect(built).toBe('Грильято, чёрный, 10×10×40, мама');
  });

  it('splits mixed UZS and USD rows into separate sessions (Test G)', async () => {
    const createdSessions: Array<Record<string, unknown>> = [];
    const createdRows: Array<Record<string, unknown>> = [];
    const fakeTx = {
      purchaseImportSession: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          const rec = { id: `sess-${createdSessions.length + 1}`, ...data };
          createdSessions.push(rec);
          return Promise.resolve(rec);
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      purchaseImportRow: {
        createMany: jest.fn(
          ({ data }: { data: Array<Record<string, unknown>> }) => {
            createdRows.push(...data);
            return Promise.resolve({ count: data.length });
          },
        ),
      },
    };
    const fakePrisma = {
      purchaseImportSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'orig-1',
          tenantId: 't-1',
          userId: 'u-1',
          supplierId: 'sup-1',
          warehouseId: 'wh-1',
          templateId: null,
          fileName: 'mixed.xlsx',
          fileHash: 'abc123',
          fileMime:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          fileSize: 100,
          fileData: Buffer.from('x'),
          sheets: ['Sheet1'],
          sheetName: 'Sheet1',
          headerRow: 1,
          headers: ['Name', 'Qty', 'Price', 'Currency'],
          sampleRows: [],
          columnMap: {},
          nameTemplate: ['name'],
          extraLabels: {},
          settings: {},
          supplierDocNumber: null,
          supplierDocDate: null,
          rows: [
            {
              rowNo: 2,
              rawJson: {},
              parsedJson: { currency: 'UZS', quantity: 5, unitPrice: 10000 },
              displayName: 'Item UZS',
              normalizedName: 'item uzs',
              matchStatus: 'NEW',
              productId: null,
              candidates: [],
              errors: [],
              warnings: [],
              excluded: false,
            },
            {
              rowNo: 3,
              rawJson: {},
              parsedJson: { currency: 'USD', quantity: 2, unitPrice: 100 },
              displayName: 'Item USD',
              normalizedName: 'item usd',
              matchStatus: 'NEW',
              productId: null,
              candidates: [],
              errors: [],
              warnings: [],
              excluded: false,
            },
          ],
        }),
      },
      $transaction: jest.fn((fn: (tx: typeof fakeTx) => unknown) => fn(fakeTx)),
    };

    const service = new PurchaseImportService(
      fakePrisma as never,
      {} as never,
      {} as never,
      {} as never,
      { invalidate: jest.fn() } as never,
    );

    const res = await service.splitByCurrency('t-1', 'orig-1', 'u-1');
    expect(res.sessions).toHaveLength(2);
    expect(res.sessions.map((s) => s.currency).sort()).toEqual(['USD', 'UZS']);
    expect(fakeTx.purchaseImportSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    );
  });

  it('throws ConflictException on duplicate file hash unless allowDuplicate is set (Test H)', async () => {
    const fakeTx = {
      purchaseImportSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sess-1',
          fileHash: 'dup-hash',
          status: 'READY',
          rows: [],
        }),
      },
      purchaseReceipt: {
        findFirst: jest.fn().mockResolvedValue({
          docNumber: 'PR-0012',
          docDate: new Date('2026-12-18'),
        }),
      },
    };
    const fakePrisma: Record<string, unknown> = {
      counterparty: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sup-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'sup-1' }]),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'wh-1' }]),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      $transaction: jest.fn((fn: (tx: typeof fakeTx) => unknown) => fn(fakeTx)),
    };

    const service = new PurchaseImportService(
      fakePrisma as never,
      {} as never,
      {} as never,
      {} as never,
      { invalidate: jest.fn() } as never,
    );

    await expect(
      service.confirmImport('t-1', 'u-1', ['company_admin'], 'sess-1', {
        supplierId: 'sup-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('applies saved supplier template automatically on second upload (Test I)', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['Preamble']);
    ws.addRow(['ColA', 'ColB', 'ColC']);
    ws.addRow(['Грильято', '5', '10000']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const createdArgs: Array<Record<string, unknown>> = [];
    const fakePrisma: Record<string, unknown> = {
      counterparty: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sup-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'sup-1' }]),
      },
      purchaseImportTemplate: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tpl-1',
          headerRow: 2,
          sheetName: 'Sheet1',
          columnMap: { '0': 'name', '1': 'quantity', '2': 'unitPrice' },
          nameTemplate: ['name'],
          extraLabels: {},
          currency: 'UZS',
          vatIncluded: false,
          defaultUnit: 'piece',
          defaultProductType: 'PRODUCT',
          categoryId: null,
          synonyms: null,
        }),
      },
      purchaseImportSession: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          createdArgs.push(data);
          return Promise.resolve({ id: 'sess-new', ...data });
        }),
        findFirst: jest.fn().mockImplementation(() =>
          Promise.resolve({
            id: 'sess-new',
            status: 'READY',
            progress: 100,
            fileName: 'second.xlsx',
            fileHash: 'h',
            fileSize: buf.length,
            sheets: ['Sheet1'],
            sheetName: 'Sheet1',
            headerRow: 2,
            headers: ['ColA', 'ColB', 'ColC'],
            sampleRows: [],
            columnMap: { '0': 'name', '1': 'quantity', '2': 'unitPrice' },
            nameTemplate: ['name'],
            extraLabels: {},
            settings: { currency: 'UZS' },
            supplierId: 'sup-1',
            warehouseId: null,
            templateId: 'tpl-1',
            supplierDocNumber: null,
            supplierDocDate: null,
            fileTotalAmount: null,
            detectedCurrencies: ['UZS'],
            totalRows: 1,
            matchedCount: 0,
            newCount: 1,
            ambiguousCount: 0,
            errorCount: 0,
            excludedCount: 0,
            receiptId: null,
          }),
        ),
        update: jest.fn().mockResolvedValue({}),
      },
      purchaseImportRow: {
        deleteMany: jest.fn().mockResolvedValue({}),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      purchaseReceipt: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      $transaction: jest.fn((fn: (tx: unknown) => unknown): unknown =>
        fn(fakePrisma),
      ),
    };

    const fakeMatcher = {
      buildContext: jest.fn().mockResolvedValue({}),
      matchRows: jest.fn().mockReturnValue([
        {
          rowNo: 3,
          rawJson: {},
          parsedJson: { currency: 'UZS', quantity: 5, unitPrice: 10000 },
          displayName: 'Грильято',
          normalizedName: 'grilyato',
          matchStatus: 'NEW',
          productId: null,
          candidates: [],
          errors: [],
          warnings: [],
          excluded: false,
        },
      ]),
    };

    const service = new PurchaseImportService(
      fakePrisma as never,
      fakeMatcher as never,
      {} as never,
      {} as never,
      { invalidate: jest.fn() } as never,
    );

    const summary = await service.uploadAndCreateSession(
      't-1',
      'u-1',
      ['company_admin'],
      {
        originalname: 'second.xlsx',
        mimetype:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: buf,
        size: buf.length,
      } as Express.Multer.File,
      { supplierId: 'sup-1' },
    );

    expect(summary.templateId).toBe('tpl-1');
    expect(createdArgs[0].headerRow).toBe(2);
    expect(createdArgs[0].templateId).toBe('tpl-1');
  });

  it('persists paymentStatus, updates stock/batch/debt/journal, invalidates cache, and emits events (Test L)', async () => {
    const settlementCalls: unknown[] = [];
    const journalCalls: unknown[] = [];
    const stockCreates: unknown[] = [];
    const batchCreates: unknown[] = [];
    const cacheInvalidate = jest.fn();

    const fakeTx = {
      purchaseImportSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sess-l',
          fileName: 'ok.xlsx',
          fileHash: 'hash-l',
          fileMime:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          fileSize: 50,
          fileData: Buffer.from('excel'),
          status: 'READY',
          extraLabels: {},
          settings: {},
          supplierDocNumber: 'DOC-9',
          supplierDocDate: null,
          templateId: null,
          headerRow: 1,
          sheetName: 'Sheet1',
          columnMap: {},
          nameTemplate: ['name'],
          rows: [
            {
              rowNo: 2,
              displayName: 'New Item',
              normalizedName: 'new item',
              matchStatus: 'NEW',
              productId: null,
              excluded: false,
              parsedJson: {
                quantity: 10,
                unitPrice: 5000,
                currency: 'UZS',
                unit: 'piece',
                productType: 'PRODUCT',
              },
            },
          ],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      purchaseReceipt: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({
            id: 'rcpt-1',
            ...data,
            items: [
              {
                id: 'item-1',
                productId: 'prod-new',
                quantity: 10,
                unitPrice: 5000,
                landedCost: 5000,
              },
            ],
          }),
        ),
      },
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $executeRaw: jest.fn().mockResolvedValue(0),
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'prod-new',
          sku: 'IMP-1',
          name: { uz: 'New Item', ru: 'New Item' },
          supplierCode: null,
          unitOfMeasure: 'piece',
          type: 'PRODUCT',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      supplierProductCode: { upsert: jest.fn().mockResolvedValue({}) },
      documentSequence: {
        upsert: jest.fn().mockResolvedValue({ lastValue: 1 }),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ last_value: 1 }]),
      counterparty: { findFirst: jest.fn().mockResolvedValue({ name: 'Sup' }) },
      purchaseImportFile: { create: jest.fn().mockResolvedValue({}) },
      stockLevel: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }: { data: unknown }) => {
          stockCreates.push(data);
          return Promise.resolve({ id: 'sl-1' });
        }),
      },
      productBatch: {
        create: jest.fn(({ data }: { data: unknown }) => {
          batchCreates.push(data);
          return Promise.resolve({ id: 'b-1' });
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      productionRecipe: { findMany: jest.fn().mockResolvedValue([]) },
      company: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      account: {
        findFirst: jest.fn(({ where }: { where: { code: string } }) =>
          Promise.resolve({ id: `acc-${where.code}`, code: where.code }),
        ),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };

    const fakePrisma: Record<string, unknown> = {
      counterparty: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sup-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'sup-1' }]),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'wh-1' }]),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      $transaction: jest.fn((fn: (tx: typeof fakeTx) => unknown) => fn(fakeTx)),
    };

    const service = new PurchaseImportService(
      fakePrisma as never,
      {} as never,
      {
        recordMovement: jest.fn((_tx, payload) => {
          settlementCalls.push(payload);
          return Promise.resolve({});
        }),
      } as never,
      {
        createJournalEntry: jest.fn((_tid, payload) => {
          journalCalls.push(payload);
          return Promise.resolve({});
        }),
      } as never,
      { invalidate: cacheInvalidate } as never,
    );

    const emittedTypes: string[] = [];
    service.events.on('purchase.received', () =>
      emittedTypes.push('purchase.received'),
    );
    service.events.on('stock.changed', () =>
      emittedTypes.push('stock.changed'),
    );
    service.events.on('entry.created', () =>
      emittedTypes.push('entry.created'),
    );

    const res = await service.confirmImport(
      't-1',
      'u-1',
      ['company_admin'],
      'sess-l',
      {
        supplierId: 'sup-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
        paymentStatus: 'PARTIALLY_PAID',
      },
    );

    expect(res.savedRows).toBe(1);
    expect(res.createdProductsCount).toBe(1);
    expect(stockCreates).toHaveLength(1);
    expect(batchCreates).toHaveLength(1);
    expect(settlementCalls).toHaveLength(1);
    expect(journalCalls).toHaveLength(1);
    expect(fakeTx.purchaseImportFile.create).toHaveBeenCalledTimes(1);
    expect(fakeTx.purchaseReceipt.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ paymentStatus: 'PARTIALLY_PAID' }),
      }),
    );
    expect(cacheInvalidate).toHaveBeenCalledWith('t-1');
    expect(emittedTypes).toEqual([
      'purchase.received',
      'stock.changed',
      'entry.created',
    ]);
  });

  it('propagates transaction errors cleanly so nothing is partially saved (Test K)', async () => {
    const fakeTx = {
      purchaseImportSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sess-k',
          fileHash: 'hash-k',
          status: 'READY',
          extraLabels: {},
          settings: {},
          rows: [
            {
              rowNo: 2,
              displayName: 'Item',
              normalizedName: 'item',
              matchStatus: 'NEW',
              productId: null,
              excluded: false,
              parsedJson: { quantity: 1, unitPrice: 100, currency: 'UZS' },
            },
          ],
        }),
      },
      purchaseReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $executeRaw: jest.fn().mockResolvedValue(0),
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(new Error('DB write failure')),
      },
    };
    const fakePrisma: Record<string, unknown> = {
      counterparty: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sup-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'sup-1' }]),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'wh-1' }]),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      $transaction: jest.fn((fn: (tx: typeof fakeTx) => unknown) => fn(fakeTx)),
    };
    const cacheInvalidate = jest.fn();
    const service = new PurchaseImportService(
      fakePrisma as never,
      {} as never,
      {} as never,
      {} as never,
      { invalidate: cacheInvalidate } as never,
    );

    await expect(
      service.confirmImport('t-1', 'u-1', ['company_admin'], 'sess-k', {
        supplierId: 'sup-1',
        warehouseId: 'wh-1',
        currency: 'UZS',
      }),
    ).rejects.toThrow('DB write failure');
    expect(cacheInvalidate).not.toHaveBeenCalled();
  });

  it('matches 5,000 rows against a 500-product indexed catalog quickly (Test O)', () => {
    const matcher = new PurchaseImportMatcherService({} as never);
    const catalog: CatalogProductIndexItem[] = [];
    const byBarcode = new Map<string, CatalogProductIndexItem>();
    const bySupplierCode = new Map<string, CatalogProductIndexItem>();
    const byNormalizedName = new Map<string, CatalogProductIndexItem>();
    const tokenIndex = new Map<string, CatalogProductIndexItem[]>();
    const trigramIndex = new Map<string, CatalogProductIndexItem[]>();

    for (let i = 0; i < 500; i++) {
      const name = `Грильято профиль ${i % 2 === 0 ? 'чёрный' : 'белый'} 10×10×${20 + (i % 50)}`;
      const norm = normalizeForMatch(name);
      const item: CatalogProductIndexItem = {
        id: `p-${i}`,
        sku: `SKU-${i}`,
        barcode: `478000${String(i).padStart(5, '0')}`,
        supplierCode: `SC-${i}`,
        nameUz: name,
        nameRu: name,
        nameRaw: name,
        normalizedNames: [norm],
        unitOfMeasure: 'piece',
        type: 'PRODUCT',
        categoryId: null,
        lastPurchasePrice: 10000,
        lastPurchaseCurrency: 'UZS',
      };
      catalog.push(item);
      byBarcode.set(item.barcode!, item);
      bySupplierCode.set(item.supplierCode!.toLowerCase(), item);
      byNormalizedName.set(norm, item);
      for (const tok of norm.split(' ')) {
        if (tok.length < 2) continue;
        const list = tokenIndex.get(tok) ?? [];
        list.push(item);
        tokenIndex.set(tok, list);
      }
    }

    const ctx: MatcherContext = {
      catalog,
      byBarcode,
      bySupplierCode,
      byNormalizedName,
      tokenIndex,
      trigramIndex,
      categoryByName: new Map(),
      synonyms: null,
      canCreateProducts: true,
      defaultUnit: 'piece',
      defaultProductType: 'PRODUCT',
      defaultCategoryId: null,
      defaultCurrency: 'UZS',
      priceSource: 'unitPrice',
      priceVarianceThresholdPercent: 20,
    };

    const rows = Array.from({ length: 5000 }, (_, i) => ({
      rowNo: i + 2,
      cells: [
        `478000${String(i % 500).padStart(5, '0')}`,
        `Грильято профиль`,
        '10',
        '10000',
      ],
    }));

    const start = Date.now();
    const matched = matcher.matchRows(
      rows,
      ['barcode', 'name', 'qty', 'price'],
      { '0': 'barcode', '1': 'name', '2': 'quantity', '3': 'unitPrice' },
      ['name'],
      ctx,
    );
    const elapsedMs = Date.now() - start;

    expect(matched).toHaveLength(5000);
    expect(matched.every((r) => r.matchStatus === 'MATCHED')).toBe(true);
    expect(elapsedMs).toBeLessThan(3000);
  });
});
