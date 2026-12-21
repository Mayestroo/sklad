import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter } from 'events';
import { createHash, randomUUID } from 'crypto';
import {
  CounterpartySettlementSide,
  Prisma,
  ProductType,
  PurchaseDocStatus,
  PurchasePaymentStatus,
  PurchaseReturnStatus,
  UnitOfMeasure,
} from '@prisma/client';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import {
  isSupportedCurrency,
  SUPPORTED_CURRENCIES,
} from '../../../common/validators/currency.validator';
import { requireExchangeRateForCurrency } from '../../../common/utils/transaction-exchange-rate';
import { assertPeriodOpen } from '../../../common/accounting-period/period-lock';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import { JournalService } from '../../accounting/journal/journal.service';
import type { JournalLineDto } from '../../accounting/dto';
import { DashboardCacheService } from '../../dashboard/dashboard-cache.service';
import { catalogCostFromUzs } from '../../inventory/products/catalog-cost';
import { refreshEstimatedCosts } from '../../production/estimated-cost';
import { asJson } from '../../../common/utils/json-column';
import { LEDGER_CURRENCY } from '../../../../../shared/constants/currency';
import {
  buildProductDisplayName,
  DEFAULT_NAME_TEMPLATE,
  guessColumnMapping,
} from '../../../../../shared/purchases/import-normalizer';
import type {
  CanonicalUnitCode,
  ImportDuplicateWarning,
  ImportExtraLabels,
  ImportFieldKey,
  ImportMatchStatus,
  ImportNameTemplatePart,
  ImportPreviewResponse,
  ImportPreviewRow,
  ImportResultResponse,
  ImportRowMessage,
  ImportSessionStatus,
  ImportSessionSummary,
  ImportSettings,
} from '../../../../../shared/types/purchase-import';
import {
  extractRowsFromMatrix,
  generateSamplePurchaseWorkbook,
  parsePurchaseImportFile,
} from './purchase-import-parser';
import { PurchaseImportMatcherService } from './purchase-import-matcher.service';
import type {
  BulkUpdateImportRowsDto,
  ConfirmImportDto,
  SaveImportTemplateDto,
  UpdateImportMappingDto,
  UpdateImportRowDto,
  UpdateImportTemplateDto,
} from './dto/purchase-import.dto';

const ASYNC_THRESHOLD_ROWS = 2000;
const DEFAULT_PAGE_SIZE = 50;

