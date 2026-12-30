import { Test, TestingModule } from '@nestjs/testing';
import { ProductsService, escapeLikePattern } from './products.service';
import { PrismaService } from '../../../common/prisma';
import { BadRequestException, ConflictException } from '@nestjs/common';

describe('ProductsService', () => {
  let service: ProductsService;

  const mockPrisma = {
    product: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    company: { findUnique: jest.fn() },
    stockLevel: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    productPrice: {
      deleteMany: jest.fn(),
    },
    purchaseReceiptItem: {
      count: jest.fn(),
    },
    salesInvoiceItem: {
      count: jest.fn(),
    },
    productBatch: {
      count: jest.fn(),
    },
    productionRecipe: { count: jest.fn().mockResolvedValue(0) },
    productionRecipeItem: { count: jest.fn().mockResolvedValue(0) },
    productionDocument: { count: jest.fn().mockResolvedValue(0) },
    productionMaterialLine: { count: jest.fn().mockResolvedValue(0) },
    productUnit: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(
      (callback: (tx: typeof mockPrisma) => unknown) => callback(mockPrisma),
    );
    for (const model of [
      mockPrisma.productionRecipe,
      mockPrisma.productionRecipeItem,
      mockPrisma.productionDocument,
      mockPrisma.productionMaterialLine,
    ]) {
      model.count.mockResolvedValue(0);
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('sale price currency', () => {
    it('persists an explicit supported currency instead of using the company default', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.company.findUnique.mockResolvedValue({
        settings: { sales: { defaultCurrency: 'USD' } },
      });
      mockPrisma.product.create.mockResolvedValue({
        id: 'p-1',
        salePriceCurrency: 'UZS',
      });

      await service.create('t-1', {
        name: { uz: 'Mahsulot', ru: 'Товар' },
        sku: 'SKU-1',
        salePrice: 125000,
        salePriceCurrency: 'UZS',
      });

      expect(mockPrisma.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            salePrice: 125000,
            salePriceCurrency: 'UZS',
          }),
        }),
      );
    });

    it('uses the tenant sales default for a new product when currency is omitted', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.company.findUnique.mockResolvedValue({
        settings: { sales: { defaultCurrency: 'USD' } },
      });
      mockPrisma.product.create.mockResolvedValue({
        id: 'p-1',
        salePriceCurrency: 'USD',
      });

      await service.create('t-1', {
        name: { uz: 'Mahsulot', ru: 'Товар' },
        sku: 'SKU-2',
        salePrice: 10,
      });

      expect(mockPrisma.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ salePriceCurrency: 'USD' }),
        }),
      );
    });

    it('rejects a nonzero new sale price when no supported currency can be resolved', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.company.findUnique.mockResolvedValue({
        settings: { sales: { defaultCurrency: 'EUR' } },
      });

      await expect(
        service.create('t-1', {
          name: { uz: 'Mahsulot', ru: 'Товар' },
          sku: 'SKU-3',
          salePrice: 10,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.product.create).not.toHaveBeenCalled();
    });

    it('preserves a saved currency when editing only the sale price', async () => {
      mockPrisma.product.findFirst.mockResolvedValue({
        id: 'p-1',
        tenantId: 't-1',
        sku: 'SKU-1',
        salePrice: 100,
        salePriceCurrency: 'USD',
        costPriceCurrency: 'UZS',
        costPrice: 0,
        costPriceExchangeRate: 1,
      });
      mockPrisma.product.update.mockResolvedValue({
        id: 'p-1',
        salePriceCurrency: 'USD',
      });

      await service.update('t-1', 'p-1', { salePrice: 125 });

      expect(mockPrisma.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            salePrice: 125,
            salePriceCurrency: 'USD',
          }),
        }),
      );
    });

    it('requires a currency before changing the price of an unresolved legacy product', async () => {
      mockPrisma.product.findFirst.mockResolvedValue({
        id: 'p-legacy',
        tenantId: 't-1',
        sku: 'SKU-OLD',
        salePrice: 100,
        salePriceCurrency: null,
      });

      await expect(
        service.update('t-1', 'p-legacy', { salePrice: 125 }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.product.update).not.toHaveBeenCalled();
    });
  });

  describe('cost price currency', () => {
    it('stores the manually selected currency and its UZS exchange rate', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.company.findUnique.mockResolvedValue({
        settings: { sales: { defaultCurrency: 'UZS' } },
      });
      mockPrisma.product.create.mockResolvedValue({ id: 'p-cost' });

      await service.create('t-1', {
        name: { uz: 'Xomashyo', ru: 'Сырье' },
        sku: 'COST-1',
        costPrice: 10,
        costPriceCurrency: 'USD',
        costPriceExchangeRate: 12500,
      });

      expect(mockPrisma.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            costPrice: 10,
            costPriceCurrency: 'USD',
            costPriceExchangeRate: 12500,
          }),
        }),
      );
    });

    it('requires a positive exchange rate for a nonzero USD cost price', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.product.create.mockResolvedValue({ id: 'p-cost' });

      await expect(
        service.create('t-1', {
          name: { uz: 'Xomashyo', ru: 'Сырье' },
          sku: 'COST-USD',
          costPrice: 10,
          costPriceCurrency: 'USD',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.product.create).not.toHaveBeenCalled();
    });

    it('rejects a nonzero cost price without a currency instead of assuming UZS', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.product.create.mockResolvedValue({ id: 'p-cost' });

      await expect(
        service.create('t-1', {
          name: { uz: 'Xomashyo', ru: 'Сырье' },
          sku: 'COST-NO-CCY',
          costPrice: 10,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.product.create).not.toHaveBeenCalled();
    });

    it('generates a SKU when the optional SKU field is omitted', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      mockPrisma.product.create.mockResolvedValue({ id: 'p-auto' });

      await service.create('t-1', {
        name: { uz: 'Mahsulot', ru: 'Товар' },
      });

      expect(mockPrisma.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            sku: expect.stringMatching(/^PRD-[A-F0-9]{8}$/),
          }),
        }),
      );
    });
  });

  describe('update', () => {
    it('should update product details successfully', async () => {
      const tenantId = 't-1';
      const id = 'p-1';
      mockPrisma.product.findFirst
        .mockResolvedValueOnce({
          id,
          tenantId,
          sku: 'OLD-SKU',
          salePrice: 0,
          salePriceCurrency: 'UZS',
          costPriceCurrency: 'UZS',
          costPrice: 0,
          costPriceExchangeRate: 1,
        })
        .mockResolvedValueOnce(null);
      mockPrisma.product.update.mockResolvedValue({
        id,
        tenantId,
        sku: 'NEW-SKU',
      });

      const result = await service.update(tenantId, id, {
        sku: 'NEW-SKU',
        salePrice: 50000,
      });
      expect(result.sku).toBe('NEW-SKU');
      expect(mockPrisma.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id, tenantId: 't-1' },
        }),
      );
    });

    it('should throw ConflictException if new SKU already exists on another product', async () => {
      const tenantId = 't-1';
      const id = 'p-1';
      mockPrisma.product.findFirst
        .mockResolvedValueOnce({
          id,
          tenantId,
          sku: 'OLD-SKU',
          salePrice: 0,
          salePriceCurrency: 'UZS',
          costPriceCurrency: 'UZS',
          costPrice: 0,
          costPriceExchangeRate: 1,
        }) // first call for product lookup
        .mockResolvedValueOnce({ id: 'p-2', tenantId, sku: 'EXISTING-SKU' }); // second call for sku collision check

      await expect(
        service.update(tenantId, id, { sku: 'EXISTING-SKU' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('delete', () => {
    it('should hard delete product if no transactions exist', async () => {
      const tenantId = 't-1';
      const id = 'p-1';
      mockPrisma.product.findFirst.mockResolvedValue({ id, tenantId });
      mockPrisma.purchaseReceiptItem.count.mockResolvedValue(0);
      mockPrisma.salesInvoiceItem.count.mockResolvedValue(0);
      mockPrisma.productBatch.count.mockResolvedValue(0);
      mockPrisma.stockLevel.deleteMany.mockResolvedValue({});
      mockPrisma.productPrice.deleteMany.mockResolvedValue({});
      mockPrisma.product.delete.mockResolvedValue({ id });

      const result = await service.delete(tenantId, id);
      expect(result.archived).toBe(false);
      expect(mockPrisma.product.delete).toHaveBeenCalledWith({
        where: { tenantId: 't-1', id },
      });
    });

    it('should soft delete (archive) product if transactions exist', async () => {
      const tenantId = 't-1';
      const id = 'p-1';
      mockPrisma.product.findFirst.mockResolvedValue({ id, tenantId });
      mockPrisma.purchaseReceiptItem.count.mockResolvedValue(3);
      mockPrisma.salesInvoiceItem.count.mockResolvedValue(0);
      mockPrisma.productBatch.count.mockResolvedValue(1);
      mockPrisma.product.update.mockResolvedValue({ id, isActive: false });

      const result = await service.delete(tenantId, id);
      expect(result.archived).toBe(true);
      expect(mockPrisma.product.update).toHaveBeenCalledWith({
        where: { tenantId: 't-1', id },
        data: { isActive: false },
      });
      expect(mockPrisma.product.delete).not.toHaveBeenCalled();
    });
  });

  describe('findById and findAll with productPrices', () => {
    it('should include productPrices when finding by id', async () => {
      const tenantId = 't-1';
      const id = 'p-1';
      mockPrisma.product.findFirst.mockResolvedValue({
        id,
        tenantId,
        stockLevels: [],
        productPrices: [{ id: 'pp-1', priceListId: 'pl-1', price: 150000 }],
      });

      const result = await service.findById(tenantId, id);
      expect(result.productPrices).toHaveLength(1);
      expect(mockPrisma.product.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id, tenantId },
          include: expect.objectContaining({
            productPrices: expect.any(Object),
          }),
        }),
      );
    });

    it('should include productPrices when finding all products', async () => {
      const tenantId = 't-1';
      mockPrisma.product.findMany.mockResolvedValue([
        {
          id: 'p-1',
          name: { uz: 'Lampa' },
          stockLevels: [],
          productPrices: [{ id: 'pp-1', priceListId: 'pl-1', price: 120000 }],
        },
      ]);

      const result = await service.findAll(tenantId);
      expect(result[0].productPrices).toHaveLength(1);
      expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            productPrices: expect.any(Object),
          }),
        }),
      );
    });
  });

  describe('findAll search and paging', () => {
    const sqlOf = (call: unknown[]) => {
      const query = call[0] as { sql: string; values: unknown[] };
      return { sql: query.sql, values: query.values };
    };

    it('searches in SQL, scoped to the tenant, and loads only the matches', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([{ id: 'p-2' }, { id: 'p-5' }]);
      mockPrisma.product.findMany.mockResolvedValue([]);

      await service.findAll('t-1', undefined, '  Un 1%  ');

      const { sql, values } = sqlOf(mockPrisma.$queryRaw.mock.calls[0]);
      expect(sql).toContain('"tenant_id" =');
      expect(sql).toMatch(/"name" ->> 'uz' ILIKE/);
      expect(sql).toMatch(/"name" ->> 'ru' ILIKE/);
      expect(values).toEqual([
        't-1',
        '%Un 1\\%%',
        '%Un 1\\%%',
        '%Un 1\\%%',
        '%Un 1\\%%',
      ]);
      expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 't-1',
            id: { in: ['p-2', 'p-5'] },
          }),
        }),
      );
    });

    it('does not query by text when there is no search', async () => {
      mockPrisma.product.findMany.mockResolvedValue([]);

      await service.findAll('t-1', undefined, '   ');

      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
      const args = mockPrisma.product.findMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
      };
      expect(args.where).not.toHaveProperty('id');
    });

    it('pages in the database, in a stable order', async () => {
      mockPrisma.product.findMany.mockResolvedValue([]);

      await service.findAll('t-1', undefined, undefined, undefined, {
        page: 3,
        limit: 20,
      });

      expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 40,
          take: 20,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        }),
      );
    });

    it('returns the whole list when no limit is asked', async () => {
      mockPrisma.product.findMany.mockResolvedValue([]);

      await service.findAll('t-1');

      const args = mockPrisma.product.findMany.mock.calls[0][0] as object;
      expect(args).not.toHaveProperty('take');
      expect(args).not.toHaveProperty('skip');
    });

    it('escapes LIKE wildcards so they match literally', () => {
      expect(escapeLikePattern('50%_off\\x')).toBe('50\\%\\_off\\\\x');
      expect(escapeLikePattern('Шакар')).toBe('Шакар');
    });
  });

  describe('finished products and units (TZ Ishlab chiqarish 3, 8)', () => {
    beforeEach(() => {
      mockPrisma.company.findUnique.mockResolvedValue({ settings: {} });
      mockPrisma.product.create.mockImplementation((args: unknown) => args);
    });

    it('a finished product never takes a typed cost', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      const created = (await service.create('t-1', {
        name: { uz: 'Osh', ru: 'Плов' },
        type: 'FINISHED_PRODUCT',
        costPrice: 5000,
        costPriceCurrency: 'UZS',
        isSemiFinished: true,
      })) as unknown as { data: Record<string, unknown> };
      expect(created.data).toEqual(
        expect.objectContaining({
          type: 'FINISHED_PRODUCT',
          costPrice: 0,
          costPriceCurrency: 'UZS',
          isSemiFinished: true,
        }),
      );
      expect(String(created.data.sku)).toMatch(/^FIN-/);
    });

    it('refuses a nonzero sale price on a new finished product until cost is calculated', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      await expect(
        service.create('t-1', {
          name: { uz: 'LED chiroq', ru: 'LED лампа' },
          type: 'FINISHED_PRODUCT',
          salePrice: 50000,
          salePriceCurrency: 'UZS',
        }),
      ).rejects.toThrow(/tannarx hisoblangandan keyin/i);
    });

    it('only lets a finished product sale price be set after cost is calculated', async () => {
      mockPrisma.product.findFirst
        .mockResolvedValueOnce({
          id: 'p-1',
          tenantId: 't-1',
          type: 'FINISHED_PRODUCT',
          sku: 'FIN-1',
          costPrice: 0,
          costPriceCurrency: 'UZS',
          costPriceExchangeRate: 1,
          costSource: 'MANUAL',
          salePrice: 0,
          salePriceCurrency: 'UZS',
          isSemiFinished: false,
        })
        .mockResolvedValueOnce({
          id: 'p-1',
          tenantId: 't-1',
          type: 'FINISHED_PRODUCT',
          sku: 'FIN-1',
          costPrice: 12000,
          costPriceCurrency: 'UZS',
          costPriceExchangeRate: 1,
          costSource: 'PRODUCTION_ACTUAL',
          salePrice: 0,
          salePriceCurrency: 'UZS',
          isSemiFinished: false,
        });
      mockPrisma.product.update.mockImplementation(
        async (args: { data: Record<string, unknown> }) => args.data,
      );

      await expect(
        service.update('t-1', 'p-1', {
          salePrice: 20000,
          salePriceCurrency: 'UZS',
        }),
      ).rejects.toThrow(/tannarx hisoblangandan keyin/i);

      const updated = (await service.update('t-1', 'p-1', {
        salePrice: 20000,
        salePriceCurrency: 'UZS',
      })) as unknown as Record<string, unknown>;
      expect(updated.salePrice).toBe(20000);
    });

    it('the semi-finished flag only exists on finished products', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      const created = (await service.create('t-1', {
        name: { uz: 'Un', ru: 'Мука' },
        type: 'RAW_MATERIAL',
        isSemiFinished: true,
      })) as unknown as { data: Record<string, unknown> };
      expect(created.data.isSemiFinished).toBe(false);
    });

    it('stores extra units and refuses a duplicate of the base unit', async () => {
      mockPrisma.product.findFirst.mockResolvedValue(null);
      const created = (await service.create('t-1', {
        name: { uz: 'Un', ru: 'Мука' },
        type: 'RAW_MATERIAL',
        unitOfMeasure: 'kg',
        units: [{ name: 'qop', factor: 50 }],
      })) as unknown as { data: { units: { create: unknown[] } } };
      expect(created.data.units.create).toEqual([
        { name: 'qop', factor: 50, tenantId: 't-1' },
      ]);
      await expect(
        service.create('t-1', {
          name: { uz: 'Un', ru: 'Мука' },
          unitOfMeasure: 'kg',
          units: [{ name: 'g', factor: 0.001 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('the type cannot change once there is a recipe or a stock movement', async () => {
      mockPrisma.product.findFirst.mockResolvedValue({
        id: 'p-1',
        type: 'PRODUCT',
        unitOfMeasure: 'piece',
        costPrice: 0,
        costPriceCurrency: 'UZS',
        costPriceExchangeRate: 1,
        salePrice: 0,
      });
      mockPrisma.productionRecipe.count.mockResolvedValue(1);
      mockPrisma.productBatch.count.mockResolvedValue(0);
      mockPrisma.purchaseReceiptItem.count.mockResolvedValue(0);
      mockPrisma.salesInvoiceItem.count.mockResolvedValue(0);
      (mockPrisma.stockLevel as Record<string, jest.Mock>).count = jest
        .fn()
        .mockResolvedValue(0);
      await expect(
        service.update('t-1', 'p-1', { type: 'FINISHED_PRODUCT' }),
      ).rejects.toThrow(/retsepturasi bor/);

      mockPrisma.productionRecipe.count.mockResolvedValue(0);
      mockPrisma.productBatch.count.mockResolvedValue(2);
      await expect(
        service.update('t-1', 'p-1', { type: 'FINISHED_PRODUCT' }),
      ).rejects.toThrow(/ombor harakati/);
    });
  });
});
