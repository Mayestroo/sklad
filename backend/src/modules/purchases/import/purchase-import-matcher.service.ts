import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import {
  buildProductDisplayName,
  computeStringSimilarity,
  DEFAULT_NAME_TEMPLATE,
  normalizeCurrencyCode,
  normalizeForMatch,
  normalizeUnitCode,
  parseLocalizedNumber,
} from '../../../../../shared/purchases/import-normalizer';
import type {
  CanonicalUnitCode,
  ImportCandidate,
  ImportFieldKey,
  ImportMatchStatus,
  ImportNameTemplatePart,
  ImportRowMessage,
  ImportSettings,
} from '../../../../../shared/types/purchase-import';

export interface CatalogProductIndexItem {
  id: string;
  sku: string;
  barcode: string | null;
  supplierCode: string | null;
  nameUz: string;
  nameRu: string;
  nameRaw: { uz?: string; ru?: string } | string;
  normalizedNames: string[];
  unitOfMeasure: string;
  type: string;
  categoryId: string | null;
  lastPurchasePrice: number | null;
  lastPurchaseCurrency: string | null;
}

export interface MatcherContext {
  catalog: CatalogProductIndexItem[];
  byBarcode: Map<string, CatalogProductIndexItem>;
  bySupplierCode: Map<string, CatalogProductIndexItem>;
  byNormalizedName: Map<string, CatalogProductIndexItem>;
  tokenIndex: Map<string, CatalogProductIndexItem[]>;
  trigramIndex: Map<string, CatalogProductIndexItem[]>;
  categoryByName: Map<string, string>;
  synonyms: Record<string, string> | null;
  canCreateProducts: boolean;
  defaultUnit: CanonicalUnitCode;
  defaultProductType: 'PRODUCT' | 'RAW_MATERIAL';
  defaultCategoryId: string | null;
  defaultCurrency: string | null;
  priceSource: 'unitPrice' | 'fromTotal';
  priceVarianceThresholdPercent: number;
}

export interface MatchedRowOutput {
  rowNo: number;
  rawJson: Record<string, string>;
  parsedJson: Record<string, unknown>;
  displayName: string;
  normalizedName: string;
  matchStatus: ImportMatchStatus;
  productId: string | null;
  candidates: ImportCandidate[];
  errors: ImportRowMessage[];
  warnings: ImportRowMessage[];
  excluded: boolean;
}