function asStr(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function toUnitOfMeasure(code: string | null | undefined): UnitOfMeasure {
  const valid: Record<string, UnitOfMeasure> = {
    piece: UnitOfMeasure.piece,
    kg: UnitOfMeasure.kg,
    liter: UnitOfMeasure.liter,
    meter: UnitOfMeasure.meter,
    box: UnitOfMeasure.box,
    pack: UnitOfMeasure.pack,
  };
  return valid[code ?? ''] ?? UnitOfMeasure.piece;
}

function generateAutoSku(): string {
  return `IMP-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export interface PurchaseImportDomainEvent {
  type: 'purchase.received' | 'stock.changed' | 'entry.created';
  tenantId: string;
  receiptId: string;
  docNumber: string;
  timestamp: string;
}

@Injectable()
export class PurchaseImportService {
  private readonly logger = new Logger(PurchaseImportService.name);
  readonly events = new EventEmitter();

  constructor(
    private readonly prisma: PrismaService,
    private readonly matcher: PurchaseImportMatcherService,
    private readonly settlementService: CounterpartySettlementService,
    private readonly journalService: JournalService,
    private readonly dashboardCache: DashboardCacheService,
  ) {}

  private async canUserCreateProducts(
    tenantId: string,
    userRoles?: string[],
  ): Promise<boolean> {
    if (!userRoles || userRoles.length === 0) return true;
    if (
      userRoles.includes('super_admin') ||
      userRoles.includes('company_admin')
    ) {
      return true;
    }
    const company = await this.prisma.company.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const settings =
      (company?.settings as Record<string, unknown> | null) ?? {};
    const purchasesCfg =
      (settings.purchases as Record<string, unknown> | undefined) ?? {};
    if (
      userRoles.includes('warehouse_manager') &&
      purchasesCfg.allowWarehouseCreateProductsOnImport === false
    ) {
      return false;
    }
    return true;
  }

  async downloadSample(locale: 'uz' | 'ru' = 'uz'): Promise<Buffer> {
    return generateSamplePurchaseWorkbook(locale);
  }

  // ─── 1. UPLOAD & CREATE STAGING SESSION ───────────────────────

  async uploadAndCreateSession(
    tenantId: string,
    userId: string | undefined,
    userRoles: string[] | undefined,
    file: Express.Multer.File,
    options: { supplierId?: string | null; warehouseId?: string | null },
  ): Promise<ImportSessionSummary> {
    if (!file || !file.buffer) {
      throw new BadRequestException('Fayl yuklanmadi / Файл не загружен');
    }

    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const supplierId = options.supplierId?.trim() || null;
    const warehouseId = options.warehouseId?.trim() || null;

    if (supplierId) {
      await assertTenantOwned(this.prisma, tenantId, {
        counterparty: supplierId,
      });
    }
    if (warehouseId) {
      await assertTenantOwned(this.prisma, tenantId, {
        warehouse: warehouseId,
      });
    }

    // Check if supplier has a saved template to auto-apply
    const template = supplierId
      ? await this.prisma.purchaseImportTemplate.findFirst({
          where: { tenantId, supplierId },
          orderBy: { updatedAt: 'desc' },
        })
      : null;

    const parsed = await parsePurchaseImportFile(
      file.buffer,
      file.originalname,
      template?.sheetName ?? null,
    );

    const headerRow =
      template?.headerRow && template.headerRow <= parsed.rows.length
        ? template.headerRow
        : parsed.suggestedHeaderRow;

    const extracted = extractRowsFromMatrix(parsed.rows, headerRow);

    const columnMap: Record<string, ImportFieldKey> =
      template?.columnMap &&
      typeof template.columnMap === 'object' &&
      Object.keys(template.columnMap).length > 0
        ? (template.columnMap as Record<string, ImportFieldKey>)
        : guessColumnMapping(extracted.headers);

    const nameTemplate: ImportNameTemplatePart[] = Array.isArray(
      template?.nameTemplate,
    )
      ? (template.nameTemplate as ImportNameTemplatePart[])
      : [...DEFAULT_NAME_TEMPLATE];

    const extraLabels: ImportExtraLabels =
      (template?.extraLabels as ImportExtraLabels | null) ?? {};

    const settings: ImportSettings = {
      currency: template?.currency ?? undefined,
      vatIncluded: template?.vatIncluded ?? false,
      defaultUnit:
        (template?.defaultUnit as CanonicalUnitCode | null) ?? 'piece',
      defaultProductType:
        (template?.defaultProductType as 'PRODUCT' | 'RAW_MATERIAL' | null) ??
        'PRODUCT',
      defaultCategoryId: template?.categoryId ?? null,
      priceSource: 'unitPrice',
      priceVarianceThresholdPercent: 20,
      synonyms:
        (template?.synonyms as Record<string, string> | null) ?? undefined,
    };

    const isLarge = extracted.dataRows.length > ASYNC_THRESHOLD_ROWS;

    const session = await this.prisma.purchaseImportSession.create({
      data: {
        tenantId,
        userId: userId ?? null,
        supplierId,
        warehouseId,
        templateId: template?.id ?? null,
        status: isLarge ? 'PROCESSING' : 'READY',
        progress: isLarge ? 10 : 100,
        fileName: file.originalname,
        fileHash,
        fileMime:
          file.mimetype ||
          (file.originalname.toLowerCase().endsWith('.csv')
            ? 'text/csv'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
        fileSize: file.size || file.buffer.length,
        fileData: new Uint8Array(file.buffer),
        sheets: asJson(parsed.sheets),
        sheetName: parsed.sheetName,
        headerRow: extracted.headerRow,
        headers: asJson(extracted.headers),
        sampleRows: asJson(extracted.sampleRows),
        columnMap: asJson(columnMap),
        nameTemplate: asJson(nameTemplate),
        extraLabels: asJson(extraLabels),
        settings: asJson(settings),
        supplierDocNumber: parsed.supplierDocNumber,
        supplierDocDate: parsed.supplierDocDate
          ? new Date(parsed.supplierDocDate)
          : null,
        fileTotalAmount:
          extracted.fileTotalAmount !== null
            ? new Prisma.Decimal(extracted.fileTotalAmount)
            : null,
        totalRows: extracted.dataRows.length,
      },
    });

    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);

    if (isLarge) {
      // Background matching so the UI stays responsive with progress bar
      setImmediate(() => {
        this.runMatchingAndPersist(
          tenantId,
          session.id,
          extracted.dataRows,
          extracted.headers,
          columnMap,
          nameTemplate,
          settings,
          supplierId,
          canCreate,
        ).catch(async () => {
          await this.prisma.purchaseImportSession.update({
            where: { tenantId, id: session.id },
            data: { status: 'FAILED', progress: 0 },
          });
        });
      });
    } else {
      await this.runMatchingAndPersist(
        tenantId,
        session.id,
        extracted.dataRows,
        extracted.headers,
        columnMap,
        nameTemplate,
        settings,
        supplierId,
        canCreate,
      );
    }

    return this.buildSessionSummary(tenantId, session.id, canCreate);
  }

  private async runMatchingAndPersist(
    tenantId: string,
    sessionId: string,
    dataRows: Array<{ rowNo: number; cells: string[] }>,
    headers: string[],
    columnMap: Record<string, ImportFieldKey>,
    nameTemplate: ImportNameTemplatePart[],
    settings: ImportSettings,
    supplierId: string | null,
    canCreateProducts: boolean,
  ): Promise<void> {
    const isLarge = dataRows.length > ASYNC_THRESHOLD_ROWS;
    if (isLarge) {
      await this.prisma.purchaseImportSession.update({
        where: { tenantId, id: sessionId },
        data: { progress: 25 },
      });
    }

    const ctx = await this.matcher.buildContext(
      tenantId,
      supplierId,
      settings,
      canCreateProducts,
    );

    const matched = this.matcher.matchRows(
      dataRows,
      headers,
      columnMap,
      nameTemplate,
      ctx,
    );

    if (isLarge) {
      await this.prisma.purchaseImportSession.update({
        where: { tenantId, id: sessionId },
        data: { progress: 55 },
      });
    }

    const detectedCurrencies = Array.from(
      new Set(matched.map((r) => asStr(r.parsedJson.currency)).filter(Boolean)),
    );

    const counts = this.countStatuses(matched);

    await this.prisma.$transaction(async (tx) => {
      await tx.purchaseImportRow.deleteMany({
        where: { tenantId, sessionId },
      });

      const chunkSize = 250;
      for (let i = 0; i < matched.length; i += chunkSize) {
        const chunk = matched.slice(i, i + chunkSize);
        await tx.purchaseImportRow.createMany({
          data: chunk.map((r) => ({
            tenantId,
            sessionId,
            rowNo: r.rowNo,
            rawJson: r.rawJson,
            parsedJson: r.parsedJson as Prisma.InputJsonValue,
            displayName: r.displayName,
            normalizedName: r.normalizedName,
            matchStatus: r.matchStatus,
            productId: r.productId,
            candidates: r.candidates as unknown as Prisma.InputJsonValue,
            errors: r.errors as unknown as Prisma.InputJsonValue,
            warnings: r.warnings as unknown as Prisma.InputJsonValue,
            excluded: r.excluded,
          })),
        });
        if (isLarge) {
          const pct = Math.min(
            95,
            55 +
              Math.round(
                ((i + chunk.length) / Math.max(1, matched.length)) * 40,
              ),
          );
          await tx.purchaseImportSession.update({
            where: { tenantId, id: sessionId },
            data: { progress: pct },
          });
        }
      }

      await tx.purchaseImportSession.update({
        where: { tenantId, id: sessionId },
        data: {
          status: 'READY',
          progress: 100,
          detectedCurrencies: asJson(detectedCurrencies),
          totalRows: counts.total,
          matchedCount: counts.matched,
          newCount: counts.new,
          ambiguousCount: counts.ambiguous,
          errorCount: counts.error,
          excludedCount: counts.excluded,
        },
      });
    });
  }

  private countStatuses(
    rows: Array<{ matchStatus: string; excluded: boolean }>,
  ) {
    let matched = 0;
    let isNew = 0;
    let ambiguous = 0;
    let error = 0;
    let excluded = 0;
    for (const r of rows) {
      if (r.excluded) {
        excluded++;
        continue;
      }
      if (r.matchStatus === 'MATCHED') matched++;
      else if (r.matchStatus === 'NEW') isNew++;
      else if (r.matchStatus === 'AMBIGUOUS') ambiguous++;
      else if (r.matchStatus === 'ERROR') error++;
    }
    return {
      total: rows.length,
      active: rows.length - excluded,
      matched,
      new: isNew,
      ambiguous,
      error,
      excluded,
    };
  }

  private async recalculateSessionStats(tenantId: string, sessionId: string) {
    const rows = await this.prisma.purchaseImportRow.findMany({
      where: { tenantId, sessionId },
      select: { matchStatus: true, excluded: true, parsedJson: true },
    });

    const counts = this.countStatuses(rows);
    const detectedCurrencies = Array.from(
      new Set(
        rows
          .filter((r) => !r.excluded)
          .map((r) =>
            asStr(
              ((r.parsedJson as Record<string, unknown> | null) ?? {}).currency,
            ),
          )
          .filter(Boolean),
      ),
    );

    await this.prisma.purchaseImportSession.update({
      where: { tenantId, id: sessionId },
      data: {
        totalRows: counts.total,
        matchedCount: counts.matched,
        newCount: counts.new,
        ambiguousCount: counts.ambiguous,
        errorCount: counts.error,
        excludedCount: counts.excluded,
        detectedCurrencies: asJson(detectedCurrencies),
      },
    });
  }

  private async checkDuplicateImport(
    tenantId: string,
    fileHash: string,
    supplierId: string | null,
    supplierDocNumber: string | null,
  ): Promise<ImportDuplicateWarning | null> {
    const byHash = await this.prisma.purchaseReceipt.findFirst({
      where: {
        tenantId,
        sourceFileHash: fileHash,
        status: { not: PurchaseDocStatus.CANCELLED },
      },
      select: {
        id: true,
        docNumber: true,
        docDate: true,
        supplierDocNumber: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (byHash) {
      return {
        receiptId: byHash.id,
        docNumber: byHash.docNumber,
        docDate: byHash.docDate.toISOString(),
        supplierDocNumber: byHash.supplierDocNumber,
        reason: 'file_hash',
      };
    }

    if (supplierId && supplierDocNumber) {
      const byDoc = await this.prisma.purchaseReceipt.findFirst({
        where: {
          tenantId,
          counterpartyId: supplierId,
          supplierDocNumber,
          status: { not: PurchaseDocStatus.CANCELLED },
        },
        select: {
          id: true,
          docNumber: true,
          docDate: true,
          supplierDocNumber: true,
        },
        orderBy: { createdAt: 'desc' },
      });
      if (byDoc) {
        return {
          receiptId: byDoc.id,
          docNumber: byDoc.docNumber,
          docDate: byDoc.docDate.toISOString(),
          supplierDocNumber: byDoc.supplierDocNumber,
          reason: 'supplier_doc',
        };
      }
    }

    return null;
  }

  private async buildSessionSummary(
    tenantId: string,
    sessionId: string,
    canCreateProducts = true,
  ): Promise<ImportSessionSummary> {
    const session = await this.prisma.purchaseImportSession.findFirst({
      where: { tenantId, id: sessionId },
      select: {
        id: true,
        status: true,
        progress: true,
        fileName: true,
        fileHash: true,
        fileSize: true,
        sheets: true,
        sheetName: true,
        headerRow: true,
        headers: true,
        sampleRows: true,
        columnMap: true,
        nameTemplate: true,
        extraLabels: true,
        settings: true,
        supplierId: true,
        warehouseId: true,
        templateId: true,
        supplierDocNumber: true,
        supplierDocDate: true,
        fileTotalAmount: true,
        detectedCurrencies: true,
        totalRows: true,
        matchedCount: true,
        newCount: true,
        ambiguousCount: true,
        errorCount: true,
        excludedCount: true,
        receiptId: true,
      },
    });

    if (!session) {
      throw new NotFoundException(
        'Import sessiyasi topilmadi / Сессия импорта не найдена',
      );
    }

    const activeRows = await this.prisma.purchaseImportRow.findMany({
      where: { tenantId, sessionId, excluded: false },
      select: { parsedJson: true },
    });

    const settings = (session.settings as ImportSettings | null) ?? {};
    const totalsMap = new Map<string, { quantity: number; amount: number }>();
    for (const r of activeRows) {
      const p = (r.parsedJson as Record<string, unknown> | null) ?? {};
      const curr = asStr(p.currency) || asStr(settings.currency) || '—';
      const qty =
        typeof p.quantity === 'number' && p.quantity > 0 ? p.quantity : 0;
      const price =
        typeof p.unitPrice === 'number' && p.unitPrice >= 0 ? p.unitPrice : 0;
      const prev = totalsMap.get(curr) ?? { quantity: 0, amount: 0 };
      prev.quantity += qty;
      prev.amount += qty * price;
      totalsMap.set(curr, prev);
    }

    const totalsByCurrency = Array.from(totalsMap.entries()).map(
      ([currency, vals]) => ({
        currency,
        quantity: Math.round(vals.quantity * 1000) / 1000,
        amount: Math.round(vals.amount * 100) / 100,
      }),
    );

    const duplicateWarning = await this.checkDuplicateImport(
      tenantId,
      session.fileHash,
      session.supplierId,
      session.supplierDocNumber,
    );

    return {
      id: session.id,
      status: session.status as ImportSessionStatus,
      progress: session.progress,
      fileName: session.fileName,
      fileHash: session.fileHash,
      fileSize: session.fileSize,
      sheets: (session.sheets as string[]) ?? [],
      sheetName: session.sheetName,
      headerRow: session.headerRow,
      headers: (session.headers as string[]) ?? [],
      sampleRows: (session.sampleRows as string[][]) ?? [],
      columnMap: (session.columnMap as Record<string, ImportFieldKey>) ?? {},
      nameTemplate:
        (session.nameTemplate as ImportNameTemplatePart[]) ??
        DEFAULT_NAME_TEMPLATE,
      extraLabels: (session.extraLabels as ImportExtraLabels) ?? {},
      settings,
      supplierId: session.supplierId,
      warehouseId: session.warehouseId,
      templateId: session.templateId,
      supplierDocNumber: session.supplierDocNumber,
      supplierDocDate: session.supplierDocDate
        ? session.supplierDocDate.toISOString().slice(0, 10)
        : null,
      fileTotalAmount:
        session.fileTotalAmount !== null
          ? Number(session.fileTotalAmount)
          : null,
      detectedCurrencies: (session.detectedCurrencies as string[]) ?? [],
      duplicateWarning,
      counts: {
        total: session.totalRows,
        active: session.totalRows - session.excludedCount,
        matched: session.matchedCount,
        new: session.newCount,
        ambiguous: session.ambiguousCount,
        error: session.errorCount,
        excluded: session.excludedCount,
      },
      totalsByCurrency,
      receiptId: session.receiptId,
      canCreateProducts,
    };
  }

  // ─── 2. GET PREVIEW ───────────────────────────────────────────

  async getPreview(
    tenantId: string,
    sessionId: string,
    userRoles: string[] | undefined,
    query: {
      status?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<ImportPreviewResponse> {
    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);
    const session = await this.buildSessionSummary(
      tenantId,
      sessionId,
      canCreate,
    );

    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      200,
      Math.max(10, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const where: Prisma.PurchaseImportRowWhereInput = {
      tenantId,
      sessionId,
    };

    if (query.status === 'EXCLUDED') {
      where.excluded = true;
    } else if (
      query.status &&
      ['MATCHED', 'NEW', 'AMBIGUOUS', 'ERROR'].includes(query.status)
    ) {
      where.excluded = false;
      where.matchStatus = query.status;
    }

    if (query.search?.trim()) {
      where.displayName = {
        contains: query.search.trim(),
        mode: 'insensitive',
      };
    }

    const [total, rows] = await Promise.all([
      this.prisma.purchaseImportRow.count({ where }),
      this.prisma.purchaseImportRow.findMany({
        where,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              barcode: true,
              unitOfMeasure: true,
              type: true,
            },
          },
        },
        orderBy: { rowNo: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      session,
      rows: rows.map((r): ImportPreviewRow => ({
        id: r.id,
        rowNo: r.rowNo,
        rawJson: (r.rawJson as Record<string, string>) ?? {},
        parsedJson: (r.parsedJson as ImportPreviewRow['parsedJson']) ?? {},
        displayName: r.displayName,
        matchStatus: r.matchStatus as ImportMatchStatus,
        productId: r.productId,
        matchedProduct: r.product
          ? {
              id: r.product.id,
              name: r.product.name as { uz?: string; ru?: string } | string,
              sku: r.product.sku,
              barcode: r.product.barcode,
              unitOfMeasure: r.product.unitOfMeasure,
              type: r.product.type,
            }
          : null,
        candidates:
          (r.candidates as unknown as ImportPreviewRow['candidates']) ?? [],
        errors: (r.errors as unknown as ImportRowMessage[]) ?? [],
        warnings: (r.warnings as unknown as ImportRowMessage[]) ?? [],
        excluded: r.excluded,
      })),
      total,
      page,
      pageSize,
    };
  }

  // ─── 3. UPDATE MAPPING & RE-MATCH ─────────────────────────────

  async updateMapping(
    tenantId: string,
    sessionId: string,
    userRoles: string[] | undefined,
    dto: UpdateImportMappingDto,
  ): Promise<ImportSessionSummary> {
    const session = await this.prisma.purchaseImportSession.findFirst({
      where: { tenantId, id: sessionId },
    });
    if (!session) {
      throw new NotFoundException(
        'Import sessiyasi topilmadi / Сессия импорта не найдена',
      );
    }
    if (session.status === 'CONFIRMED') {
      throw new BadRequestException(
        "Tasdiqlangan importni o'zgartirib bo'lmaydi / Нельзя изменить подтверждённый импорт",
      );
    }
    if (!session.fileData) {
      throw new BadRequestException(
        'Asl fayl topilmadi / Исходный файл не найден',
      );
    }

    let supplierId =
      dto.supplierId !== undefined ? dto.supplierId : session.supplierId;
    if (supplierId) {
      await assertTenantOwned(this.prisma, tenantId, {
        counterparty: supplierId,
      });
    }

    // Load template if specified
    let appliedTemplate: {
      id: string;
      headerRow: number;
      sheetName: string | null;
      columnMap: Prisma.JsonValue;
      nameTemplate: Prisma.JsonValue;
      extraLabels: Prisma.JsonValue | null;
      currency: string | null;
      vatIncluded: boolean;
      defaultUnit: string | null;
      defaultProductType: string | null;
      categoryId: string | null;
      synonyms: Prisma.JsonValue | null;
    } | null = null;

    if (dto.templateId) {
      appliedTemplate = await this.prisma.purchaseImportTemplate.findFirst({
        where: { tenantId, id: dto.templateId },
      });
      if (appliedTemplate) {
        supplierId =
          supplierId ??
          (
            await this.prisma.purchaseImportTemplate.findFirst({
              where: { tenantId, id: dto.templateId },
              select: { supplierId: true },
            })
          )?.supplierId ??
          null;
      }
    }

    const sheetName =
      dto.sheetName ?? appliedTemplate?.sheetName ?? session.sheetName;
    const buffer = Buffer.from(session.fileData);
    const parsed = await parsePurchaseImportFile(
      buffer,
      session.fileName,
      sheetName,
    );

    const headerRow =
      dto.headerRow ?? appliedTemplate?.headerRow ?? session.headerRow;
    const extracted = extractRowsFromMatrix(parsed.rows, headerRow);

    const columnMap = (dto.columnMap ??
      (appliedTemplate?.columnMap as Record<string, string> | undefined) ??
      (session.columnMap as Record<string, string>)) as Record<
      string,
      ImportFieldKey
    >;

    const nameTemplate = (dto.nameTemplate ??
      (appliedTemplate?.nameTemplate as string[] | undefined) ??
      (session.nameTemplate as string[])) as ImportNameTemplatePart[];

    const extraLabels = (dto.extraLabels ??
      (appliedTemplate?.extraLabels as Record<string, string> | undefined) ??
      (session.extraLabels as Record<string, string>)) as ImportExtraLabels;

    const prevSettings = (session.settings as ImportSettings | null) ?? {};
    const settings: ImportSettings = {
      ...prevSettings,
      ...(appliedTemplate
        ? {
            currency: appliedTemplate.currency ?? prevSettings.currency,
            vatIncluded: appliedTemplate.vatIncluded,
            defaultUnit:
              (appliedTemplate.defaultUnit as CanonicalUnitCode | null) ??
              prevSettings.defaultUnit,
            defaultProductType:
              (appliedTemplate.defaultProductType as
                'PRODUCT' | 'RAW_MATERIAL' | null) ??
              prevSettings.defaultProductType,
            defaultCategoryId:
              appliedTemplate.categoryId ?? prevSettings.defaultCategoryId,
            synonyms:
              (appliedTemplate.synonyms as Record<string, string> | null) ??
              prevSettings.synonyms,
          }
        : {}),
      ...(dto.settings as Partial<ImportSettings> | undefined),
    };

    await this.prisma.purchaseImportSession.update({
      where: { tenantId, id: sessionId },
      data: {
        supplierId,
        templateId:
          dto.templateId !== undefined ? dto.templateId : session.templateId,
        sheetName: parsed.sheetName,
        headerRow: extracted.headerRow,
        headers: asJson(extracted.headers),
        sampleRows: asJson(extracted.sampleRows),
        columnMap: asJson(columnMap),
        nameTemplate: asJson(nameTemplate),
        extraLabels: asJson(extraLabels),
        settings: asJson(settings),
        fileTotalAmount:
          extracted.fileTotalAmount !== null
            ? new Prisma.Decimal(extracted.fileTotalAmount)
            : null,
        status: 'READY',
        progress: 100,
      },
    });

    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);
    await this.runMatchingAndPersist(
      tenantId,
      sessionId,
      extracted.dataRows,
      extracted.headers,
      columnMap,
      nameTemplate,
      settings,
      supplierId,
      canCreate,
    );

    return this.buildSessionSummary(tenantId, sessionId, canCreate);
  }

  // ─── 4. INLINE ROW EDIT ───────────────────────────────────────

  async updateRow(
    tenantId: string,
    sessionId: string,
    rowNo: number,
    userRoles: string[] | undefined,
    dto: UpdateImportRowDto,
  ): Promise<{ row: ImportPreviewRow; session: ImportSessionSummary }> {
    const [session, row] = await Promise.all([
      this.prisma.purchaseImportSession.findFirst({
        where: { tenantId, id: sessionId },
        select: {
          id: true,
          status: true,
          supplierId: true,
          nameTemplate: true,
          settings: true,
        },
      }),
      this.prisma.purchaseImportRow.findFirst({
        where: { tenantId, sessionId, rowNo },
      }),
    ]);

    if (!session || !row) {
      throw new NotFoundException('Qator topilmadi / Строка не найдена');
    }
    if (session.status === 'CONFIRMED') {
      throw new BadRequestException(
        "Tasdiqlangan importni o'zgartirib bo'lmaydi / Нельзя изменить подтверждённый импорт",
      );
    }

    if (dto.selectedProductId) {
      await assertTenantOwned(this.prisma, tenantId, {
        product: dto.selectedProductId,
      });
    }
    if (dto.categoryId) {
      await assertTenantOwned(this.prisma, tenantId, {
        category: dto.categoryId,
      });
    }

    const prevParsed = (row.parsedJson as Record<string, unknown> | null) ?? {};
    const nextParsed: Record<string, unknown> = { ...prevParsed };

    if (dto.name !== undefined) nextParsed.name = dto.name;
    if (dto.color !== undefined) nextParsed.color = dto.color;
    if (dto.size !== undefined) nextParsed.size = dto.size;
    if (dto.variant !== undefined) nextParsed.variant = dto.variant;
    if (dto.supplierCode !== undefined)
      nextParsed.supplierCode = dto.supplierCode;
    if (dto.barcode !== undefined) nextParsed.barcode = dto.barcode;
    if (dto.quantity !== undefined) {
      nextParsed.quantity = dto.quantity;
      nextParsed.quantityHadText = false;
    }
    if (dto.unit !== undefined) {
      nextParsed.unit = dto.unit;
      nextParsed.unitRecognized = true;
    }
    if (dto.unitPrice !== undefined) nextParsed.unitPrice = dto.unitPrice;
    if (dto.currency !== undefined) nextParsed.currency = dto.currency;
    if (dto.categoryId !== undefined) nextParsed.categoryId = dto.categoryId;
    if (dto.productType !== undefined) nextParsed.productType = dto.productType;
    if (dto.selectedProductId !== undefined) {
      nextParsed.selectedProductId = dto.selectedProductId;
      if (dto.selectedProductId) nextParsed.forceNew = false;
    }
    if (dto.forceNew !== undefined) {
      nextParsed.forceNew = dto.forceNew;
      if (dto.forceNew) nextParsed.selectedProductId = null;
    }

    const nameTemplate =
      (session.nameTemplate as ImportNameTemplatePart[]) ??
      DEFAULT_NAME_TEMPLATE;
    const displayName =
      dto.displayName !== undefined
        ? dto.displayName.trim()
        : buildProductDisplayName(
            {
              name: asStr(nextParsed.name),
              color: asStr(nextParsed.color),
              size: asStr(nextParsed.size),
              variant: asStr(nextParsed.variant),
              extra1: asStr(nextParsed.extra1),
              extra2: asStr(nextParsed.extra2),
              extra3: asStr(nextParsed.extra3),
            },
            nameTemplate,
          ) || row.displayName;

    const settings = (session.settings as ImportSettings | null) ?? {};
    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);
    const ctx = await this.matcher.buildContext(
      tenantId,
      session.supplierId,
      settings,
      canCreate,
    );

    const evaluated = this.matcher.evaluateParsedRow(
      rowNo,
      (row.rawJson as Record<string, string>) ?? {},
      nextParsed,
      displayName,
      ctx,
    );

    const excluded = dto.excluded !== undefined ? dto.excluded : row.excluded;

    // Remember supplier code ↔ product mapping immediately when user picks a product for a row
    if (
      dto.selectedProductId &&
      session.supplierId &&
      typeof nextParsed.supplierCode === 'string' &&
      nextParsed.supplierCode.trim()
    ) {
      const code = nextParsed.supplierCode.trim();
      await this.prisma.supplierProductCode.upsert({
        where: {
          tenantId_supplierId_supplierCode: {
            tenantId,
            supplierId: session.supplierId,
            supplierCode: code,
          },
        },
        update: { productId: dto.selectedProductId },
        create: {
          tenantId,
          supplierId: session.supplierId,
          supplierCode: code,
          productId: dto.selectedProductId,
        },
      });
    }

    const updated = await this.prisma.purchaseImportRow.update({
      where: { tenantId, id: row.id },
      data: {
        parsedJson: asJson(evaluated.parsedJson),
        displayName: evaluated.displayName,
        normalizedName: evaluated.normalizedName,
        matchStatus: evaluated.matchStatus,
        productId: evaluated.productId,
        candidates: asJson(evaluated.candidates),
        errors: asJson(evaluated.errors),
        warnings: asJson(evaluated.warnings),
        excluded,
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            barcode: true,
            unitOfMeasure: true,
            type: true,
          },
        },
      },
    });

    await this.recalculateSessionStats(tenantId, sessionId);
    const summary = await this.buildSessionSummary(
      tenantId,
      sessionId,
      canCreate,
    );

    return {
      row: {
        id: updated.id,
        rowNo: updated.rowNo,
        rawJson: (updated.rawJson as Record<string, string>) ?? {},
        parsedJson:
          (updated.parsedJson as ImportPreviewRow['parsedJson']) ?? {},
        displayName: updated.displayName,
        matchStatus: updated.matchStatus as ImportMatchStatus,
        productId: updated.productId,
        matchedProduct: updated.product
          ? {
              id: updated.product.id,
              name: updated.product.name as
                { uz?: string; ru?: string } | string,
              sku: updated.product.sku,
              barcode: updated.product.barcode,
              unitOfMeasure: updated.product.unitOfMeasure,
              type: updated.product.type,
            }
          : null,
        candidates:
          (updated.candidates as unknown as ImportPreviewRow['candidates']) ??
          [],
        errors: (updated.errors as unknown as ImportRowMessage[]) ?? [],
        warnings: (updated.warnings as unknown as ImportRowMessage[]) ?? [],
        excluded: updated.excluded,
      },
      session: summary,
    };
  }

  // ─── 5. BULK ACTIONS & MERGE DUPLICATES ───────────────────────

  async bulkUpdateRows(
    tenantId: string,
    sessionId: string,
    userRoles: string[] | undefined,
    dto: BulkUpdateImportRowsDto,
  ): Promise<ImportSessionSummary> {
    const session = await this.prisma.purchaseImportSession.findFirst({
      where: { tenantId, id: sessionId },
    });
    if (!session) {
      throw new NotFoundException(
        'Import sessiyasi topilmadi / Сессия импорта не найдена',
      );
    }
    if (session.status === 'CONFIRMED') {
      throw new BadRequestException(
        "Tasdiqlangan importni o'zgartirib bo'lmaydi / Нельзя изменить подтверждённый импорт",
      );
    }

    if (dto.categoryId) {
      await assertTenantOwned(this.prisma, tenantId, {
        category: dto.categoryId,
      });
    }

    if (dto.mergeDuplicates) {
      const activeRows = await this.prisma.purchaseImportRow.findMany({
        where: { tenantId, sessionId, excluded: false },
        orderBy: { rowNo: 'asc' },
      });
      const seen = new Map<string, (typeof activeRows)[number]>();
      for (const r of activeRows) {
        if (!r.normalizedName) continue;
        const first = seen.get(r.normalizedName);
        if (!first) {
          seen.set(r.normalizedName, r);
          continue;
        }
        const fp = (first.parsedJson as Record<string, unknown>) ?? {};
        const rp = (r.parsedJson as Record<string, unknown>) ?? {};
        const fq = typeof fp.quantity === 'number' ? fp.quantity : 0;
        const rq = typeof rp.quantity === 'number' ? rp.quantity : 0;
        const mergedQty = fq + rq;
        const nextFirst = {
          ...fp,
          quantity: mergedQty,
          computedTotal:
            typeof fp.unitPrice === 'number'
              ? Math.round(mergedQty * fp.unitPrice * 100) / 100
              : null,
        };
        const nextWarnings = (
          (first.warnings as unknown as ImportRowMessage[]) ?? []
        ).filter((w) => w.code !== 'DUPLICATE_IN_FILE');
        await this.prisma.purchaseImportRow.update({
          where: { tenantId, id: first.id },
          data: {
            parsedJson: asJson(nextFirst),
            warnings: asJson(nextWarnings),
          },
        });
        await this.prisma.purchaseImportRow.update({
          where: { tenantId, id: r.id },
          data: { excluded: true },
        });
        first.parsedJson = nextFirst;
        first.warnings = nextWarnings as unknown as Prisma.JsonValue;
      }
    } else if (dto.rowNos.length > 0) {
      const rows = await this.prisma.purchaseImportRow.findMany({
        where: { tenantId, sessionId, rowNo: { in: dto.rowNos } },
      });
      for (const r of rows) {
        const parsed = (r.parsedJson as Record<string, unknown>) ?? {};
        const nextParsed = {
          ...parsed,
          ...(dto.categoryId !== undefined
            ? { categoryId: dto.categoryId }
            : {}),
          ...(dto.unit !== undefined
            ? { unit: dto.unit, unitRecognized: true }
            : {}),
          ...(dto.productType !== undefined
            ? { productType: dto.productType }
            : {}),
        };
        await this.prisma.purchaseImportRow.update({
          where: { tenantId, id: r.id },
          data: {
            parsedJson: asJson(nextParsed),
            ...(dto.excluded !== undefined ? { excluded: dto.excluded } : {}),
          },
        });
      }
    }

    await this.recalculateSessionStats(tenantId, sessionId);
    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);
    return this.buildSessionSummary(tenantId, sessionId, canCreate);
  }

  // ─── 6. SPLIT MIXED CURRENCY INTO SEPARATE SESSIONS ───────────

  async splitByCurrency(
    tenantId: string,
    sessionId: string,
    userId: string | undefined,
  ): Promise<{
    sessions: Array<{ id: string; currency: string; count: number }>;
  }> {
    const session = await this.prisma.purchaseImportSession.findFirst({
      where: { tenantId, id: sessionId },
      include: {
        rows: { where: { excluded: false }, orderBy: { rowNo: 'asc' } },
      },
    });
    if (!session) {
      throw new NotFoundException(
        'Import sessiyasi topilmadi / Сессия импорта не найдена',
      );
    }

    const groups = new Map<string, typeof session.rows>();
    for (const r of session.rows) {
      const curr =
        asStr(((r.parsedJson as Record<string, unknown>) ?? {}).currency) ||
        'UZS';
      const arr = groups.get(curr) ?? [];
      arr.push(r);
      groups.set(curr, arr);
    }

    if (groups.size <= 1) {
      return {
        sessions: Array.from(groups.entries()).map(([currency, list]) => ({
          id: session.id,
          currency,
          count: list.length,
        })),
      };
    }

    const splitGroupId = randomUUID();
    const created: Array<{ id: string; currency: string; count: number }> = [];

    await this.prisma.$transaction(async (tx) => {
      for (const [currency, list] of groups.entries()) {
        const nextSettings: ImportSettings = {
          ...((session.settings as ImportSettings) ?? {}),
          currency,
        };
        const counts = this.countStatuses(list);
        const child = await tx.purchaseImportSession.create({
          data: {
            tenantId,
            userId: userId ?? session.userId,
            supplierId: session.supplierId,
            warehouseId: session.warehouseId,
            templateId: session.templateId,
            splitGroupId,
            status: 'READY',
            progress: 100,
            fileName: `${session.fileName} (${currency})`,
            fileHash: `${session.fileHash}:${currency}`,
            fileMime: session.fileMime,
            fileSize: session.fileSize,
            fileData: session.fileData,
            sheets: session.sheets as Prisma.InputJsonValue,
            sheetName: session.sheetName,
            headerRow: session.headerRow,
            headers: session.headers as Prisma.InputJsonValue,
            sampleRows: session.sampleRows as Prisma.InputJsonValue,
            columnMap: session.columnMap as Prisma.InputJsonValue,
            nameTemplate: session.nameTemplate as Prisma.InputJsonValue,
            extraLabels: session.extraLabels as Prisma.InputJsonValue,
            settings: asJson(nextSettings),
            supplierDocNumber: session.supplierDocNumber,
            supplierDocDate: session.supplierDocDate,
            detectedCurrencies: asJson([currency]),
            totalRows: counts.total,
            matchedCount: counts.matched,
            newCount: counts.new,
            ambiguousCount: counts.ambiguous,
            errorCount: counts.error,
            excludedCount: counts.excluded,
          },
        });
        await tx.purchaseImportRow.createMany({
          data: list.map((r) => ({
            tenantId,
            sessionId: child.id,
            rowNo: r.rowNo,
            rawJson: r.rawJson as Prisma.InputJsonValue,
            parsedJson: r.parsedJson as Prisma.InputJsonValue,
            displayName: r.displayName,
            normalizedName: r.normalizedName,
            matchStatus: r.matchStatus,
            productId: r.productId,
            candidates: r.candidates as unknown as Prisma.InputJsonValue,
            errors: r.errors as unknown as Prisma.InputJsonValue,
            warnings: r.warnings as unknown as Prisma.InputJsonValue,
            excluded: false,
          })),
        });
        created.push({ id: child.id, currency, count: list.length });
      }

      await tx.purchaseImportSession.update({
        where: { tenantId, id: sessionId },
        data: { status: 'CANCELLED', splitGroupId },
      });
    });

    return { sessions: created };
  }

  // ─── 7. CONFIRM IMPORT (SINGLE ATOMIC TRANSACTION) ────────────

  async confirmImport(
    tenantId: string,
    userId: string | undefined,
    userRoles: string[] | undefined,
    sessionId: string,
    dto: ConfirmImportDto,
  ): Promise<ImportResultResponse> {
    if (!dto.currency || !isSupportedCurrency(dto.currency)) {
      throw new BadRequestException(
        `Valyuta ko'rsatilishi shart: ${SUPPORTED_CURRENCIES.join(', ')}`,
      );
    }

    const rate = requireExchangeRateForCurrency(
      dto.currency,
      dto.currency === LEDGER_CURRENCY ? 1 : dto.exchangeRate,
    );

    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.supplierId,
      warehouse: dto.warehouseId,
    });

    const canCreate = await this.canUserCreateProducts(tenantId, userRoles);
    const docDate = dto.docDate ? new Date(dto.docDate) : new Date();

    const result = await this.prisma.$transaction(
      async (tx) => {
        const session = await tx.purchaseImportSession.findFirst({
          where: { tenantId, id: sessionId },
          include: { rows: { orderBy: { rowNo: 'asc' } } },
        });
        if (!session) {
          throw new NotFoundException(
            'Import sessiyasi topilmadi / Сессия импорта не найдена',
          );
        }
        if (session.status === 'CONFIRMED' && session.resultJson) {
          return session.resultJson as unknown as ImportResultResponse;
        }
        if (session.status === 'CANCELLED') {
          throw new BadRequestException(
            'Bu import sessiyasi bekor qilingan / Эта сессия импорта отменена',
          );
        }

        // Duplicate import guard (TZ §11.5)
        const baseHash = session.fileHash.split(':')[0];
        if (!dto.allowDuplicate) {
          const existingDup = await tx.purchaseReceipt.findFirst({
            where: {
              tenantId,
              status: { not: PurchaseDocStatus.CANCELLED },
              OR: [
                { sourceFileHash: baseHash },
                ...(dto.supplierDocNumber
                  ? [
                      {
                        counterpartyId: dto.supplierId,
                        supplierDocNumber: dto.supplierDocNumber,
                      },
                    ]
                  : []),
              ],
            },
            select: { docNumber: true, docDate: true },
          });
          if (existingDup) {
            const dateStr = existingDup.docDate.toISOString().slice(0, 10);
            throw new ConflictException(
              `Bu hujjat ${dateStr} da yuklangan, kirim №${existingDup.docNumber}. Baribir davom etasizmi?`,
            );
          }
        }

        await assertPeriodOpen(tx, tenantId, docDate, 'post');

        const activeRows = session.rows.filter((r) => !r.excluded);
        const errorRows = activeRows.filter((r) => r.matchStatus === 'ERROR');
        if (errorRows.length > 0 && !dto.skipErrors) {
          throw new BadRequestException(
            `${errorRows.length} ta xatoli qator bor. Avval tuzating yoki o'tkazib yuborishni tasdiqlang.`,
          );
        }

        const usableRows = activeRows.filter((r) => r.matchStatus !== 'ERROR');
        if (usableRows.length === 0) {
          throw new BadRequestException(
            "Saqlash uchun yaroqli qatorlar yo'q / Нет корректных строк для сохранения",
          );
        }

        // Check mixed currency inside usable rows
        const rowCurrencies = Array.from(
          new Set(
            usableRows
              .map((r) =>
                asStr(
                  ((r.parsedJson as Record<string, unknown>) ?? {}).currency,
                ),
              )
              .filter(Boolean),
          ),
        );
        if (rowCurrencies.length > 1) {
          throw new BadRequestException(
            `Hujjatda bir nechta valyuta bor (${rowCurrencies.join(', ')}). Avval alohida kirimlarga bo'ling.`,
          );
        }

        const extraLabels =
          (session.extraLabels as ImportExtraLabels | null) ?? {};
        const vatRate =
          dto.vatIncluded && dto.vatRate !== undefined
            ? Number(dto.vatRate)
            : 0;

        // Track newly created products inside this file so duplicate names in the same import reuse one product
        const createdByNormName = new Map<
          string,
          {
            id: string;
            sku: string;
            name: { uz: string; ru: string };
            supplierCode: string | null;
            unitOfMeasure: UnitOfMeasure;
            type: ProductType;
          }
        >();
        const createdProductsList: ImportResultResponse['createdProducts'] = [];
        let matchedCount = 0;

        const preparedLines: Array<{
          productId: string;
          productType: ProductType;
          quantity: number;
          unitPrice: number;
          vatRate: number;
          vatAmount: number;
          totalPrice: number;
          landedCost: number;
          supplierCode?: string;
        }> = [];

        let subtotalAmount = 0;
        let vatAmount = 0;
        let totalQuantity = 0;

        for (const r of usableRows) {
          const p = (r.parsedJson as Record<string, unknown>) ?? {};
          const qty = Number(p.quantity);
          const rawPrice = Number(p.unitPrice ?? 0);
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new BadRequestException(
              `${r.rowNo}-qatorda miqdor 0 dan katta bo'lishi shart`,
            );
          }
          if (!Number.isFinite(rawPrice) || rawPrice < 0) {
            throw new BadRequestException(
              `${r.rowNo}-qatorda narx manfiy bo'lishi mumkin emas`,
            );
          }

          let productId = r.productId;
          let productType: ProductType = ProductType.PRODUCT;
          const supplierCode = asStr(p.supplierCode) || undefined;

          if (productId) {
            const existing = await tx.product.findFirst({
              where: { tenantId, id: productId },
              select: { id: true, type: true },
            });
            if (!existing) {
              throw new BadRequestException(
                `${r.rowNo}-qator: tanlangan tovar topilmadi`,
              );
            }
            if (existing.type === ProductType.FINISHED_PRODUCT) {
              throw new BadRequestException(
                `${r.rowNo}-qator: tayyor mahsulotni xarid orqali kirim qilib bo'lmaydi`,
              );
            }
            productType = existing.type;
            matchedCount++;
          } else {
            // Create or reuse new product created earlier in this batch
            const reused = r.normalizedName
              ? createdByNormName.get(r.normalizedName)
              : undefined;
            if (reused) {
              productId = reused.id;
              productType = reused.type;
            } else {
              if (!canCreate) {
                throw new BadRequestException(
                  "Yangi tovar yaratish huquqingiz yo'q",
                );
              }

              const barcode = asStr(p.barcode) || null;
              if (barcode) {
                const dupBc = await tx.product.findFirst({
                  where: { tenantId, barcode },
                  select: { id: true, sku: true },
                });
                if (dupBc) {
                  throw new BadRequestException(
                    `${r.rowNo}-qator: '${barcode}' shtrix-kodi allaqachon '${dupBc.sku}' tovarida bor`,
                  );
                }
              }

              const sku = generateAutoSku();
              const desiredType =
                p.productType === 'RAW_MATERIAL'
                  ? ProductType.RAW_MATERIAL
                  : ProductType.PRODUCT;
              const uom = toUnitOfMeasure(p.unit as string | undefined);
              const categoryId =
                typeof p.categoryId === 'string' && p.categoryId
                  ? p.categoryId
                  : null;
              const attributes = {
                color: p.color || null,
                size: p.size || null,
                variant: p.variant || null,
                extra1: p.extra1 || null,
                extra2: p.extra2 || null,
                extra3: p.extra3 || null,
                extraLabels,
              };
              const nameJson = { uz: r.displayName, ru: r.displayName };

              const created = await tx.product.create({
                data: {
                  tenantId,
                  categoryId,
                  type: desiredType,
                  name: nameJson,
                  sku,
                  barcode,
                  supplierCode: supplierCode ?? null,
                  attributes: asJson(attributes),
                  unitOfMeasure: uom,
                  costPrice: 0,
                  costPriceCurrency: dto.currency,
                  costPriceExchangeRate: rate,
                  salePrice: 0,
                  vatRate: vatRate > 0 ? vatRate : 12,
                  minStockAlert: 0,
                },
                select: {
                  id: true,
                  sku: true,
                  name: true,
                  supplierCode: true,
                  unitOfMeasure: true,
                  type: true,
                },
              });

              productId = created.id;
              productType = created.type;
              const entry = {
                id: created.id,
                sku: created.sku,
                name: nameJson,
                supplierCode: created.supplierCode,
                unitOfMeasure: created.unitOfMeasure,
                type: created.type,
              };
              if (r.normalizedName) {
                createdByNormName.set(r.normalizedName, entry);
              }
              createdProductsList.push({
                id: created.id,
                sku: created.sku,
                name: nameJson,
                supplierCode: created.supplierCode,
                unitOfMeasure: created.unitOfMeasure,
              });
            }
          }

          // Persist supplier code mapping for future auto-matching (TZ §7 & §9)
          if (supplierCode && productId) {
            await tx.supplierProductCode.upsert({
              where: {
                tenantId_supplierId_supplierCode: {
                  tenantId,
                  supplierId: dto.supplierId,
                  supplierCode,
                },
              },
              update: { productId },
              create: {
                tenantId,
                supplierId: dto.supplierId,
                supplierCode,
                productId,
              },
            });
          }

          // Compute exact line totals (VAT-inclusive price extracts VAT; otherwise price is net)
          let lineUnitPrice = rawPrice;
          let lineVat = 0;
          let lineSubtotal = qty * lineUnitPrice;
          let lineTotal = lineSubtotal;

          if (dto.vatIncluded && vatRate > 0) {
            const gross = qty * rawPrice;
            const net = gross / (1 + vatRate / 100);
            lineVat = gross - net;
            lineSubtotal = net;
            lineUnitPrice = net / qty;
            lineTotal = gross;
          } else if (vatRate > 0) {
            lineVat = (lineSubtotal * vatRate) / 100;
            lineTotal = lineSubtotal + lineVat;
          }

          subtotalAmount += lineSubtotal;
          vatAmount += lineVat;
          totalQuantity += qty;

          preparedLines.push({
            productId,
            productType,
            quantity: qty,
            unitPrice: lineUnitPrice,
            vatRate,
            vatAmount: lineVat,
            totalPrice: lineTotal,
            landedCost: qty > 0 ? lineTotal / qty : 0,
            supplierCode,
          });
        }

        const roundedSubtotal = Math.round(subtotalAmount * 100) / 100;
        const roundedVat = Math.round(vatAmount * 100) / 100;
        const totalAmount =
          Math.round((roundedSubtotal + roundedVat) * 100) / 100;

        // Generate official receipt number & create POSTED PurchaseReceipt
        const docNumber = await nextDocumentNumber(
          tx,
          tenantId,
          'PURCHASE_RECEIPT',
        );

        const supplier = await tx.counterparty.findFirst({
          where: { tenantId, id: dto.supplierId },
          select: { name: true },
        });

        const receipt = await tx.purchaseReceipt.create({
          data: {
            tenantId,
            docNumber,
            docDate,
            counterpartyId: dto.supplierId,
            warehouseId: dto.warehouseId,
            currency: dto.currency,
            exchangeRate: rate,
            supplierDocNumber:
              dto.supplierDocNumber ?? session.supplierDocNumber ?? null,
            supplierDocDate: dto.supplierDocDate
              ? new Date(dto.supplierDocDate)
              : session.supplierDocDate,
            paymentDueDate: dto.paymentDueDate
              ? new Date(dto.paymentDueDate)
              : null,
            sourceFileName: session.fileName,
            sourceFileHash: baseHash,
            comment: dto.comment ?? null,
            status: PurchaseDocStatus.POSTED,
            paymentStatus:
              dto.paymentStatus === 'PAID'
                ? PurchasePaymentStatus.PAID
                : dto.paymentStatus === 'PARTIALLY_PAID'
                  ? PurchasePaymentStatus.PARTIALLY_PAID
                  : PurchasePaymentStatus.UNPAID,
            returnStatus: PurchaseReturnStatus.NONE,
            subtotalAmount: roundedSubtotal,
            discountAmount: 0,
            vatAmount: roundedVat,
            additionalExpensesTotal: 0,
            totalAmount,
            paidAmount: 0,
            createdById: userId ?? null,
            postedById: userId ?? null,
            postedAt: new Date(),
            items: {
              create: preparedLines.map((l) => ({
                productId: l.productId,
                quantity: l.quantity,
                weight: 0,
                unitPrice: Math.round(l.unitPrice * 100) / 100,
                discount: 0,
                vatRate: l.vatRate,
                vatAmount: Math.round(l.vatAmount * 100) / 100,
                totalPrice: Math.round(l.totalPrice * 100) / 100,
                allocatedExpenses: 0,
                landedCost: Math.round(l.landedCost * 10000) / 10000,
              })),
            },
          },
          include: { items: true },
        });

        // Attach original file in dedicated table (keeps receipt list egress clean)
        if (session.fileData) {
          await tx.purchaseImportFile.create({
            data: {
              tenantId,
              receiptId: receipt.id,
              fileName: session.fileName,
              fileHash: baseHash,
              mimeType: session.fileMime,
              sizeBytes: session.fileSize,
              content: session.fileData,
            },
          });
        }

        // Update stock levels, create FIFO batches, sync product card costs
        const affectedProductIds: string[] = [];
        for (let i = 0; i < receipt.items.length; i++) {
          const item = receipt.items[i];
          const meta = preparedLines[i];
          if (meta.productType === ProductType.SERVICE) continue;

          affectedProductIds.push(item.productId);

          const existingStock = await tx.stockLevel.findUnique({
            where: {
              tenantId_warehouseId_productId: {
                tenantId,
                warehouseId: dto.warehouseId,
                productId: item.productId,
              },
            },
          });
          if (existingStock) {
            await tx.stockLevel.update({
              where: { tenantId, id: existingStock.id },
              data: { quantity: { increment: item.quantity } },
            });
          } else {
            await tx.stockLevel.create({
              data: {
                tenantId,
                warehouseId: dto.warehouseId,
                productId: item.productId,
                quantity: item.quantity,
                reservedQuantity: 0,
              },
            });
          }

          const purchasePriceUzs =
            Math.round(Number(item.unitPrice) * rate * 10000) / 10000;
          const landedCostUzs =
            Math.round(Number(item.landedCost) * rate * 10000) / 10000;

          await tx.productBatch.create({
            data: {
              tenantId,
              productId: item.productId,
              warehouseId: dto.warehouseId,
              receiptId: receipt.id,
              batchNumber: `${docNumber}-${item.id.slice(0, 6)}`,
              initialQty: item.quantity,
              remainingQty: item.quantity,
              purchasePrice: purchasePriceUzs,
              landedCost: landedCostUzs,
              unitCostOrig: Math.round(Number(item.landedCost) * 10000) / 10000,
              costCurrency: dto.currency,
              unitCostUzs: landedCostUzs,
            },
          });

          const card = await tx.product.findFirst({
            where: { tenantId, id: item.productId },
            select: {
              costPriceCurrency: true,
              costPriceExchangeRate: true,
            },
          });
          await tx.product.update({
            where: { tenantId, id: item.productId },
            data: catalogCostFromUzs(landedCostUzs, card, {
              currency: dto.currency,
              exchangeRate: rate,
            }),
          });
        }

        if (affectedProductIds.length > 0) {
          await refreshEstimatedCosts(
            tx,
            tenantId,
            Array.from(new Set(affectedProductIds)),
            { applyAverage: true },
          );
        }

        // Accrue supplier payable in receipt currency
        await this.settlementService.recordMovement(tx, {
          tenantId,
          counterpartyId: dto.supplierId,
          currency: dto.currency,
          side: CounterpartySettlementSide.SUPPLIER,
          amount: totalAmount,
          entryType: 'PURCHASE_RECEIPT_POSTED',
          effectiveAt: docDate,
          sourceDocType: 'PurchaseReceipt',
          sourceDocId: receipt.id,
          idempotencyKey: `PurchaseReceipt:${receipt.id}:IMPORT_POSTED`,
        });

        // Double-entry BHMS journal posting (2910 / 1010 / 4410 / 6010)
        const inventoryAcc = await tx.account.findFirst({
          where: { tenantId, code: '2910' },
        });
        const rawMaterialAcc =
          (await tx.account.findFirst({ where: { tenantId, code: '1010' } })) ||
          inventoryAcc;
        const vatAcc = await tx.account.findFirst({
          where: { tenantId, code: '4410' },
        });
        const supplierAcc = await tx.account.findFirst({
          where: { tenantId, code: '6010' },
        });

        if (supplierAcc) {
          let productSumUzs = 0;
          let rawMaterialSumUzs = 0;
          for (const line of preparedLines) {
            const netUzs =
              Math.round(line.unitPrice * line.quantity * rate * 100) / 100;
            if (line.productType === ProductType.RAW_MATERIAL) {
              rawMaterialSumUzs += netUzs;
            } else {
              productSumUzs += netUzs;
            }
          }
          const vatSumUzs = Math.round(roundedVat * rate * 100) / 100;
          const journalLines: JournalLineDto[] = [];

          if (productSumUzs > 0 && inventoryAcc) {
            journalLines.push({
              debitAccountId: inventoryAcc.id,
              creditAccountId: supplierAcc.id,
              amount: productSumUzs,
              description: `Excel import: kiruvchi tovarlar (№ ${docNumber})`,
            });
          }
          if (rawMaterialSumUzs > 0 && rawMaterialAcc) {
            journalLines.push({
              debitAccountId: rawMaterialAcc.id,
              creditAccountId: supplierAcc.id,
              amount: rawMaterialSumUzs,
              description: `Excel import: kiruvchi xomashyo (№ ${docNumber})`,
            });
          }
          if (vatSumUzs > 0 && vatAcc) {
            journalLines.push({
              debitAccountId: vatAcc.id,
              creditAccountId: supplierAcc.id,
              amount: vatSumUzs,
              description: `Excel import: kiruvchi QQS (№ ${docNumber})`,
            });
          }
          if (journalLines.length > 0) {
            await this.journalService.createJournalEntry(
              tenantId,
              {
                entryDate: docDate,
                description: `Excel import kirim № ${docNumber} (${supplier?.name ?? ''})`,
                sourceDocType: 'PurchaseReceipt',
                sourceDocId: receipt.id,
                lines: journalLines,
              },
              tx,
            );
          }
        }

        // Optionally save/update supplier template
        let templateSaved = false;
        if (dto.saveTemplate) {
          const settings = (session.settings as ImportSettings | null) ?? {};
          const templateName =
            dto.templateName?.trim() ||
            `Shablon (${supplier?.name ?? session.fileName})`;
          const existingTpl = session.templateId
            ? await tx.purchaseImportTemplate.findFirst({
                where: { tenantId, id: session.templateId },
              })
            : null;
          if (existingTpl) {
            await tx.purchaseImportTemplate.update({
              where: { tenantId, id: existingTpl.id },
              data: {
                name: templateName,
                headerRow: session.headerRow,
                sheetName: session.sheetName,
                columnMap: session.columnMap as Prisma.InputJsonValue,
                nameTemplate: session.nameTemplate as Prisma.InputJsonValue,
                extraLabels: session.extraLabels as Prisma.InputJsonValue,
                currency: dto.currency,
                vatIncluded: Boolean(dto.vatIncluded),
                defaultUnit: settings.defaultUnit ?? 'piece',
                defaultProductType: settings.defaultProductType ?? 'PRODUCT',
                categoryId: settings.defaultCategoryId ?? null,
                synonyms: settings.synonyms
                  ? asJson(settings.synonyms)
                  : undefined,
              },
            });
          } else {
            await tx.purchaseImportTemplate.create({
              data: {
                tenantId,
                supplierId: dto.supplierId,
                name: templateName,
                headerRow: session.headerRow,
                sheetName: session.sheetName,
                columnMap: session.columnMap as Prisma.InputJsonValue,
                nameTemplate: session.nameTemplate as Prisma.InputJsonValue,
                extraLabels: session.extraLabels as Prisma.InputJsonValue,
                currency: dto.currency,
                vatIncluded: Boolean(dto.vatIncluded),
                defaultUnit: settings.defaultUnit ?? 'piece',
                defaultProductType: settings.defaultProductType ?? 'PRODUCT',
                categoryId: settings.defaultCategoryId ?? null,
                synonyms: settings.synonyms
                  ? asJson(settings.synonyms)
                  : undefined,
              },
            });
          }
          templateSaved = true;
        }

        const resultPayload: ImportResultResponse = {
          sessionId,
          receiptId: receipt.id,
          docNumber,
          docDate: docDate.toISOString(),
          currency: dto.currency,
          savedRows: usableRows.length,
          matchedCount,
          createdProductsCount: createdProductsList.length,
          skippedErrorRows: errorRows.length,
          totalQuantity: Math.round(totalQuantity * 1000) / 1000,
          totalAmount,
          templateSaved,
          createdProducts: createdProductsList,
        };

        // Audit Log (TZ §14)
        await tx.auditLog.create({
          data: {
            tenantId,
            userId: userId ?? null,
            entityType: 'PurchaseReceipt',
            entityId: receipt.id,
            action: 'CREATE',
            newValue: asJson({
              source: 'excel_import',
              fileName: session.fileName,
              fileHash: baseHash,
              savedRows: usableRows.length,
              createdProductsCount: createdProductsList.length,
              totalAmount,
              currency: dto.currency,
            }),
          },
        });

        await tx.purchaseImportSession.update({
          where: { tenantId, id: sessionId },
          data: {
            status: 'CONFIRMED',
            receiptId: receipt.id,
            supplierId: dto.supplierId,
            warehouseId: dto.warehouseId,
            fileData: null, // Moved into PurchaseImportFile
            resultJson: asJson(resultPayload),
          },
        });

        return resultPayload;
      },
      { timeout: 30_000 },
    );

    // Refresh dashboard cache and emit domain events (TZ §15)
    this.dashboardCache.invalidate(tenantId);
    const ts = new Date().toISOString();
    const emitted: PurchaseImportDomainEvent[] = [
      {
        type: 'purchase.received',
        tenantId,
        receiptId: result.receiptId,
        docNumber: result.docNumber,
        timestamp: ts,
      },
      {
        type: 'stock.changed',
        tenantId,
        receiptId: result.receiptId,
        docNumber: result.docNumber,
        timestamp: ts,
      },
      {
        type: 'entry.created',
        tenantId,
        receiptId: result.receiptId,
        docNumber: result.docNumber,
        timestamp: ts,
      },
    ];
    for (const evt of emitted) {
      this.events.emit(evt.type, evt);
      this.logger.log(
        `event=${evt.type} tenant=${evt.tenantId} receipt=${evt.receiptId} doc=${evt.docNumber}`,
      );
    }

    return result;
  }

  // ─── 8. RESULT & SOURCE FILE DOWNLOAD ─────────────────────────

  async getResult(
    tenantId: string,
    sessionId: string,
  ): Promise<ImportResultResponse> {
    const session = await this.prisma.purchaseImportSession.findFirst({
      where: { tenantId, id: sessionId },
      select: { status: true, resultJson: true },
    });
    if (!session) {
      throw new NotFoundException(
        'Import sessiyasi topilmadi / Сессия импорта не найдена',
      );
    }
    if (session.status !== 'CONFIRMED' || !session.resultJson) {
      throw new BadRequestException(
        'Import hali tasdiqlanmagan / Импорт ещё не подтверждён',
      );
    }
    return session.resultJson as unknown as ImportResultResponse;
  }

  async getSourceFile(tenantId: string, receiptId: string) {
    const file = await this.prisma.purchaseImportFile.findFirst({
      where: { tenantId, receiptId },
    });
    if (!file) {
      throw new NotFoundException(
        'Biriktirilgan asl fayl topilmadi / Прикреплённый исходный файл не найден',
      );
    }
    return file;
  }

  // ─── 9. SUPPLIER TEMPLATES CRUD ───────────────────────────────

  async listTemplates(tenantId: string, supplierId?: string) {
    return this.prisma.purchaseImportTemplate.findMany({
      where: {
        tenantId,
        ...(supplierId ? { supplierId } : {}),
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async createTemplate(tenantId: string, dto: SaveImportTemplateDto) {
    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.supplierId,
      category: dto.categoryId,
    });
    return this.prisma.purchaseImportTemplate.create({
      data: {
        tenantId,
        supplierId: dto.supplierId,
        name: dto.name.trim(),
        headerRow: dto.headerRow ?? 1,
        sheetName: dto.sheetName ?? null,
        columnMap: asJson(dto.columnMap),
        nameTemplate: asJson(dto.nameTemplate),
        extraLabels: dto.extraLabels ? asJson(dto.extraLabels) : undefined,
        currency: dto.currency ?? null,
        vatIncluded: Boolean(dto.vatIncluded),
        defaultUnit: dto.defaultUnit ?? 'piece',
        defaultProductType: dto.defaultProductType ?? 'PRODUCT',
        categoryId: dto.categoryId ?? null,
        synonyms: dto.synonyms ? asJson(dto.synonyms) : undefined,
      },
    });
  }

  async updateTemplate(
    tenantId: string,
    id: string,
    dto: UpdateImportTemplateDto,
  ) {
    const existing = await this.prisma.purchaseImportTemplate.findFirst({
      where: { tenantId, id },
    });
    if (!existing) {
      throw new NotFoundException('Shablon topilmadi / Шаблон не найден');
    }
    if (dto.categoryId) {
      await assertTenantOwned(this.prisma, tenantId, {
        category: dto.categoryId,
      });
    }
    return this.prisma.purchaseImportTemplate.update({
      where: { tenantId, id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.headerRow !== undefined ? { headerRow: dto.headerRow } : {}),
        ...(dto.sheetName !== undefined ? { sheetName: dto.sheetName } : {}),
        ...(dto.columnMap !== undefined
          ? { columnMap: asJson(dto.columnMap) }
          : {}),
        ...(dto.nameTemplate !== undefined
          ? { nameTemplate: asJson(dto.nameTemplate) }
          : {}),
        ...(dto.extraLabels !== undefined
          ? { extraLabels: asJson(dto.extraLabels) }
          : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.vatIncluded !== undefined
          ? { vatIncluded: dto.vatIncluded }
          : {}),
        ...(dto.defaultUnit !== undefined
          ? { defaultUnit: dto.defaultUnit }
          : {}),
        ...(dto.defaultProductType !== undefined
          ? { defaultProductType: dto.defaultProductType }
          : {}),
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.synonyms !== undefined
          ? { synonyms: asJson(dto.synonyms) }
          : {}),
      },
    });
  }

  async deleteTemplate(tenantId: string, id: string) {
    const existing = await this.prisma.purchaseImportTemplate.findFirst({
      where: { tenantId, id },
    });
    if (!existing) {
      throw new NotFoundException('Shablon topilmadi / Шаблон не найден');
    }
    await this.prisma.purchaseImportTemplate.delete({
      where: { tenantId, id },
    });
    return { deleted: true };
  }
}
