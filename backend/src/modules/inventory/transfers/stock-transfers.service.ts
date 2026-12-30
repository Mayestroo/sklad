import { findListPage } from '../../../common/http/list-page';
import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import {
  consumeFifoBatches,
  createFifoBatch,
  restoreBatchConsumptions,
} from '../fifo/fifo-batches';
import { PrismaService } from '../../../common/prisma';
import { AuditService } from '../../audit/audit.service';
import { JournalService } from '../../accounting/journal/journal.service';
import { Prisma } from '@prisma/client';
import { CreateStockTransferDto, FilterStockTransfersDto } from '../dto';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { assertPeriodOpen } from '../../../common/accounting-period/period-lock';
import type { AppLocale } from '../../../common/decorators/current-locale.decorator';

@Injectable()
export class StockTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly journalService: JournalService,
  ) {}

  /**
   * Create Stock Transfer Order (Draft status)
   */
  async createTransfer(
    tenantId: string,
    dto: CreateStockTransferDto,
    userId: string,
  ) {
    if (dto.sourceWarehouseId === dto.targetWarehouseId) {
      throw new BadRequestException(
        'Source and target warehouses cannot be identical',
      );
    }

    await assertTenantOwned(this.prisma, tenantId, {
      warehouse: [dto.sourceWarehouseId, dto.targetWarehouseId],
      product: dto.items.map((item) => item.productId),
    });

    const transferNumber = await this.generateTransferNumber(tenantId);

    const transfer = await this.prisma.stockTransfer.create({
      data: {
        tenantId,
        sourceWarehouseId: dto.sourceWarehouseId,
        targetWarehouseId: dto.targetWarehouseId,
        transferNumber,
        status: 'DRAFT',
        comment: dto.comment,
        createdById: userId,
        items: {
          create: dto.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
        },
      },
      include: {
        sourceWarehouse: true,
        targetWarehouse: true,
        items: { include: { product: true } },
      },
    });

    return transfer;
  }

  /**
   * Step 1: Ship Transfer (Jo'natish)
   * Deducts stock from Source Warehouse, updates status to IN_TRANSIT,
   * and posts NAS Dt 2920 (In-Transit) / Kt 2910 (Source Warehouse) journal entry.
   */
  async shipTransfer(tenantId: string, id: string, userId: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: {
        sourceWarehouse: true,
        targetWarehouse: true,
        items: { include: { product: true } },
      },
    });

    if (!transfer) {
      throw new NotFoundException('Stock Transfer not found');
    }

    if (transfer.status !== 'DRAFT') {
      throw new BadRequestException(
        `Transfer cannot be shipped from status: ${transfer.status}`,
      );
    }

    let totalCostValue = 0;

    // Atomic transaction: deduct source stock
    const updated = await this.prisma.$transaction(async (tx) => {
      // D4: nothing dated in a closed accounting period may change.
      await assertPeriodOpen(tx, tenantId, transfer.transferDate, 'post');
      for (const item of transfer.items) {
        const stock = await tx.stockLevel.findUnique({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: transfer.sourceWarehouseId,
              productId: item.productId,
            },
          },
        });

        const currentQty = stock ? Number(stock.quantity) : 0;
        const requestedQty = Number(item.quantity);

        if (currentQty < requestedQty) {
          throw new BadRequestException(
            `Insufficient stock in source warehouse for product ID ${item.productId}. Current: ${currentQty}, requested: ${requestedQty}`,
          );
        }

        await tx.stockLevel.update({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: transfer.sourceWarehouseId,
              productId: item.productId,
            },
          },
          data: {
            quantity: currentQty - requestedQty,
          },
        });

        // Goods leave the source at their FIFO batch cost; the consumption is
        // recorded so receipt can recreate the same cost layers.
        const allocation = await consumeFifoBatches(tx, {
          tenantId,
          warehouseId: transfer.sourceWarehouseId,
          productId: item.productId,
          quantity: requestedQty,
          source: { stockTransferItemId: item.id },
        });
        totalCostValue += allocation.totalCost;
      }
      totalCostValue = Math.round(totalCostValue * 100) / 100;

      const shipped = await tx.stockTransfer.update({
        where: { tenantId, id },
        data: {
          status: 'IN_TRANSIT',
          shippedAt: new Date(),
        },
        include: {
          sourceWarehouse: true,
          targetWarehouse: true,
          items: { include: { product: true } },
        },
      });

      // Dt 2920 / Kt 2910 commits with the stock movement
      await this.journalService.autoPostShipTransfer(
        tenantId,
        shipped,
        totalCostValue,
        tx,
      );

      return shipped;
    });

    // Audit log
    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'StockTransfer',
      entityId: updated.id,
      action: 'UPDATE',
      newValue: {
        status: 'IN_TRANSIT',
        transferNumber: updated.transferNumber,
      },
    });

    return updated;
  }

  /**
   * Step 2: Receive Transfer at Target Warehouse (Qabul Qilish)
   * Adds stock to Target Warehouse, updates status to RECEIVED,
   * and posts NAS Dt 2910 (Target Warehouse) / Kt 2920 (In-Transit) journal entry.
   */
  async receiveTransfer(tenantId: string, id: string, userId: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: {
        sourceWarehouse: true,
        targetWarehouse: true,
        items: { include: { product: true } },
      },
    });

    if (!transfer) {
      throw new NotFoundException('Stock Transfer not found');
    }

    if (transfer.status !== 'IN_TRANSIT') {
      throw new BadRequestException(
        `Transfer cannot be received from status: ${transfer.status}`,
      );
    }

    let totalCostValue = 0;

    // Atomic transaction: add target stock
    const updated = await this.prisma.$transaction(async (tx) => {
      // D4: nothing dated in a closed accounting period may change.
      await assertPeriodOpen(tx, tenantId, transfer.transferDate, 'post');
      for (const item of transfer.items) {
        const requestedQty = Number(item.quantity);

        const existingStock = await tx.stockLevel.findUnique({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: transfer.targetWarehouseId,
              productId: item.productId,
            },
          },
        });

        const currentQty = existingStock ? Number(existingStock.quantity) : 0;
        const newQty = currentQty + requestedQty;

        await tx.stockLevel.upsert({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: transfer.targetWarehouseId,
              productId: item.productId,
            },
          },
          update: { quantity: newQty },
          create: {
            tenantId,
            warehouseId: transfer.targetWarehouseId,
            productId: item.productId,
            quantity: newQty,
          },
        });

        // Recreate exactly the cost layers that left the source, keeping each
        // batch's FIFO age, so 2920 (in transit) nets to zero.
        const shippedLayers = await tx.batchConsumption.findMany({
          where: { tenantId, stockTransferItemId: item.id },
          include: { batch: { select: { createdAt: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        const shippedQty = shippedLayers.reduce(
          (sum, layer) => sum + Number(layer.quantity),
          0,
        );
        if (Math.abs(shippedQty - requestedQty) > 0.0005) {
          throw new BadRequestException(
            `Jo'natilgan partiyalar (${shippedQty}) ko'chirish miqdoriga (${requestedQty}) mos emas`,
          );
        }
        for (const [index, layer] of shippedLayers.entries()) {
          await createFifoBatch(tx, {
            tenantId,
            warehouseId: transfer.targetWarehouseId,
            productId: item.productId,
            quantity: Number(layer.quantity),
            unitCost: Number(layer.unitCost),
            batchNumber: `${transfer.transferNumber}-${index + 1}`,
            createdAt: layer.batch.createdAt,
          });
          totalCostValue += Number(layer.quantity) * Number(layer.unitCost);
        }
      }
      totalCostValue = Math.round(totalCostValue * 100) / 100;

      const received = await tx.stockTransfer.update({
        where: { tenantId, id },
        data: {
          status: 'RECEIVED',
          receivedAt: new Date(),
        },
        include: {
          sourceWarehouse: true,
          targetWarehouse: true,
          items: { include: { product: true } },
        },
      });

      // Dt 2910 / Kt 2920 commits with the stock movement
      await this.journalService.autoPostReceiveTransfer(
        tenantId,
        received,
        totalCostValue,
        tx,
      );

      return received;
    });

    // Audit log
    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'StockTransfer',
      entityId: updated.id,
      action: 'UPDATE',
      newValue: { status: 'RECEIVED', transferNumber: updated.transferNumber },
    });

    return updated;
  }

  private static readonly INCLUDE = {
    sourceWarehouse: true,
    targetWarehouse: true,
    createdBy: { select: { id: true, firstName: true, lastName: true } },
    items: { include: { product: true } },
  } satisfies Prisma.StockTransferInclude;

  async findAllByTenant(
    tenantId: string,
    filters: FilterStockTransfersDto = {},
  ) {
    const where: Prisma.StockTransferWhereInput = { tenantId };
    if (filters.status) where.status = filters.status;
    const search = filters.search?.trim();
    if (search) {
      where.OR = [
        { transferNumber: { contains: search, mode: 'insensitive' } },
        { comment: { contains: search, mode: 'insensitive' } },
      ];
    }
    return findListPage(
      filters,
      (paging) =>
        this.prisma.stockTransfer.findMany({
          where,
          ...paging,
          include: StockTransfersService.INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        }),
      () => this.prisma.stockTransfer.count({ where }),
    );
  }

  async findById(tenantId: string, id: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: StockTransfersService.INCLUDE,
    });
    if (!transfer) throw new NotFoundException('Stock Transfer not found');
    return transfer;
  }

  /**
   * Cancel a stock transfer (DRAFT, IN_TRANSIT, or RECEIVED) with rollback
   * guardrails, FIFO batch restoration, and journal storno entries.
   */
  async cancelTransfer(
    tenantId: string,
    id: string,
    userId: string,
    locale: AppLocale = 'uz',
  ) {
    const tr = (uz: string, ru: string) => (locale === 'ru' ? ru : uz);
    const productLabel = (name: unknown, fallback: string): string => {
      if (!name) return fallback;
      if (typeof name === 'string') return name;
      const obj = name as Record<string, string>;
      return obj[locale] || obj.uz || obj.ru || fallback;
    };

    const cancelled = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`
        SELECT "status" FROM "stock_transfers"
        WHERE "id" = ${id} AND "tenant_id" = ${tenantId}
        FOR UPDATE
      `);
      if (lockedRows.length === 0) {
        throw new NotFoundException(
          tr("Ko'chirish hujjati topilmadi", 'Документ перемещения не найден'),
        );
      }

      const transfer = await tx.stockTransfer.findFirst({
        where: { id, tenantId },
        include: {
          sourceWarehouse: true,
          targetWarehouse: true,
          items: { include: { product: true } },
        },
      });
      if (!transfer) {
        throw new NotFoundException(
          tr("Ko'chirish hujjati topilmadi", 'Документ перемещения не найден'),
        );
      }

      if (transfer.status === 'CANCELLED') {
        throw new BadRequestException(
          tr(
            "Ushbu ko'chirish hujjati allaqachon bekor qilingan",
            'Этот документ перемещения уже отменён',
          ),
        );
      }

      if (transfer.status === 'DRAFT') {
        return tx.stockTransfer.update({
          where: { tenantId, id },
          data: { status: 'CANCELLED' },
          include: StockTransfersService.INCLUDE,
        });
      }

      // Check accounting periods for both shipment and (if received) receipt dates.
      await assertPeriodOpen(tx, tenantId, transfer.transferDate, 'cancel');
      if (transfer.status === 'RECEIVED' && transfer.receivedAt) {
        await assertPeriodOpen(tx, tenantId, transfer.receivedAt, 'cancel');
      }

      // If received at target warehouse, verify target batches have not been
      // consumed, then remove those batches and decrement target stock.
      if (transfer.status === 'RECEIVED') {
        const deletedBatchIds = new Set<string>();
        const targetBatchesToDelete: Array<{
          id: string;
          productId: string;
          initialQty: number;
          remainingQty: number;
          productName: unknown;
        }> = [];
        const targetQtyByProduct = new Map<string, number>();

        for (const item of transfer.items) {
          const shippedLayers = await tx.batchConsumption.findMany({
            where: { tenantId, stockTransferItemId: item.id },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
          const expectedBatchNumbers = shippedLayers.map(
            (_, index) => `${transfer.transferNumber}-${index + 1}`,
          );
          if (expectedBatchNumbers.length > 0) {
            const batches = await tx.productBatch.findMany({
              where: {
                tenantId,
                warehouseId: transfer.targetWarehouseId,
                productId: item.productId,
                receiptId: null,
                productionDocumentId: null,
                openingBalanceLineId: null,
                batchNumber: { in: expectedBatchNumbers },
              },
              include: { product: { select: { name: true } } },
            });

            for (const batch of batches) {
              if (deletedBatchIds.has(batch.id)) continue;
              deletedBatchIds.add(batch.id);
              targetBatchesToDelete.push({
                id: batch.id,
                productId: batch.productId,
                initialQty: Number(batch.initialQty),
                remainingQty: Number(batch.remainingQty),
                productName: batch.product?.name,
              });
            }

            const foundQty = batches.reduce(
              (sum, b) => sum + Number(b.initialQty),
              0,
            );
            const shippedQty = shippedLayers.reduce(
              (sum, l) => sum + Number(l.quantity),
              0,
            );
            if (foundQty + 0.0005 < shippedQty) {
              throw new BadRequestException(
                tr(
                  `Ko'chirishni bekor qilib bo'lmaydi: "${productLabel(item.product?.name, item.productId)}" uchun kiruvchi ombordagi partiya topilmadi`,
                  `Нельзя отменить перемещение: не найдена партия на складе-получателе для «${productLabel(item.product?.name, item.productId)}»`,
                ),
              );
            }
          }

          targetQtyByProduct.set(
            item.productId,
            Math.round(
              ((targetQtyByProduct.get(item.productId) ?? 0) +
                Number(item.quantity)) *
                1000,
            ) / 1000,
          );
        }

        const used = targetBatchesToDelete.filter(
          (b) => b.remainingQty + 0.0005 < b.initialQty,
        );
        if (used.length > 0) {
          const names = used
            .map(
              (b) =>
                `${productLabel(b.productName, b.productId)} (${Math.round((b.initialQty - b.remainingQty) * 1000) / 1000})`,
            )
            .join(', ');
          throw new BadRequestException(
            tr(
              `Ko'chirishni bekor qilib bo'lmaydi: kiruvchi ombordagi tovar allaqachon ishlatilgan (sotuv, ishlab chiqarish yoki qayta ko'chirish): ${names}. Avval o'sha hujjatlarni bekor qiling.`,
              `Нельзя отменить перемещение: товар на складе-получателе уже использован (продажа, производство или повторное перемещение): ${names}. Сначала отмените эти документы.`,
            ),
          );
        }

        for (const [productId, qty] of targetQtyByProduct.entries()) {
          const targetStock = await tx.stockLevel.findUnique({
            where: {
              tenantId_warehouseId_productId: {
                tenantId,
                warehouseId: transfer.targetWarehouseId,
                productId,
              },
            },
          });
          if (!targetStock || Number(targetStock.quantity) + 0.0005 < qty) {
            const sample = transfer.items.find(
              (i) => i.productId === productId,
            );
            throw new BadRequestException(
              tr(
                `Ko'chirishni bekor qilib bo'lmaydi: "${productLabel(sample?.product?.name, productId)}" bo'yicha kiruvchi omborda yetarli qoldiq yo'q`,
                `Нельзя отменить перемещение: недостаточно остатка на складе-получателе для «${productLabel(sample?.product?.name, productId)}»`,
              ),
            );
          }
          await tx.stockLevel.update({
            where: { tenantId, id: targetStock.id },
            data: {
              quantity: Math.max(
                0,
                Math.round((Number(targetStock.quantity) - qty) * 1000) / 1000,
              ),
            },
          });
        }

        if (targetBatchesToDelete.length > 0) {
          await tx.productBatch.deleteMany({
            where: {
              tenantId,
              id: { in: targetBatchesToDelete.map((b) => b.id) },
            },
          });
        }
      }

      // Restore source warehouse stock levels and FIFO batches
      for (const item of transfer.items) {
        const qty = Number(item.quantity);
        await restoreBatchConsumptions(tx, tenantId, {
          stockTransferItemId: item.id,
        });
        await tx.stockLevel.upsert({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: transfer.sourceWarehouseId,
              productId: item.productId,
            },
          },
          update: { quantity: { increment: qty } },
          create: {
            tenantId,
            warehouseId: transfer.sourceWarehouseId,
            productId: item.productId,
            quantity: qty,
          },
        });
      }

      // Reverse all active journal entries (ship and, if received, receive)
      await this.journalService.reverseEntriesForSource(
        tx,
        tenantId,
        'StockTransfer',
        id,
        'cancel',
      );

      return tx.stockTransfer.update({
        where: { tenantId, id },
        data: { status: 'CANCELLED' },
        include: StockTransfersService.INCLUDE,
      });
    });

    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'StockTransfer',
      entityId: cancelled.id,
      action: 'UPDATE',
      newValue: {
        status: 'CANCELLED',
        transferNumber: cancelled.transferNumber,
      },
    });

    return cancelled;
  }

  /**
   * Delete draft stock transfer
   */
  async deleteTransfer(tenantId: string, id: string, userId: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
    });

    if (!transfer) {
      throw new NotFoundException('Stock Transfer not found');
    }

    if (transfer.status !== 'DRAFT') {
      throw new BadRequestException(
        "Faqat 'DRAFT' (qoralama) holatidagi ko'chirishlarni o'chirish mumkin",
      );
    }

    await this.prisma.stockTransferItem.deleteMany({
      where: { transfer: { tenantId }, transferId: id },
    });

    await this.prisma.stockTransfer.delete({
      where: { tenantId, id },
    });

    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'StockTransfer',
      entityId: id,
      action: 'DELETE',
      oldValue: { transferNumber: transfer.transferNumber },
      newValue: null,
    });

    return { success: true, message: "O'tkazma muvaffaqiyatli o'chirildi" };
  }

  private async generateTransferNumber(tenantId: string): Promise<string> {
    return nextDocumentNumber(this.prisma, tenantId, 'STOCK_TRANSFER');
  }
}
