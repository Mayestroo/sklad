import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import {
  guessColumnMapping,
  isSummaryRow,
  parseLocalizedNumber,
} from '../../../../../shared/purchases/import-normalizer';
import { MAX_PURCHASE_IMPORT_ROWS } from './purchase-import-upload';

export interface ParsedSheetMatrix {
  sheets: string[];
  sheetName: string;
  /** 1-indexed rows of text cells (merged cells already propagated). */
  rows: string[][];
  suggestedHeaderRow: number;
  supplierDocNumber: string | null;
  supplierDocDate: string | null;
  fileTotalAmount: number | null;
  encoding?: 'utf-8' | 'windows-1251';
  delimiter?: string;
}

export interface ExtractedSheetData {
  headerRow: number;
  headers: string[];
  sampleRows: string[][];
  dataRows: Array<{ rowNo: number; cells: string[] }>;
  fileTotalAmount: number | null;
}

function isZipHeader(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  );
}

function isExecutableOrOleHeader(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  // MZ (PE executable)
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  // ELF
  if (
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return true;
  }
  // OLE2 compound file (.xls/.doc with possible macros)
  if (
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    return true;
  }
  return false;
}

/**
 * Decodes CSV bytes trying UTF-8 (with or without BOM) first, falling back to
 * Windows-1251 (Cyrillic) so Russian/Uzbek exports from 1C/Excel read cleanly.
 */
export function decodeCsvBuffer(buffer: Buffer): {
  text: string;
  encoding: 'utf-8' | 'windows-1251';
} {
  // Strip UTF-8 BOM if present
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    return { text: decoder.decode(buffer.subarray(3)), encoding: 'utf-8' };
  }

  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    return { text: utf8.decode(buffer), encoding: 'utf-8' };
  } catch {
    const cp1251 = new TextDecoder('windows-1251');
    return { text: cp1251.decode(buffer), encoding: 'windows-1251' };
  }
}

/** Auto-detects CSV delimiter among `;`, `,`, and `\t`. */
export function detectCsvDelimiter(text: string): string {
  const candidates = [';', ',', '\t'];
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 12);

  if (sampleLines.length === 0) return ';';

  let bestDelim = ';';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (!inQuotes && ch === delim) {
          count++;
        }
      }
      return count;
    });
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;
    const avg = nonZero.reduce((a, b) => a + b, 0) / nonZero.length;
    const consistency = nonZero.length / sampleLines.length;
    // Prefer semicolon slightly on ties (standard in RU/UZ Excel CSV exports)
    const tieBreak = delim === ';' ? 0.05 : 0;
    const score = avg * consistency + tieBreak;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

/** Parses RFC-4180-like CSV text respecting quoted fields and escaped quotes. */
export function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

/** Converts an ExcelJS cell value to clean display text without losing strings like "10*10*30". */
export function excelCellToText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText
        .map((p) => p.text)
        .join('')
        .trim();
    }
    if ('hyperlink' in value) {
      return String(value.text ?? value.hyperlink ?? '').trim();
    }
    if ('formula' in value || 'sharedFormula' in value) {
      const formulaRes = (value as ExcelJS.CellFormulaValue).result;
      if (formulaRes !== undefined && formulaRes !== null) {
        return excelCellToText(formulaRes);
      }
      return '';
    }
    if ('text' in value) {
      const t = (value as { text: unknown }).text;
      return typeof t === 'string' ? t.trim() : '';
    }
  }
  return '';
}

/** Parses Excel range string like `A2:C4` into 1-indexed coordinates. */
function parseMergeRange(range: string): {
  top: number;
  left: number;
  bottom: number;
  right: number;
} | null {
  const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) return null;
  const colToIdx = (letters: string) => {
    let idx = 0;
    for (const ch of letters.toUpperCase()) {
      idx = idx * 26 + (ch.charCodeAt(0) - 64);
    }
    return idx;
  };
  return {
    left: colToIdx(m[1]),
    top: parseInt(m[2], 10),
    right: colToIdx(m[3]),
    bottom: parseInt(m[4], 10),
  };
}

