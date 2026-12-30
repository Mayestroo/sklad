import type { ListPageDto } from '../../../common/http/list-page.dto';
import { pageArgs } from '../../../common/http/list-page';
import {
  BadRequestException,
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma, type ProductType } from '@prisma/client';
import { asJson } from '../../../common/utils/json-column';
import { PrismaService } from '../../../common/prisma';
import { CreateProductDto, UpdateProductDto } from '../dto';
import { SUPPORTED_CURRENCIES } from '../../../common/validators/currency.validator';
import { readCompanySettings } from '../../../common/utils/company-settings';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { unitOptionsFor } from '../../../../../shared/production/costing';
import { refreshEstimatedCosts } from '../../production/estimated-cost';
import { LEDGER_CURRENCY } from '../../../../../shared/constants/currency';

const productInclude = {
  category: true,
  units: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ProductInclude;

/**
 * Extra units of a product (TZ 8.1): a name not used by the base unit or its
 * standard sub-units, a positive factor, no duplicates. Factors keep the 12
 * decimals the column stores.
 */
function normalizeUnits(
  baseUnit: string,
  units: Array<{ name: string; factor: number }> | undefined,
): Array<{ name: string; factor: number }> | undefined {
  if (units === undefined) return undefined;
  const reserved = new Set(unitOptionsFor(baseUnit).map((u) => u.code));
  const seen = new Set<string>();
  return units.map((unit) => {
    const name = unit.name.trim();
    const factor = Number(unit.factor);
    if (!name || reserved.has(name) || seen.has(name.toLowerCase())) {
      throw new BadRequestException(
        `«${name}» o'lchov birligi takrorlanmoqda yoki asosiy birlik bilan bir xil / Единица «${name}» повторяется или совпадает с основной`,
      );
    }
    if (!Number.isFinite(factor) || factor <= 0) {
      throw new BadRequestException(
        `«${name}» birligi koeffitsiyenti 0 dan katta bo'lishi kerak / Коэффициент единицы «${name}» должен быть больше 0`,
      );
    }
    seen.add(name.toLowerCase());
    return { name, factor: Number(factor.toFixed(12)) };
  });
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(tenantId: string, dto: CreateProductDto) {
    await assertTenantOwned(this.prisma, tenantId, {
      category: dto.categoryId,
    });
    const sku = dto.sku?.trim() || this.generateSku(dto.type);
    const existingSku = await this.prisma.product.findFirst({
      where: { tenantId, sku },
    });

    if (existingSku) {
      throw new ConflictException(`Product with SKU '${sku}' already exists`);
    }

    const company = await this.prisma.company.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const salesDefaultCurrency = readCompanySettings(company?.settings).sales
      ?.defaultCurrency;
    const salePriceCurrency =
      dto.salePriceCurrency ??
      (SUPPORTED_CURRENCIES.includes(
        salesDefaultCurrency as (typeof SUPPORTED_CURRENCIES)[number],
      )
        ? salesDefaultCurrency
        : null);
    if (
      salePriceCurrency !== null &&
      !SUPPORTED_CURRENCIES.includes(
        salePriceCurrency as (typeof SUPPORTED_CURRENCIES)[number],
      )
    ) {
      throw new BadRequestException(
        'Product sale-price currency must be USD or UZS',
      );
    }
    if (Number(dto.salePrice ?? 0) > 0 && !salePriceCurrency) {
      throw new BadRequestException(
        'Set a supported sale-price currency before saving a nonzero product price',
      );
    }

    if (Number(dto.costPrice ?? 0) > 0 && !dto.costPriceCurrency) {
      throw new BadRequestException(
        'Set a cost-price currency before saving a nonzero cost price',
      );
    }
    // A zero cost carries no currency; the column default labels it.
    const costPriceCurrency = dto.costPriceCurrency ?? LEDGER_CURRENCY;
    const costPriceExchangeRateInput = Number(dto.costPriceExchangeRate);
    const costPriceExchangeRate =
      costPriceCurrency === LEDGER_CURRENCY
        ? 1
        : Number(dto.costPrice ?? 0) === 0 &&
            (!Number.isFinite(costPriceExchangeRateInput) ||
              costPriceExchangeRateInput <= 0)
          ? 1
          : costPriceExchangeRateInput;
    if (
      !SUPPORTED_CURRENCIES.includes(
        costPriceCurrency as (typeof SUPPORTED_CURRENCIES)[number],
      )
    ) {
      throw new BadRequestException(
        'Product cost-price currency must be USD or UZS',
      );
    }
    if (
      Number(dto.costPrice ?? 0) > 0 &&
      (!Number.isFinite(costPriceExchangeRate) || costPriceExchangeRate <= 0)
    ) {
      throw new BadRequestException(
        'Enter a positive exchange rate for a foreign-currency cost price',
      );
    }

    const isFinished = dto.type === 'FINISHED_PRODUCT';
    if (isFinished && Number(dto.salePrice ?? 0) > 0) {
      throw new BadRequestException(
        "Tayyor mahsulot sotish narxi tannarx hisoblangandan keyin qo'yiladi / " +
          'Цена продажи готовой продукции устанавливается после расчёта себестоимости',
      );
    }
    const unitOfMeasure = dto.unitOfMeasure || 'piece';
    const units = normalizeUnits(unitOfMeasure, dto.units) ?? [];

    return this.prisma.product.create({
      data: {
        tenantId,
        name: asJson(dto.name),
        description: dto.description ? asJson(dto.description) : undefined,
        categoryId: dto.categoryId || null,
        type: dto.type || 'PRODUCT',
        sku,
        barcode: dto.barcode || null,
        unitOfMeasure,
        // TZ 3.3: a finished product's cost comes from its recipe and
        // production, never typed in.
        costPrice: isFinished ? 0 : dto.costPrice || 0,
        costPriceCurrency: isFinished ? LEDGER_CURRENCY : costPriceCurrency,
        costPriceExchangeRate: isFinished ? 1 : costPriceExchangeRate,
        isSemiFinished: isFinished && Boolean(dto.isSemiFinished),
        ...(units.length
          ? { units: { create: units.map((u) => ({ ...u, tenantId })) } }
          : {}),
        salePrice: isFinished ? 0 : dto.salePrice || 0,
        salePriceCurrency,
        vatRate: dto.vatRate !== undefined ? dto.vatRate : 12,
        minStockAlert: dto.minStockAlert || 0,
        isActive: true,
      },
      include: productInclude,
    });
  }

  private generateSku(type?: CreateProductDto['type']): string {
    const prefix =
      type === 'RAW_MATERIAL'
        ? 'RAW'
        : type === 'SERVICE'
          ? 'SRV'
          : type === 'FINISHED_PRODUCT'
            ? 'FIN'
            : 'PRD';
    return `${prefix}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  }

  async findAll(
    tenantId: string,
    categoryId?: string,
    search?: string,
    type?: string,
    page?: ListPageDto,
  ) {
    const where: Prisma.ProductWhereInput = { tenantId, isActive: true };

    if (categoryId) {
      where.categoryId = categoryId;
    }

    if (type && type !== 'ALL') {
      const types = type.split(',').filter(Boolean) as ProductType[];
      where.type = types.length > 1 ? { in: types } : types[0];
    }

    if (search && search.trim()) {
      where.id = { in: await this.findIdsMatching(tenantId, search.trim()) };
    }

    const products = await this.prisma.product.findMany({
      where,
      include: {
        category: true,
        units: { orderBy: { createdAt: 'asc' } },
        stockLevels: {
          include: { warehouse: true },
        },
        productPrices: {
          select: {
            id: true,
            priceListId: true,
            price: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      ...pageArgs(page),
    });

    // Compute total stock per product across warehouses
    return products.map((p) => {
      const totalStock = p.stockLevels.reduce(
        (acc, sl) => acc + Number(sl.quantity),
        0,
      );
      return {
        ...p,
        totalStock,
        isLowStock:
          Number(p.minStockAlert) > 0 && totalStock <= Number(p.minStockAlert),
      };
    });
  }

  /**
   * Ids of the tenant's products whose SKU, barcode or Uzbek/Russian name
   * contains the text, case-insensitively. Runs in SQL (names are a JSON
   * column Prisma cannot filter case-insensitively), so the catalogue is no
   * longer loaded into memory for every search and paging happens in the
   * database. LIKE wildcards in the text match literally.
   */
  private async findIdsMatching(
    tenantId: string,
    text: string,
  ): Promise<string[]> {
    const pattern = `%${escapeLikePattern(text)}%`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "products"
      WHERE "tenant_id" = ${tenantId}
        AND (
          "sku" ILIKE ${pattern} ESCAPE '\\'
          OR "barcode" ILIKE ${pattern} ESCAPE '\\'
          OR "name" ->> 'uz' ILIKE ${pattern} ESCAPE '\\'
          OR "name" ->> 'ru' ILIKE ${pattern} ESCAPE '\\'
        )
    `);
    return rows.map((row) => row.id);
  }

  async findById(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
      include: {
        category: true,
        stockLevels: {
          include: { warehouse: true },
        },
        variants: true,
        units: { orderBy: { createdAt: 'asc' } },
        _count: {
          select: {
            productionRecipes: true,
            recipeMaterialLines: true,
            productBatches: true,
          },
        },
        productPrices: {
          select: {
            id: true,
            priceListId: true,
            price: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const totalStock = product.stockLevels.reduce(
      (acc, sl) => acc + Number(sl.quantity),
      0,
    );

    return {
      ...product,
      totalStock,
      isLowStock:
        Number(product.minStockAlert) > 0 &&
        totalStock <= Number(product.minStockAlert),
    };
  }

  async findByBarcode(tenantId: string, barcode: string) {
    const product = await this.prisma.product.findFirst({
      where: { tenantId, barcode, isActive: true },
      include: {
        category: true,
        stockLevels: {
          include: { warehouse: true },
        },
      },
    });

    if (!product) {
      throw new NotFoundException(
        `Product with barcode '${barcode}' not found`,
      );
    }

    return product;
  }

  async findLowStockAlerts(tenantId: string) {
    const products = await this.prisma.product.findMany({
      where: {
        tenantId,
        isActive: true,
        minStockAlert: { gt: 0 },
      },
      include: {
        category: true,
        stockLevels: {
          include: { warehouse: true },
        },
      },
    });

    return products
      .map((p) => {
        const totalStock = p.stockLevels.reduce(
          (acc, sl) => acc + Number(sl.quantity),
          0,
        );
        return {
          ...p,
          totalStock,
          isLowStock: totalStock <= Number(p.minStockAlert),
        };
      })
      .filter((p) => p.isLowStock);
  }

  async findStockLevels(tenantId: string, warehouseId?: string) {
    const where: Prisma.StockLevelWhereInput = { tenantId };
    if (warehouseId) {
      where.warehouseId = warehouseId;
    }
    return this.prisma.stockLevel.findMany({
      where,
      include: {
        product: true,
        warehouse: true,
      },
    });
  }

  async update(tenantId: string, id: string, dto: UpdateProductDto) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }
    await assertTenantOwned(this.prisma, tenantId, {
      category: dto.categoryId,
    });

    const nextType = dto.type ?? product.type;
    if (dto.type && dto.type !== product.type) {
      await this.assertTypeChangeable(tenantId, id);
    }
    const isFinished = nextType === 'FINISHED_PRODUCT';
    // TZ 3.3: a finished product's cost is read-only (recipe / production).
    if (isFinished) {
      delete dto.costPrice;
      delete dto.costPriceCurrency;
      delete dto.costPriceExchangeRate;
    }
    const units = normalizeUnits(
      dto.unitOfMeasure ?? product.unitOfMeasure,
      dto.units,
    );

    const costPriceCurrency =
      dto.costPriceCurrency ?? product.costPriceCurrency;
    const nextCostPrice =
      dto.costPrice !== undefined
        ? Number(dto.costPrice)
        : Number(product.costPrice);
    const costPriceExchangeRateInput =
      dto.costPriceExchangeRate !== undefined
        ? Number(dto.costPriceExchangeRate)
        : Number(product.costPriceExchangeRate);
    const costPriceExchangeRate =
      costPriceCurrency === LEDGER_CURRENCY
        ? 1
        : nextCostPrice === 0 &&
            (!Number.isFinite(costPriceExchangeRateInput) ||
              costPriceExchangeRateInput <= 0)
          ? 1
          : costPriceExchangeRateInput;
    if (
      !SUPPORTED_CURRENCIES.includes(
        costPriceCurrency as (typeof SUPPORTED_CURRENCIES)[number],
      )
    ) {
      throw new BadRequestException(
        'Product cost-price currency must be USD or UZS',
      );
    }
    if (
      nextCostPrice > 0 &&
      (!Number.isFinite(costPriceExchangeRate) || costPriceExchangeRate <= 0)
    ) {
      throw new BadRequestException(
        'Enter a positive exchange rate for a foreign-currency cost price',
      );
    }

    const nextSalePrice =
      dto.salePrice !== undefined
        ? Number(dto.salePrice)
        : Number(product.salePrice);
    const salePriceCurrency =
      dto.salePriceCurrency ?? product.salePriceCurrency;
    if (
      salePriceCurrency != null &&
      !SUPPORTED_CURRENCIES.includes(
        salePriceCurrency as (typeof SUPPORTED_CURRENCIES)[number],
      )
    ) {
      throw new BadRequestException(
        'Product sale-price currency must be USD or UZS',
      );
    }
    if (
      dto.salePrice !== undefined &&
      nextSalePrice !== Number(product.salePrice) &&
      nextSalePrice > 0 &&
      !salePriceCurrency
    ) {
      throw new BadRequestException(
        'Choose a sale-price currency before changing an unresolved product price',
      );
    }
    if (
      isFinished &&
      dto.salePrice !== undefined &&
      nextSalePrice !== Number(product.salePrice) &&
      nextSalePrice > 0
    ) {
      const effectiveCostSource =
        product.type !== 'FINISHED_PRODUCT' ? 'MANUAL' : product.costSource;
      const effectiveCostPrice =
        product.type !== 'FINISHED_PRODUCT' ? 0 : Number(product.costPrice);
      const hasCalculatedCost =
        (effectiveCostSource === 'RECIPE_ESTIMATE' ||
          effectiveCostSource === 'PRODUCTION_ACTUAL') &&
        effectiveCostPrice > 0;
      if (!hasCalculatedCost) {
        throw new BadRequestException(
          "Tayyor mahsulot sotish narxi tannarx hisoblangandan keyin qo'yiladi / " +
            'Цена продажи готовой продукции устанавливается после расчёта себестоимости',
        );
      }
    }

    if (dto.sku && dto.sku !== product.sku) {
      const existingSku = await this.prisma.product.findFirst({
        where: { tenantId, sku: dto.sku, id: { not: id } },
      });
      if (existingSku) {
        throw new ConflictException(
          `Product with SKU '${dto.sku}' already exists`,
        );
      }
    }

    const costChanged =
      !isFinished &&
      (nextCostPrice !== Number(product.costPrice) ||
        costPriceCurrency !== product.costPriceCurrency ||
        costPriceExchangeRate !== Number(product.costPriceExchangeRate));

    return this.prisma.$transaction(async (tx) => {
      if (units !== undefined) {
        await tx.productUnit.deleteMany({ where: { tenantId, productId: id } });
        if (units.length) {
          await tx.productUnit.createMany({
            data: units.map((unit) => ({ ...unit, tenantId, productId: id })),
          });
        }
      }
      const updated = await tx.product.update({
        where: { tenantId, id },
        data: {
          name: dto.name ? asJson(dto.name) : undefined,
          description:
            dto.description !== undefined ? asJson(dto.description) : undefined,
          categoryId: dto.categoryId !== undefined ? dto.categoryId : undefined,
          type: dto.type ?? undefined,
          sku: dto.sku ?? undefined,
          barcode: dto.barcode !== undefined ? dto.barcode : undefined,
          unitOfMeasure: dto.unitOfMeasure ?? undefined,
          costPrice: dto.costPrice !== undefined ? dto.costPrice : undefined,
          costPriceCurrency,
          costPriceExchangeRate,
          salePrice: dto.salePrice !== undefined ? dto.salePrice : undefined,
          salePriceCurrency: salePriceCurrency ?? undefined,
          vatRate: dto.vatRate !== undefined ? dto.vatRate : undefined,
          minStockAlert:
            dto.minStockAlert !== undefined ? dto.minStockAlert : undefined,
          isActive: dto.isActive !== undefined ? dto.isActive : undefined,
          isSemiFinished: isFinished
            ? (dto.isSemiFinished ?? product.isSemiFinished)
            : false,
          ...(isFinished && product.type !== 'FINISHED_PRODUCT'
            ? {
                costPrice: 0,
                costPriceCurrency: LEDGER_CURRENCY,
                costPriceExchangeRate: 1,
                costSource: 'MANUAL' as const,
              }
            : {}),
        },
        include: {
          category: true,
          units: { orderBy: { createdAt: 'asc' } },
          productPrices: {
            select: {
              id: true,
              priceListId: true,
              price: true,
              updatedAt: true,
            },
          },
        },
      });
      // TZ 4.3 / 7: a new material price reaches the recipe estimates.
      if (costChanged) await refreshEstimatedCosts(tx, tenantId, [id]);
      return updated;
    });
  }

  /**
   * TZ 3.1: the type is fixed once the product has a recipe or any stock
   * movement (its accounting depends on it).
   */
  private async assertTypeChangeable(tenantId: string, id: string) {
    const [
      recipes,
      recipeLines,
      batches,
      receiptItems,
      invoiceItems,
      productionLines,
      stock,
    ] = await Promise.all([
      this.prisma.productionRecipe.count({
        where: { tenantId, productId: id },
      }),
      this.prisma.productionRecipeItem.count({
        where: { recipe: { tenantId }, productId: id },
      }),
      this.prisma.productBatch.count({ where: { tenantId, productId: id } }),
      this.prisma.purchaseReceiptItem.count({
        where: { receipt: { tenantId }, productId: id },
      }),
      this.prisma.salesInvoiceItem.count({
        where: { invoice: { tenantId }, productId: id },
      }),
      this.prisma.productionMaterialLine.count({
        where: { productionDocument: { tenantId }, productId: id },
      }),
      this.prisma.stockLevel.count({
        where: { tenantId, productId: id, quantity: { not: 0 } },
      }),
    ]);
    if (recipes + recipeLines > 0) {
      throw new BadRequestException(
        "Mahsulotning retsepturasi bor, uning turini o'zgartirib bo'lmaydi / У продукта есть рецептура, его тип менять нельзя",
      );
    }
    if (batches + receiptItems + invoiceItems + productionLines + stock > 0) {
      throw new BadRequestException(
        "Mahsulot bo'yicha ombor harakati bor, uning turini o'zgartirib bo'lmaydi / По продукту есть складские движения, его тип менять нельзя",
      );
    }
  }

  /**
   * Products whose name equals `name` (either language, case-insensitive) —
   * for the duplicate-name warning of the quick-create form (TZ 3.2).
   */
  async findByName(tenantId: string, name: string, excludeId?: string) {
    const q = name.trim().toLowerCase();
    if (!q) return [];
    const products = await this.prisma.product.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, name: true, sku: true, type: true },
    });
    return products.filter((p) => {
      const n = (p.name ?? {}) as Record<string, string>;
      return [n.uz, n.ru].some((v) => v?.trim().toLowerCase() === q);
    });
  }

  async delete(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Check if product has transaction references
    const [receiptItems, invoiceItems, batches, recipeUses, productionUses] =
      await Promise.all([
        this.prisma.purchaseReceiptItem.count({
          where: { receipt: { tenantId }, productId: id },
        }),
        this.prisma.salesInvoiceItem.count({
          where: { invoice: { tenantId }, productId: id },
        }),
        this.prisma.productBatch.count({ where: { tenantId, productId: id } }),
        // TZ 7: a product used by a recipe is archived, never deleted.
        Promise.all([
          this.prisma.productionRecipe.count({
            where: { tenantId, productId: id },
          }),
          this.prisma.productionRecipeItem.count({
            where: { recipe: { tenantId }, productId: id },
          }),
        ]).then(([a, b]) => a + b),
        Promise.all([
          this.prisma.productionDocument.count({
            where: { tenantId, productId: id },
          }),
          this.prisma.productionMaterialLine.count({
            where: { productionDocument: { tenantId }, productId: id },
          }),
        ]).then(([a, b]) => a + b),
      ]);

    const hasTransactions =
      receiptItems > 0 ||
      invoiceItems > 0 ||
      batches > 0 ||
      recipeUses > 0 ||
      productionUses > 0;

    if (hasTransactions) {
      // Soft-delete (archive) to preserve accounting and batch invariants
      await this.prisma.product.update({
        where: { tenantId, id },
        data: { isActive: false },
      });
      return {
        success: true,
        archived: true,
        message: 'Tovar muvaffaqiyatli arxivlandi',
      };
    }

    // Safe to hard-delete if no transactional history
    await this.prisma.stockLevel.deleteMany({
      where: { tenantId, productId: id },
    });
    await this.prisma.productPrice.deleteMany({
      where: { priceList: { tenantId }, productId: id },
    });
    await this.prisma.product.delete({ where: { tenantId, id } });

    return {
      success: true,
      archived: false,
      message: 'Tovar muvaffaqiyatli o‘chirildi',
    };
  }
}

/** Escapes LIKE/ILIKE wildcards so user text matches literally. */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
