import * as ExcelJS from 'exceljs';
import { BadRequestException } from '@nestjs/common';
import {
  buildProductDisplayName,
  csvFormulaGuard,
  guessColumnMapping,
  normalizeForMatch,
  normalizeUnitCode,
  parseLocalizedNumber,
} from '../../../../../shared/purchases/import-normalizer';
import {
  decodeCsvBuffer,
  detectCsvDelimiter,
  extractRowsFromMatrix,
  generateSamplePurchaseWorkbook,
  parsePurchaseImportFile,
} from './purchase-import-parser';
import {
  PurchaseImportMatcherService,
  type CatalogProductIndexItem,
  type MatcherContext,
} from './purchase-import-matcher.service';

describe('purchase import normalizer (TZ §5.2, §12, §16)', () => {
  it('treats 10*10*40, 10x10x40, 10х10х40, and 10×10×40 as identical (Test B)', () => {
    const k1 = normalizeForMatch('Грильято, чёрный, 10*10*40, мама');
    const k2 = normalizeForMatch('Грильято черный 10x10x40 mama');
    const k3 = normalizeForMatch('Грильято, qora, 10×10×40, мама');
    const k4 = normalizeForMatch('Грильято  чёрный  10х10х40  мама');

    expect(k1).toBe(k2);
    expect(k2).toBe(k3);
    expect(k3).toBe(k4);
  });

  it('unifies Cyrillic and Latin lookalike letters', () => {
    expect(normalizeForMatch('сase 10*20')).toBe(
      normalizeForMatch('case 10x20'),
    );
    expect(normalizeForMatch('чёрный')).toBe(normalizeForMatch('черный'));
  });

  it('assembles display name from template (Test A)', () => {
    const name = buildProductDisplayName({
      name: 'Грильято',
      color: 'чёрный',
      size: '10*10*40',
      variant: 'мама',
    });
    expect(name).toBe('Грильято, чёрный, 10×10×40, мама');
  });

  it('parses localized numbers and flags trailing unit text', () => {
    expect(parseLocalizedNumber('1 245')).toEqual({
      value: 1245,
      hadText: false,
      strippedText: undefined,
    });
    expect(parseLocalizedNumber('1 245,50')).toEqual({
      value: 1245.5,
      hadText: false,
      strippedText: undefined,
    });
    expect(parseLocalizedNumber('1245.5').value).toBe(1245.5);
    const withText = parseLocalizedNumber('12 dona');
    expect(withText.value).toBe(12);
    expect(withText.hadText).toBe(true);
  });

  it('guesses multilingual column headers', () => {
    const mapped = guessColumnMapping([
      '№',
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
    expect(mapped['1']).toBe('supplierCode');
    expect(mapped['2']).toBe('name');
    expect(mapped['3']).toBe('color');
    expect(mapped['4']).toBe('size');
    expect(mapped['5']).toBe('variant');
    expect(mapped['6']).toBe('quantity');
    expect(mapped['7']).toBe('unit');
    expect(mapped['8']).toBe('unitPrice');
    expect(mapped['9']).toBe('totalPrice');
  });

  it('maps Uzbek/Russian units to canonical enum codes', () => {
    expect(normalizeUnitCode('dona')).toEqual({ code: 'piece', matched: true });
    expect(normalizeUnitCode('шт.')).toEqual({ code: 'piece', matched: true });
    expect(normalizeUnitCode('пог.м')).toEqual({
      code: 'meter',
      matched: true,
    });
    expect(normalizeUnitCode('kg')).toEqual({ code: 'kg', matched: true });
    expect(normalizeUnitCode('qop')).toEqual({ code: 'pack', matched: true });
    expect(normalizeUnitCode('xyzunit')).toEqual({
      code: null,
      matched: false,
    });
  });

  it('guards spreadsheet formula injection on export', () => {
    expect(csvFormulaGuard('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvFormulaGuard('+123')).toBe("'+123");
    expect(csvFormulaGuard('-cmd')).toBe("'-cmd");
    expect(csvFormulaGuard('@foo')).toBe("'@foo");
    expect(csvFormulaGuard('Грильято')).toBe('Грильято');
  });
});

describe('purchase import parser (TZ §4, §16)', () => {
  it('decodes Windows-1251 Cyrillic CSV correctly (Test N)', () => {
    // "Грильято;12;15000" encoded in Windows-1251
    const cp1251 = Buffer.from([
      0xc3, 0xf0, 0xe8, 0xeb, 0xfc, 0xff, 0xf2, 0xee, 0x3b, 0x31, 0x32, 0x3b,
      0x31, 0x35, 0x30, 0x30, 0x30,
    ]);
    const decoded = decodeCsvBuffer(cp1251);
    expect(decoded.encoding).toBe('windows-1251');
    expect(decoded.text).toBe('Грильято;12;15000');
    expect(detectCsvDelimiter(decoded.text)).toBe(';');
  });

  it('rejects macro-enabled .xlsm files', async () => {
    await expect(
      parsePurchaseImportFile(Buffer.from('dummy'), 'evil.xlsm'),
    ).rejects.toThrow(BadRequestException);
  });

  it('propagates merged cells and skips summary rows (Jami / Итого)', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Sheet1');
    sheet.addRow(['Mahsulot', 'Rang', 'Miqdor', 'Narx', 'Summa']);
    sheet.addRow(['Грильято', 'чёрный', 10, 1000, 10000]);
    sheet.addRow(['', 'белый', 5, 1200, 6000]);
    sheet.mergeCells('A2:A3');
    sheet.addRow(['Jami', '', 15, '', 16000]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await parsePurchaseImportFile(buf, 'test.xlsx');
    const extracted = extractRowsFromMatrix(
      parsed.rows,
      parsed.suggestedHeaderRow,
    );
    expect(extracted.dataRows.length).toBe(2);
    expect(extracted.dataRows[0].cells[0]).toBe('Грильято');
    expect(extracted.dataRows[1].cells[0]).toBe('Грильято');
    expect(extracted.fileTotalAmount).toBe(16000);
  });

  it('generates valid sample workbook that parses cleanly', async () => {
    const buf = await generateSamplePurchaseWorkbook('uz');
    const parsed = await parsePurchaseImportFile(buf, 'kirim_namuna.xlsx');
    const extracted = extractRowsFromMatrix(
      parsed.rows,
      parsed.suggestedHeaderRow,
    );
    expect(extracted.dataRows.length).toBe(4);
    expect(extracted.fileTotalAmount).toBe(5840000);
  });
});

describe('purchase import matcher (TZ §7, §12, §16)', () => {
  const matcher = new PurchaseImportMatcherService({} as never);

  function makeContext(overrides?: Partial<MatcherContext>): MatcherContext {
    const p1: CatalogProductIndexItem = {
      id: 'prod-1',
      sku: 'GR-1',
      barcode: '47800001',
      supplierCode: 'SUP-01',
      nameUz: 'Грильято, чёрный, 10×10×40, мама',
      nameRu: 'Грильято, чёрный, 10×10×40, мама',
      nameRaw: { uz: 'Грильято, чёрный, 10×10×40, мама' },
      normalizedNames: [normalizeForMatch('Грильято, чёрный, 10×10×40, мама')],
      unitOfMeasure: 'piece',
      type: 'PRODUCT',
      categoryId: null,
      lastPurchasePrice: 10000,
      lastPurchaseCurrency: 'UZS',
    };
    const p2: CatalogProductIndexItem = {
      id: 'prod-2',
      sku: 'GR-2',
      barcode: '47800002',
      supplierCode: 'SUP-02',
      nameUz: 'Профиль потолочный алюминиевый 600 мм',
      nameRu: 'Профиль потолочный алюминиевый 600 мм',
      nameRaw: { uz: 'Профиль потолочный алюминиевый 600 мм' },
      normalizedNames: [
        normalizeForMatch('Профиль потолочный алюминиевый 600 мм'),
      ],
      unitOfMeasure: 'piece',
      type: 'PRODUCT',
      categoryId: null,
      lastPurchasePrice: null,
      lastPurchaseCurrency: null,
    };
    const byBarcode = new Map([
      ['47800001', p1],
      ['47800002', p2],
    ]);
    const bySupplierCode = new Map([
      ['sup-01', p1],
      ['sup-02', p2],
    ]);
    const byNormalizedName = new Map([
      [p1.normalizedNames[0], p1],
      [p2.normalizedNames[0], p2],
    ]);
    return {
      catalog: [p1, p2],
      byBarcode,
      bySupplierCode,
      byNormalizedName,
      tokenIndex: new Map(),
      trigramIndex: new Map(),
      categoryByName: new Map(),
      synonyms: null,
      canCreateProducts: true,
      defaultUnit: 'piece',
      defaultProductType: 'PRODUCT',
      defaultCategoryId: null,
      defaultCurrency: 'UZS',
      priceSource: 'unitPrice',
      priceVarianceThresholdPercent: 20,
      ...overrides,
    };
  }

  it('matches by barcode, supplierCode, normalized name, flags ambiguous & new (Tests C, D, E, F, J)', () => {
    const ctx = makeContext();
    const headers = [
      'barcode',
      'code',
      'name',
      'color',
      'size',
      'variant',
      'qty',
      'price',
      'total',
    ];
    const colMap = {
      '0': 'barcode' as const,
      '1': 'supplierCode' as const,
      '2': 'name' as const,
      '3': 'color' as const,
      '4': 'size' as const,
      '5': 'variant' as const,
      '6': 'quantity' as const,
      '7': 'unitPrice' as const,
      '8': 'totalPrice' as const,
    };

    const rows = matcher.matchRows(
      [
        // Exact barcode + price variance (+30%) + sum mismatch
        {
          rowNo: 2,
          cells: [
            '47800001',
            '',
            'Different',
            '',
            '',
            '',
            '10',
            '13000',
            '120000',
          ],
        },
        // Normalized name match with variant spelling
        {
          rowNo: 3,
          cells: [
            '',
            '',
            'Грильято',
            'qora',
            '10*10*40',
            'mama',
            '5',
            '10000',
            '50000',
          ],
        },
        // New product with missing price
        {
          rowNo: 4,
          cells: ['', '', 'Yangi LED Panel', 'белый', '60x60', '', '8', '', ''],
        },
        // Missing quantity error (Test J)
        { rowNo: 5, cells: ['', '', 'Broken Row', '', '', '', '', '5000', ''] },
        // Ambiguous similar name (Test D)
        {
          rowNo: 6,
          cells: [
            '',
            '',
            'Профиль потолочный алюминиевый',
            '',
            '600',
            '',
            '3',
            '5000',
            '15000',
          ],
        },
      ],
      headers,
      colMap,
      ['name', 'color', 'size', 'variant'],
      ctx,
    );

    expect(rows[0].matchStatus).toBe('MATCHED');
    expect(rows[0].productId).toBe('prod-1');
    expect(rows[0].warnings.some((w) => w.code === 'PRICE_VARIANCE')).toBe(
      true,
    );
    expect(rows[0].warnings.some((w) => w.code === 'TOTAL_MISMATCH')).toBe(
      true,
    );

    expect(rows[1].matchStatus).toBe('MATCHED');
    expect(rows[1].productId).toBe('prod-1');

    expect(rows[2].matchStatus).toBe('NEW');
    expect(rows[2].warnings.some((w) => w.code === 'PRICE_MISSING')).toBe(true);

    expect(rows[3].matchStatus).toBe('ERROR');
    expect(rows[3].errors.some((e) => e.code === 'QTY_REQUIRED')).toBe(true);

    expect(rows[4].matchStatus).toBe('AMBIGUOUS');
    expect(rows[4].candidates.length).toBeGreaterThan(0);
    expect(rows[4].candidates[0].id).toBe('prod-2');
  });

  it('blocks NEW product rows when user lacks create permission', () => {
    const ctx = makeContext({ canCreateProducts: false });
    const rows = matcher.matchRows(
      [{ rowNo: 2, cells: ['Brand New Item', '5', '1000'] }],
      ['name', 'qty', 'price'],
      { '0': 'name', '1': 'quantity', '2': 'unitPrice' },
      ['name'],
      ctx,
    );
    expect(rows[0].matchStatus).toBe('ERROR');
    expect(
      rows[0].errors.some((e) => e.code === 'CREATE_PRODUCT_FORBIDDEN'),
    ).toBe(true);
  });
});