/**
 * Extracts text matrix from an ExcelJS worksheet, expanding merged cells so
 * the top-left value fills every blank cell below/beside it (TZ §4).
 */
function worksheetToMatrix(sheet: ExcelJS.Worksheet): string[][] {
  const rowCount = Math.min(sheet.rowCount || 0, MAX_PURCHASE_IMPORT_ROWS + 50);
  if (rowCount === 0) return [];

  // Determine widest column across rows (capped to avoid pathological sparse sheets)
  let colCount = 0;
  for (let r = 1; r <= Math.min(rowCount, 200); r++) {
    const row = sheet.getRow(r);
    colCount = Math.max(colCount, Math.min(row.cellCount || 0, 60));
  }
  if (colCount === 0) colCount = Math.min(sheet.columnCount || 0, 60);
  if (colCount === 0) return [];

  const matrix: string[][] = [];
  for (let r = 1; r <= rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= colCount; c++) {
      cells.push(excelCellToText(row.getCell(c).value));
    }
    matrix.push(cells);
  }

  // Propagate merged cell values into all cells of the merged range
  const merges: string[] =
    (sheet.model as { merges?: string[] } | undefined)?.merges ?? [];
  for (const mergeRange of merges) {
    const parsed = parseMergeRange(mergeRange);
    if (!parsed) continue;
    const { top, left, bottom, right } = parsed;
    if (top > matrix.length || left > colCount) continue;
    const masterValue = matrix[top - 1]?.[left - 1] ?? '';
    if (!masterValue) continue;
    for (let r = top; r <= Math.min(bottom, matrix.length); r++) {
      for (let c = left; c <= Math.min(right, colCount); c++) {
        if (!matrix[r - 1][c - 1]) {
          matrix[r - 1][c - 1] = masterValue;
        }
      }
    }
  }

  return matrix;
}

/** Auto-detects which 1-indexed row is the table header by scoring synonym hits. */
export function detectHeaderRow(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 25);
  let bestRow = 1;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = matrix[i];
    const nonEmpty = row.filter((c) => c.trim().length > 0);
    if (nonEmpty.length < 2) continue;

    const guessed = guessColumnMapping(row);
    const mappedFields = Object.values(guessed).filter((f) => f !== 'ignore');
    let score = mappedFields.length * 10;
    if (mappedFields.includes('name')) score += 15;
    if (mappedFields.includes('quantity')) score += 12;
    if (mappedFields.includes('unitPrice')) score += 12;
    if (mappedFields.includes('totalPrice')) score += 6;

    // Penalize rows that look like numeric data rows
    const numericCells = nonEmpty.filter(
      (c) => /^[\d\s.,-]+$/.test(c.trim()) && c.trim().length > 0,
    ).length;
    score -= numericCells * 5;

    // Mild preference for earlier rows on ties
    score += Math.max(0, 10 - i) * 0.1;

    if (score > bestScore) {
      bestScore = score;
      bestRow = i + 1;
    }
  }

  return bestRow;
}

/** Scans preamble rows above the header for optional supplier invoice number & date. */
function extractDocMetadata(
  matrix: string[][],
  headerRow: number,
): { supplierDocNumber: string | null; supplierDocDate: string | null } {
  let supplierDocNumber: string | null = null;
  let supplierDocDate: string | null = null;

  for (let i = 0; i < Math.min(headerRow - 1, matrix.length); i++) {
    const line = matrix[i].filter(Boolean).join(' ');
    if (!line) continue;

    if (!supplierDocNumber) {
      const numMatch = line.match(
        /(?:№|no\.?|raqami|накладная|счет-фактура|счёт-фактура|hujjat)\s*№?\s*([a-zA-Zа-яА-Я0-9\-/]+)/i,
      );
      if (numMatch?.[1] && numMatch[1].length <= 40) {
        supplierDocNumber = numMatch[1].trim();
      }
    }

    if (!supplierDocDate) {
      const dmy = line.match(/\b(\d{2})\.(\d{2})\.(\d{4})\b/);
      if (dmy) {
        supplierDocDate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      } else {
        const iso = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
        if (iso) supplierDocDate = iso[1];
      }
    }
  }

  return { supplierDocNumber, supplierDocDate };
}

