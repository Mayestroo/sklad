import type { Prisma } from '@prisma/client';
import type {
  BatchConsumerType,
  PurchaseReceiptConsumer,
  PurchaseReceiptDependencies,
} from '../../../../shared/types/purchases';
import type { TranslatableField } from '../../../../shared/types/i18n';
import type { AppLocale } from '../../common/decorators/current-locale.decorator';

type DbClient = Pick<
  Prisma.TransactionClient,
  'productBatch' | 'batchConsumption' | 'productionMaterialBatch'
>;

type LocalizedName =
  TranslatableField | Record<string, string> | string | null | undefined;

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function formatQty(value: number): string {
  const rounded = roundQty(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function productLabel(
  name: LocalizedName,
  fallback: string,
  locale: AppLocale,
): string {
  if (!name) return fallback;
  if (typeof name === 'string') return name;
  const map = name as Record<string, string | undefined>;
  return map[locale] || map.uz || map.ru || fallback;
}

function consumerTypeLabel(
  type: BatchConsumerType,
  docType: string | null | undefined,
  locale: AppLocale,
): string {
  if (locale === 'ru') {
    switch (type) {
      case 'SALES_INVOICE':
        return 'Продажа';
      case 'PRODUCTION':
        return 'Производство';
      case 'STOCK_TRANSFER':
        return 'Перемещение';
      case 'INVENTORY_DOCUMENT':
        return docType === 'STOCKTAKING'
          ? 'Инвентаризация'
          : 'Складское списание';
      case 'PURCHASE_RETURN':
        return 'Возврат поставщику';
      default:
        return 'Расход';
    }
  }
  switch (type) {
    case 'SALES_INVOICE':
      return 'Sotuv';
    case 'PRODUCTION':
      return 'Ishlab chiqarish';
    case 'STOCK_TRANSFER':
      return "Ko'chirish";
    case 'INVENTORY_DOCUMENT':
      return docType === 'STOCKTAKING' ? 'Inventarizatsiya' : 'Ombor chiqimi';
    case 'PURCHASE_RETURN':
      return 'Yetkazib beruvchiga qaytarish';
    default:
      return 'Chiqim';
  }
}

function consumerHref(
  type: BatchConsumerType,
  documentId: string | null,
  documentNumber: string | null,
): string | null {
  switch (type) {
    case 'SALES_INVOICE':
      return documentId ? `/sales/${documentId}` : '/sales';
    case 'PRODUCTION':
      return documentNumber
        ? `/production?tab=documents&search=${encodeURIComponent(documentNumber)}`
        : '/production';
    case 'STOCK_TRANSFER':
      return '/inventory/transfers';
    case 'INVENTORY_DOCUMENT':
      return '/inventory/documents';
    case 'PURCHASE_RETURN':
      return documentId
        ? `/purchases/returns/${documentId}`
        : '/purchases/returns';
    default:
      return null;
  }
}

/**
 * Finds all downstream documents that consumed inventory from a purchase
 * receipt's batches (sales, production, transfers, outbound inventory docs,
 * purchase returns).
 */
export async function findReceiptBatchDependencies(
  db: DbClient,
  tenantId: string,
  receiptId: string,
): Promise<PurchaseReceiptDependencies> {
  if (typeof db.productBatch?.findMany !== 'function') {
    return { hasUsedBatches: false, usedItems: [], consumers: [] };
  }

  const batches = await db.productBatch.findMany({
    where: { tenantId, receiptId },
    include: { product: { select: { name: true } } },
  });

  const usedBatches = (batches ?? []).filter(
    (batch) => Number(batch.remainingQty) + 0.0005 < Number(batch.initialQty),
  );

  if (usedBatches.length === 0) {
    return { hasUsedBatches: false, usedItems: [], consumers: [] };
  }

  const usedBatchIds = usedBatches.map((b) => b.id);
  const batchProductMap = new Map(
    usedBatches.map((b) => [
      b.id,
      {
        productId: b.productId,
        productName: (b.product?.name ??
          null) as PurchaseReceiptConsumer['productName'],
      },
    ]),
  );

  // Aggregate total used quantity per product
  const usedByProduct = new Map<
    string,
    {
      productId: string;
      productName: PurchaseReceiptConsumer['productName'];
      usedQuantity: number;
    }
  >();
  for (const batch of usedBatches) {
    const usedQty = roundQty(
      Number(batch.initialQty) - Number(batch.remainingQty),
    );
    const existing = usedByProduct.get(batch.productId);
    if (existing) {
      existing.usedQuantity = roundQty(existing.usedQuantity + usedQty);
    } else {
      usedByProduct.set(batch.productId, {
        productId: batch.productId,
        productName: (batch.product?.name ??
          null) as PurchaseReceiptConsumer['productName'],
        usedQuantity: usedQty,
      });
    }
  }

  // Group consumptions by (type, documentId, productId) so one document with
  // multiple consumed batches from the same receipt appears once with its total.
  const consumersMap = new Map<string, PurchaseReceiptConsumer>();

  const addConsumer = (
    type: BatchConsumerType,
    documentId: string | null,
    documentNumber: string | null,
    documentDate: Date | null | undefined,
    status: string | null,
    docType: string | null,
    batchId: string,
    quantity: number,
  ) => {
    const meta = batchProductMap.get(batchId);
    if (!meta || quantity <= 0) return;

    const key = `${type}:${documentId ?? 'none'}:${meta.productId}`;
    const existing = consumersMap.get(key);
    if (existing) {
      existing.quantity = roundQty(existing.quantity + quantity);
    } else {
      consumersMap.set(key, {
        type,
        documentId,
        documentNumber,
        documentDate: documentDate ? documentDate.toISOString() : null,
        status,
        docType,
        productId: meta.productId,
        productName: meta.productName,
        quantity: roundQty(quantity),
        href: consumerHref(type, documentId, documentNumber),
        cancellable:
          type === 'SALES_INVOICE' ||
          type === 'PRODUCTION' ||
          type === 'STOCK_TRANSFER' ||
          type === 'INVENTORY_DOCUMENT' ||
          type === 'PURCHASE_RETURN',
      });
    }
  };

  if (typeof db.batchConsumption?.findMany === 'function') {
    const consumptions = await db.batchConsumption.findMany({
      where: { tenantId, batchId: { in: usedBatchIds } },
      include: {
        salesInvoiceItem: {
          include: {
            invoice: {
              select: {
                id: true,
                invoiceNumber: true,
                invoiceDate: true,
                status: true,
              },
            },
          },
        },
        purchaseReturnItem: {
          include: {
            return: {
              select: {
                id: true,
                returnNumber: true,
                returnDate: true,
                status: true,
              },
            },
          },
        },
        inventoryDocumentItem: {
          include: {
            document: {
              select: {
                id: true,
                docNumber: true,
                docDate: true,
                docType: true,
                docStatus: true,
              },
            },
          },
        },
        stockTransferItem: {
          include: {
            transfer: {
              select: {
                id: true,
                transferNumber: true,
                transferDate: true,
                status: true,
              },
            },
          },
        },
      },
    });

    for (const c of consumptions ?? []) {
      const qty = Number(c.quantity);
      if (c.salesInvoiceItem?.invoice) {
        const inv = c.salesInvoiceItem.invoice;
        addConsumer(
          'SALES_INVOICE',
          inv.id,
          inv.invoiceNumber,
          inv.invoiceDate,
          inv.status,
          null,
          c.batchId,
          qty,
        );
      } else if (c.purchaseReturnItem?.return) {
        const ret = c.purchaseReturnItem.return;
        addConsumer(
          'PURCHASE_RETURN',
          ret.id,
          ret.returnNumber,
          ret.returnDate,
          ret.status,
          null,
          c.batchId,
          qty,
        );
      } else if (c.inventoryDocumentItem?.document) {
        const doc = c.inventoryDocumentItem.document;
        addConsumer(
          'INVENTORY_DOCUMENT',
          doc.id,
          doc.docNumber,
          doc.docDate,
          doc.docStatus,
          doc.docType,
          c.batchId,
          qty,
        );
      } else if (c.stockTransferItem?.transfer) {
        const tr = c.stockTransferItem.transfer;
        addConsumer(
          'STOCK_TRANSFER',
          tr.id,
          tr.transferNumber,
          tr.transferDate,
          tr.status,
          null,
          c.batchId,
          qty,
        );
      }
    }
  }

  if (typeof db.productionMaterialBatch?.findMany === 'function') {
    const prodConsumptions = await db.productionMaterialBatch.findMany({
      where: {
        batchId: { in: usedBatchIds },
        batch: { tenantId },
      },
      include: {
        line: {
          include: {
            productionDocument: {
              select: {
                id: true,
                docNumber: true,
                docDate: true,
                status: true,
              },
            },
          },
        },
      },
    });

    for (const pc of prodConsumptions ?? []) {
      const doc = pc.line?.productionDocument;
      if (!doc) continue;
      addConsumer(
        'PRODUCTION',
        doc.id,
        doc.docNumber,
        doc.docDate,
        doc.status,
        null,
        pc.batchId,
        Number(pc.quantity),
      );
    }
  }

  const consumers = [...consumersMap.values()].sort((a, b) => {
    const da = a.documentDate ?? '';
    const dbDate = b.documentDate ?? '';
    return (
      da.localeCompare(dbDate) ||
      (a.documentNumber ?? '').localeCompare(b.documentNumber ?? '')
    );
  });

  return {
    hasUsedBatches: true,
    usedItems: [...usedByProduct.values()],
    consumers,
  };
}

/**
 * Formats a localized human-readable error message listing the consumed items
 * and exact downstream documents when a purchase receipt cannot be unposted.
 */
export function formatReceiptUsedErrorMessage(
  deps: PurchaseReceiptDependencies,
  locale: AppLocale,
): string {
  const itemSummaries = deps.usedItems.map((item) => {
    const name = productLabel(item.productName, item.productId, locale);
    const docs = deps.consumers
      .filter((c) => c.productId === item.productId)
      .map((c) =>
        `${consumerTypeLabel(c.type, c.docType, locale)} ${c.documentNumber ?? ''} (${formatQty(c.quantity)})`.trim(),
      );
    if (docs.length > 0) {
      return `${name} (${formatQty(item.usedQuantity)}): ${docs.join(', ')}`;
    }
    return `${name} (${formatQty(item.usedQuantity)})`;
  });

  const joined = itemSummaries.join('; ');
  if (locale === 'ru') {
    return `Нельзя отменить закупку: товар/сырьё из этого прихода уже использовано: ${joined}. Сначала отмените указанные документы.`;
  }
  return `Xaridni bekor qilib bo'lmaydi: ushbu kirimdagi tovar/xomashyo allaqachon ishlatilgan: ${joined}. Avval o'sha hujjatlarni bekor qiling.`;
}
