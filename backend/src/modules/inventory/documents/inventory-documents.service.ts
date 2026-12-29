import { findListPage } from '../../../common/http/list-page';
import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import { InventoryDocType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/prisma';
import { AuditService } from '../../audit/audit.service';
import { JournalService } from '../../accounting/journal/journal.service';
import { CreateInventoryDocDto, FilterInventoryDocsDto } from '../dto';
import {
  consumeFifoBatches,
  createFifoBatch,
  restoreBatchConsumptions,
} from '../fifo/fifo-batches';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { assertPeriodOpen } from '../../../common/accounting-period/period-lock';
import type { AppLocale } from '../../../common/decorators/current-locale.decorator';

@Injectable()
export class InventoryDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly journalService: JournalService,
  ) {}

  /**
   * Post Inventory Document (INBOUND, OUTBOUND, STOCKTAKING)
   * Executes atomic stock balance updates.
   */
  async createAndPostDocument(
    tenantId: string,
    dto: CreateInventoryDocDto,
    userId: string,
  ) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: dto.warehouseId, tenantId },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }
    if (dto.items.length === 0) {
      throw new BadRequestException('Kamida bitta tovar qo‘shing');
    }
    // A counted 0 is a valid stocktake line; moving nothing in or out is not.
    if (
      dto.docType !== 'STOCKTAKING' &&
      dto.items.some((item) => !(item.quantity > 0))
    ) {
      throw new BadRequestException('Miqdor 0 dan katta bo‘lishi kerak');
    }
    await assertTenantOwned(this.prisma, tenantId, {
      product: dto.items.map((item) => item.productId),
    });

    const docNumber = await this.generateDocNumber(tenantId, dto.docType);

    // Atomic Prisma Transaction: stock levels, FIFO batches and the journal
    // entry commit together, or not at all.
    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Document header; lines are added one by one so each line's id is
      //    known when its batch consumption is recorded.
      const doc = await tx.inventoryDocument.create({
        data: {
          tenantId,
          warehouseId: dto.warehouseId,
          docNumber,
          docType: dto.docType,
          docStatus: 'POSTED',
          comment: dto.comment,
          totalAmount: 0,
          createdById: userId,
        },
      });

      let totalAmount = 0;
      for (const [index, item] of dto.items.entries()) {
        const existingStock = await tx.stockLevel.findUnique({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: dto.warehouseId,
              productId: item.productId,
            },
          },
        });
        const currentQuantity = existingStock
          ? Number(existingStock.quantity)
          : 0;

        // 2. Stock movement of this line (STOCKTAKING: counted - book)
        let delta: number;
        if (dto.docType === 'INBOUND') {
          delta = item.quantity;
        } else if (dto.docType === 'OUTBOUND') {
          if (currentQuantity < item.quantity) {
            throw new BadRequestException(
              `Insufficient stock for product ID ${item.productId}. Current: ${currentQuantity}, requested: ${item.quantity}`,
            );
          }
          delta = -item.quantity;
        } else {
          delta = Math.round((item.quantity - currentQuantity) * 1000) / 1000;
        }

        let unitPrice = item.unitPrice;
        let lineTotal = item.quantity * item.unitPrice;
        const line = await tx.inventoryDocumentItem.create({
          data: {
            documentId: doc.id,
            productId: item.productId,
            quantity: item.quantity,
            unitPrice,
            totalPrice: lineTotal,
          },
        });

        // 3. FIFO cost layers: goods in become a batch at the line price,
        //    goods out consume the oldest batches at their cost.
        if (delta > 0) {
          await createFifoBatch(tx, {
            tenantId,
            warehouseId: dto.warehouseId,
            productId: item.productId,
            quantity: delta,
            unitCost: item.unitPrice,
            batchNumber: `${docNumber}-${index + 1}`,
          });
        } else if (delta < 0) {
          const allocation = await consumeFifoBatches(tx, {
            tenantId,
            warehouseId: dto.warehouseId,
            productId: item.productId,
            quantity: -delta,
            source: { inventoryDocumentItemId: line.id },
          });
          if (dto.docType === 'OUTBOUND') {
            // Goods leave at what they cost, not at a typed-in price.
            unitPrice = allocation.unitCost;
            lineTotal = allocation.totalCost;
            await tx.inventoryDocumentItem.update({
              where: { document: { tenantId }, id: line.id },
              data: { unitPrice, totalPrice: lineTotal },
            });
          }
        }
        totalAmount += lineTotal;

        await tx.stockLevel.upsert({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: dto.warehouseId,
              productId: item.productId,
            },
          },
          update: { quantity: currentQuantity + delta },
          create: {
            tenantId,
            warehouseId: dto.warehouseId,
            productId: item.productId,
            quantity: currentQuantity + delta,
          },
        });
      }

      const posted = await tx.inventoryDocument.update({
        where: { tenantId, id: doc.id },
        data: { totalAmount: Math.round(totalAmount * 100) / 100 },
        include: {
          items: {
            include: { product: true },
          },
        },
      });

      // 4. Inbound documents post Dt 2910 / Kt 6010 in the same transaction
      if (dto.docType === 'INBOUND') {
        await this.journalService.autoPostInboundDoc(tenantId, posted, tx);
      }

      return posted;
    });

    // 4. Record Audit Log
    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'InventoryDocument',
      entityId: result.id,
      action: 'CREATE',
      newValue: {
        docNumber,
        docType: dto.docType,
        totalAmount: result.totalAmount,
      },
    });

    return result;
  }

  /**
   * Cancel a posted inventory document (INBOUND, OUTBOUND, STOCKTAKING):
   * restores consumed batches, removes unconsumed inbound/surplus batches
   * (refusing if already used), updates stock levels, and posts storno entries.
   */
  async cancelDocument(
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

    const result = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<{ doc_status: string }[]>(
        Prisma.sql`
          SELECT "doc_status" FROM "inventory_documents"
          WHERE "id" = ${id} AND "tenant_id" = ${tenantId}
          FOR UPDATE
        `,
      );
      if (lockedRows.length === 0) {
        throw new NotFoundException(
          tr('Ombor hujjati topilmadi', 'Складской документ не найден'),
        );
      }

      const doc = await tx.inventoryDocument.findFirst({
        where: { id, tenantId },
        include: {
          warehouse: true,
          createdBy: { select: { id: true, firstName: true, lastName: true } },
          items: { include: { product: true } },
        },
      });
      if (!doc) {
        throw new NotFoundException(
          tr('Ombor hujjati topilmadi', 'Складской документ не найден'),
        );
      }

      if (doc.docStatus !== 'POSTED') {
        throw new BadRequestException(
          tr(
            'Faqat tasdiqlangan ombor hujjatini bekor qilish mumkin',
            'Можно отменить только проведённый складской документ',
          ),
        );
      }

      await assertPeriodOpen(tx, tenantId, doc.docDate, 'cancel');

      // 1. Check any inbound / stocktake-surplus batches created by this doc.
      const possibleBatchNumbers = doc.items.map(
        (_, index) => `${doc.docNumber}-${index + 1}`,
      );
      const productIds = [...new Set(doc.items.map((item) => item.productId))];
      const createdBatches =
        possibleBatchNumbers.length > 0 && productIds.length > 0
          ? await tx.productBatch.findMany({
              where: {
                tenantId,
                warehouseId: doc.warehouseId,
                productId: { in: productIds },
                receiptId: null,
                productionDocumentId: null,
                openingBalanceLineId: null,
                batchNumber: { in: possibleBatchNumbers },
              },
              include: { product: { select: { name: true } } },
            })
          : [];

      const usedBatches = createdBatches.filter(
        (b) => Number(b.remainingQty) + 0.0005 < Number(b.initialQty),
      );
      if (usedBatches.length > 0) {
        const names = usedBatches
          .map(
            (b) =>
              `${productLabel(b.product?.name, b.productId)} (${Math.round((Number(b.initialQty) - Number(b.remainingQty)) * 1000) / 1000})`,
          )
          .join(', ');
        throw new BadRequestException(
          tr(
            `Ombor hujjatini bekor qilib bo'lmaydi: ushbu kirim partiyalaridagi tovar allaqachon ishlatilgan: ${names}. Avval o'sha hujjatlarni bekor qiling.`,
            `Нельзя отменить складской документ: товар из созданных партий уже использован: ${names}. Сначала отмените эти документы.`,
          ),
        );
      }

      // Remove unconsumed inbound/surplus batches and decrement stock levels.
      const removeQtyByProduct = new Map<string, number>();
      for (const batch of createdBatches) {
        const qty = Number(batch.initialQty);
        removeQtyByProduct.set(
          batch.productId,
          Math.round(
            ((removeQtyByProduct.get(batch.productId) ?? 0) + qty) * 1000,
          ) / 1000,
        );
      }
      for (const [productId, qty] of removeQtyByProduct.entries()) {
        const stockLevel = await tx.stockLevel.findUnique({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId: doc.warehouseId,
              productId,
            },
          },
        });
        if (!stockLevel || Number(stockLevel.quantity) + 0.0005 < qty) {
          const sample = doc.items.find((i) => i.productId === productId);
          throw new BadRequestException(
            tr(
              `Ombor hujjatini bekor qilib bo'lmaydi: "${productLabel(sample?.product?.name, productId)}" bo'yicha omborda yetarli qoldiq yo'q`,
              `Нельзя отменить складской документ: недостаточно остатка на складе для «${productLabel(sample?.product?.name, productId)}»`,
            ),
          );
        }
        await tx.stockLevel.update({
          where: { tenantId, id: stockLevel.id },
          data: {
            quantity: Math.max(
              0,
              Math.round((Number(stockLevel.quantity) - qty) * 1000) / 1000,
            ),
          },
        });
      }
      if (createdBatches.length > 0) {
        await tx.productBatch.deleteMany({
          where: { tenantId, id: { in: createdBatches.map((b) => b.id) } },
        });
      }

      // 2. Restore any outbound / stocktake-shortage batch consumptions.
      for (const item of doc.items) {
        const restored = await restoreBatchConsumptions(tx, tenantId, {
          inventoryDocumentItemId: item.id,
        });
        if (restored > 0) {
          await tx.stockLevel.upsert({
            where: {
              tenantId_warehouseId_productId: {
                tenantId,
                warehouseId: doc.warehouseId,
                productId: item.productId,
              },
            },
            update: { quantity: { increment: restored } },
            create: {
              tenantId,
              warehouseId: doc.warehouseId,
              productId: item.productId,
              quantity: restored,
            },
          });
        }
      }

      // 3. Reverse journal entries (for INBOUND; no-op when none exist).
      await this.journalService.reverseEntriesForSource(
        tx,
        tenantId,
        'InventoryDocument',
        id,
        'cancel',
      );

      // 4. Mark cancelled.
      return tx.inventoryDocument.update({
        where: { tenantId, id },
        data: { docStatus: 'CANCELLED' },
        include: {
          warehouse: true,
          createdBy: { select: { id: true, firstName: true, lastName: true } },
          items: { include: { product: true } },
        },
      });
    });

    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'InventoryDocument',
      entityId: result.id,
      action: 'UPDATE',
      newValue: { docNumber: result.docNumber, docStatus: 'CANCELLED' },
    });

    return result;
  }

  async findAllByTenant(
    tenantId: string,
    filters: FilterInventoryDocsDto = {},
  ) {
    const where: Prisma.InventoryDocumentWhereInput = { tenantId };
    if (filters.type) {
      where.docType = filters.type;
    }
    if (filters.warehouseId) {
      where.warehouseId = filters.warehouseId;
    }

    return findListPage(
      filters,
      (paging) =>
        this.prisma.inventoryDocument.findMany({
          where,
          ...paging,
          include: {
            warehouse: true,
            createdBy: {
              select: { id: true, firstName: true, lastName: true },
            },
            items: {
              include: { product: true },
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        }),
      () => this.prisma.inventoryDocument.count({ where }),
    );
  }

  /**
   * The tenant's documents per type, across the whole list, for the type
   * tabs of the paged list. Every type is present (0 when none).
   */
  async countByType(
    tenantId: string,
  ): Promise<Record<InventoryDocType, number>> {
    const groups = await this.prisma.inventoryDocument.groupBy({
      by: ['docType'],
      where: { tenantId },
      _count: { _all: true },
    });
    const counts = Object.fromEntries(
      Object.values(InventoryDocType).map((type) => [type, 0]),
    ) as Record<InventoryDocType, number>;
    for (const group of groups) counts[group.docType] = group._count._all;
    return counts;
  }

  async findById(tenantId: string, id: string) {
    const doc = await this.prisma.inventoryDocument.findFirst({
      where: { id, tenantId },
      include: {
        warehouse: true,
        createdBy: {
          select: { id: true, firstName: true, lastName: true },
        },
        items: {
          include: { product: true },
        },
      },
    });

    if (!doc) {
      throw new NotFoundException('Inventory document not found');
    }

    return doc;
  }

  private async generateDocNumber(
    tenantId: string,
    docType: string,
  ): Promise<string> {
    return nextDocumentNumber(
      this.prisma,
      tenantId,
      docType === 'INBOUND'
        ? 'INVENTORY_INBOUND'
        : docType === 'OUTBOUND'
          ? 'INVENTORY_OUTBOUND'
          : 'INVENTORY_STOCKTAKE',
    );
  }
}