/** Parses an uploaded `.xlsx` or `.csv` buffer into a sheet matrix. */
export async function parsePurchaseImportFile(
  buffer: Buffer,
  fileName: string,
  requestedSheetName?: string | null,
): Promise<ParsedSheetMatrix> {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestException("Fayl bo'sh / Файл пуст");
  }

  if (isExecutableOrOleHeader(buffer)) {
    throw new BadRequestException(
      "Xavfsiz bo'lmagan yoki eskirgan fayl formati rad etildi. Faqat .xlsx yoki .csv yuklang / Небезопасный или устаревший формат файла отклонён. Загрузите .xlsx или .csv",
    );
  }

  const lower = fileName.toLowerCase();
  if (/\.(xlsm|xlsb|xlam|xltm)$/.test(lower)) {
    throw new BadRequestException(
      'Makroli fayllar (.xlsm) rad etiladi / Файлы с макросами (.xlsm) запрещены',
    );
  }

  if (lower.endsWith('.csv')) {
    const { text, encoding } = decodeCsvBuffer(buffer);
    const delimiter = detectCsvDelimiter(text);
    const rows = parseCsvRows(text, delimiter);
    if (rows.length === 0) {
      throw new BadRequestException("CSV fayl bo'sh / CSV файл пуст");
    }
    const suggestedHeaderRow = detectHeaderRow(rows);
    const meta = extractDocMetadata(rows, suggestedHeaderRow);
    return {
      sheets: ['CSV'],
      sheetName: 'CSV',
      rows,
      suggestedHeaderRow,
      ...meta,
      fileTotalAmount: null,
      encoding,
      delimiter,
    };
  }

  if (!lower.endsWith('.xlsx')) {
    throw new BadRequestException(
      'Faqat .xlsx va .csv fayllari qo‘llab-quvvatlanadi / Поддерживаются только .xlsx и .csv',
    );
  }

  if (!isZipHeader(buffer)) {
    throw new BadRequestException(
      'Fayl haqiqiy .xlsx emas / Файл не является корректным .xlsx',
    );
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new BadRequestException(
      "Excel faylini o'qib bo'lmadi. Fayl buzilgan bo'lishi mumkin / Не удалось прочитать Excel-файл",
    );
  }

  const sheets = workbook.worksheets.map((ws) => ws.name);
  if (sheets.length === 0) {
    throw new BadRequestException(
      'Excel faylida varaq topilmadi / В файле Excel нет листов',
    );
  }

  const targetSheet =
    (requestedSheetName && workbook.getWorksheet(requestedSheetName)) ||
    workbook.worksheets[0];

  const rows = worksheetToMatrix(targetSheet);
  const suggestedHeaderRow = detectHeaderRow(rows);
  const meta = extractDocMetadata(rows, suggestedHeaderRow);

  return {
    sheets,
    sheetName: targetSheet.name,
    rows,
    suggestedHeaderRow,
    ...meta,
    fileTotalAmount: null,
  };
}

/**
 * Slices a sheet matrix from the chosen headerRow, skipping empty and summary
 * rows ("Jami", "Итого"), while capturing the file's total amount if present.
 */