function asStr(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function localizedText(name: unknown): {
  uz: string;
  ru: string;
  raw: { uz?: string; ru?: string } | string;
} {
  if (typeof name === 'string') {
    return { uz: name, ru: name, raw: name };
  }
  if (name && typeof name === 'object') {
    const obj = name as Record<string, unknown>;
    const uz = typeof obj.uz === 'string' ? obj.uz : '';
    const ru = typeof obj.ru === 'string' ? obj.ru : '';
    return { uz: uz || ru, ru: ru || uz, raw: { uz, ru } };
  }
  return { uz: '', ru: '', raw: '' };
}

@Injectable()
export class PurchaseImportMatcherService {
  constructor(private readonly prisma: PrismaService) {}

  async buildContext(
    tenantId: string,
    supplierId: string | null,
    settings: ImportSettings,
    canCreateProducts: boolean,
  ): Promise<MatcherContext> {
    const synonyms = settings.synonyms ?? null;

    const [products, supplierCodes, categories, lastItems] = await Promise.all([
      this.prisma.product.findMany({
        where: { tenantId, isActive: true },
        select: {
          id: true,
          sku: true,
          barcode: true,
          supplierCode: true,
          name: true,
          unitOfMeasure: true,
          type: true,
          categoryId: true,
        },
      }),
      supplierId
        ? this.prisma.supplierProductCode.findMany({
            where: { tenantId, supplierId },
            select: { supplierCode: true, productId: true },
          })
        : Promise.resolve([]),
      this.prisma.category.findMany({
        where: { tenantId },
        select: { id: true, name: true },
      }),
      this.prisma.purchaseReceiptItem.findMany({
        where: {
          receipt: {
            tenantId,
            status: 'POSTED',
          },
        },
        select: {
          productId: true,
          unitPrice: true,
          receipt: { select: { currency: true, docDate: true } },
        },
        orderBy: { receipt: { docDate: 'desc' } },
        take: 5000,
      }),
    ]);

    const lastPriceByProduct = new Map<
      string,
      { price: number; currency: string }
    >();
    for (const item of lastItems) {
      if (!lastPriceByProduct.has(item.productId)) {
        lastPriceByProduct.set(item.productId, {
          price: Number(item.unitPrice),
          currency: item.receipt.currency,
        });
      }
    }

    const byBarcode = new Map<string, CatalogProductIndexItem>();
    const byNormalizedName = new Map<string, CatalogProductIndexItem>();
    const tokenIndex = new Map<string, CatalogProductIndexItem[]>();
    const trigramIndex = new Map<string, CatalogProductIndexItem[]>();
    const byProductId = new Map<string, CatalogProductIndexItem>();
    const bySupplierCode = new Map<string, CatalogProductIndexItem>();
    const catalog: CatalogProductIndexItem[] = [];

    const addToIndex = (
      index: Map<string, CatalogProductIndexItem[]>,
      key: string,
      item: CatalogProductIndexItem,
    ) => {
      if (!key) return;
      const list = index.get(key);
      if (list) {
        if (list[list.length - 1] !== item) list.push(item);
      } else {
        index.set(key, [item]);
      }
    };

    for (const p of products) {
      const { uz, ru, raw } = localizedText(p.name);
      const normUz = normalizeForMatch(uz, synonyms);
      const normRu = normalizeForMatch(ru, synonyms);
      const normalizedNames = Array.from(
        new Set([normUz, normRu].filter(Boolean)),
      );
      const lastPrice = lastPriceByProduct.get(p.id);

      const item: CatalogProductIndexItem = {
        id: p.id,
        sku: p.sku,
        barcode: p.barcode?.trim() || null,
        supplierCode: p.supplierCode?.trim() || null,
        nameUz: uz,
        nameRu: ru,
        nameRaw: raw,
        normalizedNames,
        unitOfMeasure: p.unitOfMeasure,
        type: p.type,
        categoryId: p.categoryId,
        lastPurchasePrice: lastPrice?.price ?? null,
        lastPurchaseCurrency: lastPrice?.currency ?? null,
      };
      catalog.push(item);
      byProductId.set(p.id, item);

      if (item.barcode) {
        byBarcode.set(item.barcode.toLowerCase(), item);
      }
      for (const n of normalizedNames) {
        if (!byNormalizedName.has(n)) {
          byNormalizedName.set(n, item);
        }
        const seenTokens = new Set<string>();
        for (const tok of n.split(' ')) {
          if (tok.length >= 2 && !seenTokens.has(tok)) {
            seenTokens.add(tok);
            addToIndex(tokenIndex, tok, item);
          }
        }
        const compact = n.replace(/\s+/g, '');
        const seenTri = new Set<string>();
        for (let i = 0; i <= compact.length - 3; i++) {
          const tri = compact.slice(i, i + 3);
          if (!seenTri.has(tri)) {
            seenTri.add(tri);
            addToIndex(trigramIndex, tri, item);
          }
        }
      }
      if (item.supplierCode && !supplierId) {
        bySupplierCode.set(item.supplierCode.toLowerCase(), item);
      }
    }

    // Supplier-specific code mappings take highest code priority
    for (const sc of supplierCodes) {
      const product = byProductId.get(sc.productId);
      if (product) {
        bySupplierCode.set(sc.supplierCode.trim().toLowerCase(), product);
      }
    }

    const categoryByName = new Map<string, string>();
    for (const cat of categories) {
      const { uz, ru } = localizedText(cat.name);
      if (uz) categoryByName.set(normalizeForMatch(uz, synonyms), cat.id);
      if (ru) categoryByName.set(normalizeForMatch(ru, synonyms), cat.id);
    }

    return {
      catalog,
      byBarcode,
      bySupplierCode,
      byNormalizedName,
      tokenIndex,
      trigramIndex,
      categoryByName,
      synonyms,
      canCreateProducts,
      defaultUnit: settings.defaultUnit ?? 'piece',
      defaultProductType: settings.defaultProductType ?? 'PRODUCT',
      defaultCategoryId: settings.defaultCategoryId ?? null,
      defaultCurrency: settings.currency ?? null,
      priceSource: settings.priceSource ?? 'unitPrice',
      priceVarianceThresholdPercent:
        settings.priceVarianceThresholdPercent ?? 20,
    };
  }

  /**
   * Parses raw cell arrays using columnMap + nameTemplate, matches every row
   * against the catalog, and detects duplicates within the same file.
   */
  matchRows(
    rows: Array<{ rowNo: number; cells: string[] }>,
    headers: string[],
    columnMap: Record<string, ImportFieldKey>,
    nameTemplate: ImportNameTemplatePart[],
    ctx: MatcherContext,
  ): MatchedRowOutput[] {
    const template =
      nameTemplate.length > 0 ? nameTemplate : DEFAULT_NAME_TEMPLATE;

    const results: MatchedRowOutput[] = rows.map((row) =>
      this.evaluateRawRow(
        row.rowNo,
        row.cells,
        headers,
        columnMap,
        template,
        ctx,
      ),
    );

    // Detect duplicate active rows in file (same normalized name + size/variant)
    const seenByKey = new Map<string, number[]>();
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (!r.normalizedName || r.excluded) continue;
      const list = seenByKey.get(r.normalizedName) ?? [];
      list.push(i);
      seenByKey.set(r.normalizedName, list);
    }

    for (const indices of seenByKey.values()) {
      if (indices.length > 1) {
        for (const idx of indices) {
          results[idx].warnings.push({
            code: 'DUPLICATE_IN_FILE',
            messageUz: `${indices.length} ta bir xil qator. Birlashtiraymi?`,
            messageRu: `${indices.length} одинаковых строк. Объединить?`,
          });
        }
      }
    }

    // Check duplicate barcodes inside the same file mapped to different names
    const barcodeOwner = new Map<string, { name: string; indices: number[] }>();
    for (let i = 0; i < results.length; i++) {
      const bc = asStr(results[i].parsedJson.barcode).toLowerCase();
      if (!bc || results[i].excluded) continue;
      const existing = barcodeOwner.get(bc);
      if (!existing) {
        barcodeOwner.set(bc, {
          name: results[i].normalizedName,
          indices: [i],
        });
      } else {
        existing.indices.push(i);
        if (existing.name !== results[i].normalizedName) {
          results[i].errors.push({
            code: 'BARCODE_CONFLICT_FILE',
            field: 'barcode',
            messageUz: `Bu shtrix-kod faylning boshqa qatorida ishlatilgan`,
            messageRu: `Этот штрихкод уже используется в другой строке файла`,
          });
          results[i].matchStatus = 'ERROR';
        }
      }
    }

    return results;
  }

  private evaluateRawRow(
    rowNo: number,
    cells: string[],
    headers: string[],
    columnMap: Record<string, ImportFieldKey>,
    template: ImportNameTemplatePart[],
    ctx: MatcherContext,
  ): MatchedRowOutput {
    const rawJson: Record<string, string> = {};
    const fields: Record<string, string> = {};

    for (let col = 0; col < Math.max(headers.length, cells.length); col++) {
      const headerLabel = headers[col] ?? `Ustun ${col + 1}`;
      const val = (cells[col] ?? '').trim();
      if (val) rawJson[headerLabel] = val;

      const mapped = columnMap[String(col)];
      if (mapped && mapped !== 'ignore' && val) {
        fields[mapped] = fields[mapped] ? `${fields[mapped]} ${val}` : val;
      }
    }

    const displayName = buildProductDisplayName(
      {
        name: fields.name,
        color: fields.color,
        size: fields.size,
        variant: fields.variant,
        extra1: fields.extra1,
        extra2: fields.extra2,
        extra3: fields.extra3,
      },
      template,
    );

    const parsedQty = parseLocalizedNumber(fields.quantity);
    const parsedUnit = normalizeUnitCode(fields.unit);
    const parsedPrice = parseLocalizedNumber(fields.unitPrice);
    const parsedTotal = parseLocalizedNumber(fields.totalPrice);
    const parsedCurrency = normalizeCurrencyCode(fields.currency);

    let unitPrice = parsedPrice.value;
    const totalPrice = parsedTotal.value;
    const quantity = parsedQty.value;

    // If file only has "Summa" or user selected fromTotal mode, derive unitPrice = total / qty
    if (
      (ctx.priceSource === 'fromTotal' || unitPrice === null) &&
      totalPrice !== null &&
      quantity !== null &&
      quantity > 0 &&
      ctx.priceSource === 'fromTotal'
    ) {
      unitPrice = totalPrice / quantity;
    } else if (
      unitPrice === null &&
      totalPrice !== null &&
      quantity !== null &&
      quantity > 0
    ) {
      unitPrice = totalPrice / quantity;
    }

    const categoryId = fields.category
      ? (ctx.categoryByName.get(
          normalizeForMatch(fields.category, ctx.synonyms),
        ) ?? ctx.defaultCategoryId)
      : ctx.defaultCategoryId;

    const parsedJson: Record<string, unknown> = {
      name: fields.name ?? '',
      color: fields.color ?? '',
      size: fields.size ?? '',
      variant: fields.variant ?? '',
      extra1: fields.extra1 ?? '',
      extra2: fields.extra2 ?? '',
      extra3: fields.extra3 ?? '',
      supplierCode: fields.supplierCode ?? '',
      barcode: fields.barcode ?? '',
      quantity,
      rawQuantity: fields.quantity ?? '',
      quantityHadText: parsedQty.hadText,
      unit: parsedUnit.code ?? ctx.defaultUnit,
      rawUnit: fields.unit ?? '',
      unitRecognized: !fields.unit || parsedUnit.matched,
      unitPrice,
      rawUnitPrice: fields.unitPrice ?? '',
      totalPrice,
      rawTotalPrice: fields.totalPrice ?? '',
      computedTotal:
        quantity !== null && unitPrice !== null
          ? Math.round(quantity * unitPrice * 100) / 100
          : null,
      currency: parsedCurrency ?? ctx.defaultCurrency,
      categoryName: fields.category ?? null,
      categoryId,
      productType: ctx.defaultProductType,
      forceNew: false,
      lastPurchasePrice: null,
      lastPurchaseCurrency: null,
    };

    return this.evaluateParsedRow(rowNo, rawJson, parsedJson, displayName, ctx);
  }

  evaluateParsedRow(
    rowNo: number,
    rawJson: Record<string, string>,
    parsedJson: Record<string, unknown>,
    displayName: string,
    ctx: MatcherContext,
  ): MatchedRowOutput {
    const errors: ImportRowMessage[] = [];
    const warnings: ImportRowMessage[] = [];
    const normalizedName = normalizeForMatch(displayName, ctx.synonyms);

    const quantity =
      typeof parsedJson.quantity === 'number' ? parsedJson.quantity : null;
    const unitPrice =
      typeof parsedJson.unitPrice === 'number' ? parsedJson.unitPrice : null;
    const totalPrice =
      typeof parsedJson.totalPrice === 'number' ? parsedJson.totalPrice : null;
    const barcode = asStr(parsedJson.barcode);
    const supplierCode = asStr(parsedJson.supplierCode);
    const rowCurrency =
      asStr(parsedJson.currency) || asStr(ctx.defaultCurrency);
    const forceNew = Boolean(parsedJson.forceNew);

    // 1. Mandatory validations (TZ §12 — plain language, zero jargon)
    if (!displayName.trim()) {
      errors.push({
        code: 'NAME_REQUIRED',
        field: 'name',
        messageUz: "Nom ko'rsatilmagan",
        messageRu: 'Не указано название',
      });
    }

    if (quantity === null || quantity === 0) {
      errors.push({
        code: 'QTY_REQUIRED',
        field: 'quantity',
        messageUz: "Miqdor ko'rsatilmagan",
        messageRu: 'Не указано количество',
      });
    } else if (quantity < 0) {
      errors.push({
        code: 'QTY_NEGATIVE',
        field: 'quantity',
        messageUz:
          "Miqdor manfiy bo'lishi mumkin emas. Qaytarish alohida hujjat bilan",
        messageRu:
          'Количество не может быть отрицательным. Возврат — отдельным документом',
      });
    } else if (parsedJson.quantityHadText) {
      warnings.push({
        code: 'QTY_HAD_TEXT',
        field: 'quantity',
        messageUz: `${quantity} deb o'qildi, tekshiring`,
        messageRu: `Прочитано как ${quantity}, проверьте`,
      });
    }

    if (unitPrice === null || unitPrice === 0) {
      warnings.push({
        code: 'PRICE_MISSING',
        field: 'unitPrice',
        messageUz: "Narx yo'q: tannarx 0 bo'ladi",
        messageRu: 'Нет цены: себестоимость будет 0',
      });
    } else if (unitPrice < 0) {
      errors.push({
        code: 'PRICE_NEGATIVE',
        field: 'unitPrice',
        messageUz: "Narx manfiy bo'lishi mumkin emas",
        messageRu: 'Цена не может быть отрицательной',
      });
    }

    if (
      quantity !== null &&
      quantity > 0 &&
      unitPrice !== null &&
      unitPrice > 0 &&
      totalPrice !== null &&
      totalPrice > 0
    ) {
      const computed = quantity * unitPrice;
      const tolerance = Math.max(1, computed * 0.005);
      if (Math.abs(computed - totalPrice) > tolerance) {
        const fmt = (n: number) =>
          Math.round(n)
            .toString()
            .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
        warnings.push({
          code: 'TOTAL_MISMATCH',
          field: 'totalPrice',
          messageUz: `Summa mos kelmayapti: fayldagi ${fmt(totalPrice)}, hisob ${fmt(computed)}`,
          messageRu: `Сумма не совпадает: в файле ${fmt(totalPrice)}, расчёт ${fmt(computed)}`,
        });
      }
    }

    if (parsedJson.unitRecognized === false && parsedJson.rawUnit) {
      warnings.push({
        code: 'UNIT_UNKNOWN',
        field: 'unit',
        messageUz: 'Birlikni tanlang',
        messageRu: 'Выберите единицу измерения',
      });
    }

    // 2. Product matching (TZ §7 priority: barcode → supplierCode → normalized exact → similar top 3 → new)
    let matched: CatalogProductIndexItem | null = null;
    let candidates: ImportCandidate[] = [];
    let matchStatus: ImportMatchStatus = 'NEW';

    const manualProductId =
      typeof parsedJson.selectedProductId === 'string' &&
      parsedJson.selectedProductId
        ? parsedJson.selectedProductId
        : null;

    if (manualProductId) {
      matched = ctx.catalog.find((p) => p.id === manualProductId) ?? null;
      if (matched) {
        matchStatus = 'MATCHED';
      }
    } else if (!forceNew) {
      // (1) Exact barcode
      if (barcode) {
        const byBc = ctx.byBarcode.get(barcode.toLowerCase());
        if (byBc) {
          matched = byBc;
          matchStatus = 'MATCHED';
        }
      }

      // (2) Saved supplier article code
      if (!matched && supplierCode) {
        const byCode = ctx.bySupplierCode.get(supplierCode.toLowerCase());
        if (byCode) {
          matched = byCode;
          matchStatus = 'MATCHED';
          // Check barcode conflict if file provided a barcode belonging to another product
          if (barcode) {
            const bcOwner = ctx.byBarcode.get(barcode.toLowerCase());
            if (bcOwner && bcOwner.id !== matched.id) {
              errors.push({
                code: 'BARCODE_EXISTS_OTHER',
                field: 'barcode',
                messageUz: `Bu shtrix-kod '${bcOwner.nameUz || bcOwner.sku}' tovarida bor`,
                messageRu: `Этот штрихкод уже есть у товара '${bcOwner.nameRu || bcOwner.sku}'`,
              });
            }
          }
        }
      }

      // (3) Exact normalized name
      if (!matched && normalizedName) {
        const byName = ctx.byNormalizedName.get(normalizedName);
        if (byName) {
          matched = byName;
          matchStatus = 'MATCHED';
        }
      }

      // (4) Similar names (top 3 candidates using inverted token + trigram index)
      if (!matched && normalizedName && normalizedName.length >= 3) {
        const candidateSet = new Set<CatalogProductIndexItem>();
        for (const tok of normalizedName.split(' ')) {
          if (tok.length < 2) continue;
          const bucket = ctx.tokenIndex?.get(tok);
          if (bucket) {
            for (const p of bucket) candidateSet.add(p);
          }
        }
        if (candidateSet.size < 20) {
          const compact = normalizedName.replace(/\s+/g, '');
          for (let i = 0; i <= compact.length - 3; i++) {
            const bucket = ctx.trigramIndex?.get(compact.slice(i, i + 3));
            if (bucket) {
              for (const p of bucket) candidateSet.add(p);
            }
          }
        }
        const pool =
          candidateSet.size > 0
            ? Array.from(candidateSet)
            : ctx.tokenIndex && ctx.tokenIndex.size > 0
              ? []
              : ctx.catalog;
        const scored: ImportCandidate[] = [];
        for (const p of pool) {
          let best = 0;
          for (const n of p.normalizedNames) {
            const score = computeStringSimilarity(normalizedName, n);
            if (score > best) best = score;
          }
          if (best >= 0.62) {
            scored.push({
              id: p.id,
              name: p.nameUz || p.nameRu || p.sku,
              sku: p.sku,
              barcode: p.barcode,
              unitOfMeasure: p.unitOfMeasure,
              score: Math.round(best * 100),
            });
          }
        }
        scored.sort((a, b) => b.score - a.score);
        candidates = scored.slice(0, 3);
        if (candidates.length > 0) {
          matchStatus = 'AMBIGUOUS';
          warnings.push({
            code: 'AMBIGUOUS_MATCH',
            messageUz: `${candidates.length} ta o'xshash tovar topildi. Tanlang`,
            messageRu: `Найдено похожих товаров: ${candidates.length}. Выберите нужный`,
          });
        }
      }
    }

    // Check finished-product purchase block (ADR 0026)
    if (matched && matched.type === 'FINISHED_PRODUCT') {
      errors.push({
        code: 'FINISHED_PRODUCT_FORBIDDEN',
        messageUz:
          "Tayyor mahsulotni xarid orqali kirim qilib bo'lmaydi (u ishlab chiqariladi)",
        messageRu:
          'Готовую продукцию нельзя оприходовать через закупку (она производится)',
      });
    }

    // Price variance warning (>20% from last receipt in same currency)
    if (
      matched &&
      matched.lastPurchasePrice !== null &&
      matched.lastPurchasePrice > 0 &&
      unitPrice !== null &&
      unitPrice > 0 &&
      (!rowCurrency ||
        !matched.lastPurchaseCurrency ||
        rowCurrency === matched.lastPurchaseCurrency)
    ) {
      parsedJson.lastPurchasePrice = matched.lastPurchasePrice;
      parsedJson.lastPurchaseCurrency = matched.lastPurchaseCurrency;
      const diffPct =
        ((unitPrice - matched.lastPurchasePrice) / matched.lastPurchasePrice) *
        100;
      if (Math.abs(diffPct) > ctx.priceVarianceThresholdPercent) {
        const rounded = Math.round(Math.abs(diffPct));
        warnings.push({
          code: 'PRICE_VARIANCE',
          field: 'unitPrice',
          messageUz:
            diffPct > 0
              ? `Oxirgi kirimdan ${rounded}% qimmat`
              : `Oxirgi kirimdan ${rounded}% arzon`,
          messageRu:
            diffPct > 0
              ? `На ${rounded}% дороже прошлого прихода`
              : `На ${rounded}% дешевле прошлого прихода`,
        });
      }
    }

    // Check if user lacks permission to create new products (TZ §14)
    if (matchStatus === 'NEW' && !ctx.canCreateProducts) {
      errors.push({
        code: 'CREATE_PRODUCT_FORBIDDEN',
        messageUz:
          "Yangi tovar yaratish huquqingiz yo'q. Mavjud tovarni tanlang",
        messageRu:
          'Нет прав на создание нового товара. Выберите существующий товар',
      });
    }

    if (errors.length > 0) {
      matchStatus = 'ERROR';
    }

    parsedJson.computedTotal =
      quantity !== null && unitPrice !== null
        ? Math.round(quantity * unitPrice * 100) / 100
        : null;

    return {
      rowNo,
      rawJson,
      parsedJson,
      displayName,
      normalizedName,
      matchStatus,
      productId: matched?.id ?? null,
      candidates,
      errors,
      warnings,
      excluded: false,
    };
  }
}