export function extractRowsFromMatrix(
  matrix: string[][],
  headerRow: number,
): ExtractedSheetData {
  const safeHeaderRow = Math.max(1, Math.min(headerRow, matrix.length || 1));
  const rawHeaders = matrix[safeHeaderRow - 1] ?? [];
  const headers = rawHeaders.map((h, i) => h.trim() || `Ustun ${i + 1}`);

  const dataRows: Array<{ rowNo: number; cells: string[] }> = [];
  let fileTotalAmount: number | null = null;

  for (let i = safeHeaderRow; i < matrix.length; i++) {
    const cells = matrix[i];
    if (!cells || cells.every((c) => !c.trim())) continue;

    if (isSummaryRow(cells)) {
      // Try to capture the largest numeric value on the summary line as file total
      const numbers = cells
        .map((c) => parseLocalizedNumber(c).value)
        .filter((n): n is number => n !== null && n > 0);
      if (numbers.length > 0 && fileTotalAmount === null) {
        fileTotalAmount = Math.max(...numbers);
      }
      continue;
    }

    if (dataRows.length >= MAX_PURCHASE_IMPORT_ROWS) {
      throw new BadRequestException(
        `Faylda juda ko'p qator bor (maksimum ${MAX_PURCHASE_IMPORT_ROWS}) / В файле слишком много строк (максимум ${MAX_PURCHASE_IMPORT_ROWS})`,
      );
    }

    dataRows.push({ rowNo: i + 1, cells });
  }

  const sampleRows = dataRows.slice(0, 5).map((r) => r.cells);

  return {
    headerRow: safeHeaderRow,
    headers,
    sampleRows,
    dataRows,
    fileTotalAmount,
  };
}

/**
 * Generates a clean sample `.xlsx` workbook matching TZ §3.2 and test scenario A.
 */
export async function generateSamplePurchaseWorkbook(
  locale: 'uz' | 'ru' = 'uz',
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tradeops';
  wb.created = new Date();

  const sheet = wb.addWorksheet(locale === 'ru' ? 'Приход' : 'Kirim');
  sheet.columns = [
    { header: locale === 'ru' ? 'Артикул' : 'Artikul', key: 'code', width: 14 },
    {
      header: locale === 'ru' ? 'Штрихкод' : 'Shtrix-kod',
      key: 'barcode',
      width: 16,
    },
    {
      header: locale === 'ru' ? 'Наименование' : 'Mahsulot',
      key: 'name',
      width: 22,
    },
    { header: locale === 'ru' ? 'Цвет' : 'Rang', key: 'color', width: 14 },
    { header: locale === 'ru' ? 'Размер' : "O'lcham", key: 'size', width: 14 },
    { header: locale === 'ru' ? 'Тип' : 'Tur', key: 'variant', width: 12 },
    { header: locale === 'ru' ? 'Кол-во' : 'Miqdor', key: 'qty', width: 12 },
    { header: locale === 'ru' ? 'Ед. изм.' : 'Birlik', key: 'unit', width: 12 },
    { header: locale === 'ru' ? 'Цена' : 'Narx', key: 'price', width: 14 },
    { header: locale === 'ru' ? 'Сумма' : 'Summa', key: 'total', width: 16 },
    {
      header: locale === 'ru' ? 'Валюта' : 'Valyuta',
      key: 'currency',
      width: 10,
    },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

  const sample = [
    {
      code: 'GR-1040-BLK-M',
      barcode: '478000010001',
      name: 'Грильято',
      color: 'чёрный',
      size: '10*10*40',
      variant: 'мама',
      qty: 120,
      unit: 'dona',
      price: 15000,
      total: 1800000,
      currency: 'UZS',
    },
    {
      code: 'GR-1040-BLK-P',
      barcode: '478000010002',
      name: 'Грильято',
      color: 'черный',
      size: '10x10x40',
      variant: 'папа',
      qty: 120,
      unit: 'dona',
      price: 15000,
      total: 1800000,
      currency: 'UZS',
    },
    {
      code: 'GR-1040-WHT-M',
      barcode: '478000010003',
      name: 'Грильято',
      color: 'белый',
      size: '10×10×40',
      variant: 'мама',
      qty: 80,
      unit: 'шт',
      price: 14500,
      total: 1160000,
      currency: 'UZS',
    },
    {
      code: 'GR-1540-GRY-P',
      barcode: '',
      name: 'Грильято',
      color: 'серый',
      size: '15*15*40',
      variant: 'папа',
      qty: 60,
      unit: 'dona',
      price: 18000,
      total: 1080000,
      currency: 'UZS',
    },
  ];

  for (const r of sample) {
    sheet.addRow(r);
  }
  sheet.addRow({
    name: locale === 'ru' ? 'Итого' : 'Jami',
    qty: 380,
    total: 5840000,
  });

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
