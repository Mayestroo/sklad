import ExcelJS from 'exceljs';
import type {
  ReportColumnDef,
  ReportResult,
  ReportRow,
} from '../../../../../shared/types/reports';
import { compareCurrencies } from '../../../common/finance/currency-aggregates';
import { formatIsoDateDot } from '../reports-summary';

const HEADER_BG = 'FF1D4ED8'; // Tradeops blue
const HEADER_FG = 'FFFFFFFF';
const SUBTOTAL_BG = 'FFEFF6FF';
const META_LABEL_COLOR = 'FF475569';
const BORDER_COLOR = 'FFCBD5E1';

function slugifyPart(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '')
    .slice(0, 32);
}

/**
 * Builds TZ §7.4 filename: `[Company][Report][Period].[ext]`
 * e.g. `OrientTrading_Sotuv_2026-11.xlsx`.
 */
export function buildReportFileName(
  report: ReportResult,
  ext: 'xlsx' | 'csv' | 'pdf',
): string {
  const company =
    slugifyPart(report.meta.companyName.uz || 'Company') || 'Company';
  const reportPart = slugifyPart(report.meta.code) || 'Report';
  const from = report.meta.periodFrom;
  const to = report.meta.periodTo;
  const sameMonth =
    from.slice(0, 7) === to.slice(0, 7) &&
    from.endsWith('-01') &&
    Number(to.slice(8, 10)) >= 28;
  const periodPart = sameMonth ? from.slice(0, 7) : `${from}_${to}`;
  return `${company}_${reportPart}_${periodPart}.${ext}`;
}

function columnLetter(colIndex1Based: number): string {
  let num = colIndex1Based;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(name: string): string {
  return (
    name
      .replace(/[\\/*?:[\]]/g, '')
      .trim()
      .slice(0, 31) || 'Sheet'
  );
}

function writeTableSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  title: string,
  locale: 'uz' | 'ru',
  columns: ReportColumnDef[],
  rows: ReportRow[],
) {
  const ws = wb.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ state: 'frozen', ySplit: 3 }],
  });

  // Row 1: Title
  ws.getCell(1, 1).value = title;
  ws.getCell(1, 1).font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
  if (columns.length > 1) {
    ws.mergeCells(1, 1, 1, columns.length);
  }

  // Row 2: Blank spacer
  ws.getRow(2).height = 6;

  // Row 3: Header
  const headerRow = ws.getRow(3);
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.label[locale];
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: HEADER_BG },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col.align === 'right' ? 'right' : 'left',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER_COLOR } },
      bottom: { style: 'thin', color: { argb: BORDER_COLOR } },
      left: { style: 'thin', color: { argb: BORDER_COLOR } },
      right: { style: 'thin', color: { argb: BORDER_COLOR } },
    };
  });
  headerRow.height = 22;

  const firstDataRow = 4;
  rows.forEach((row, rIdx) => {
    const excelRow = ws.getRow(firstDataRow + rIdx);
    columns.forEach((col, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      const raw = row.cells[col.key];
      if (col.type === 'date' && typeof raw === 'string') {
        cell.value = formatIsoDateDot(raw);
      } else if (
        (col.type === 'money' ||
          col.type === 'number' ||
          col.type === 'percent') &&
        typeof raw === 'number'
      ) {
        // Real numeric values (never text strings) — TZ §7.2.
        cell.value = raw;
        cell.numFmt = col.type === 'percent' ? '0.0"%"' : '#,##0.##';
      } else {
        cell.value = raw ?? '';
      }
      cell.alignment = {
        horizontal:
          col.align === 'right' ||
          col.type === 'money' ||
          col.type === 'number' ||
          col.type === 'percent'
            ? 'right'
            : 'left',
        vertical: 'middle',
      };
      cell.border = {
        bottom: { style: 'hair', color: { argb: BORDER_COLOR } },
      };
    });
  });

  const lastDataRow = firstDataRow + rows.length - 1;
  if (columns.length > 0 && rows.length > 0) {
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: lastDataRow, column: columns.length },
    };
  }

  // Totals rows using Excel formulas — segregated strictly by currency (never summed across UZS+USD).
  const summableCols = columns
    .map((col, idx) => ({ col, idx }))
    .filter((x) => x.col.summable);
  const currencyColIdx = columns.findIndex((c) => c.key === 'currency');

  if (rows.length > 0 && summableCols.length > 0) {
    let totalRowIdx = lastDataRow + 1;
    const distinctCurrencies =
      currencyColIdx >= 0
        ? Array.from(
            new Set(
              rows
                .map((r) => String(r.cells.currency ?? '').trim())
                .filter(Boolean),
            ),
          ).sort(compareCurrencies)
        : [];

    if (distinctCurrencies.length > 0 && currencyColIdx >= 0) {
      const currLetter = columnLetter(currencyColIdx + 1);
      for (const currency of distinctCurrencies) {
        const tr = ws.getRow(totalRowIdx);
        tr.getCell(1).value =
          locale === 'ru' ? `Итого (${currency})` : `Jami (${currency})`;
        tr.getCell(1).font = { bold: true };
        for (const { col, idx } of summableCols) {
          const cell = tr.getCell(idx + 1);
          const colLetter = columnLetter(idx + 1);
          if (col.type === 'money') {
            cell.value = {
              formula: `SUMIF(${currLetter}${firstDataRow}:${currLetter}${lastDataRow},"${currency}",${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
            };
          } else {
            cell.value = {
              formula: `SUMIF(${currLetter}${firstDataRow}:${currLetter}${lastDataRow},"${currency}",${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
            };
          }
          cell.numFmt = '#,##0.##';
          cell.font = { bold: true };
          cell.alignment = { horizontal: 'right' };
        }
        for (let c = 1; c <= columns.length; c++) {
          tr.getCell(c).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: SUBTOTAL_BG },
          };
          tr.getCell(c).border = {
            top: { style: 'thin', color: { argb: BORDER_COLOR } },
            bottom: { style: 'thin', color: { argb: BORDER_COLOR } },
          };
        }
        totalRowIdx++;
      }
    } else {
      const tr = ws.getRow(totalRowIdx);
      tr.getCell(1).value = locale === 'ru' ? 'Итого' : 'Jami';
      tr.getCell(1).font = { bold: true };
      for (const { idx } of summableCols) {
        const colLetter = columnLetter(idx + 1);
        const cell = tr.getCell(idx + 1);
        cell.value = {
          formula: `SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
        };
        cell.numFmt = '#,##0.##';
        cell.font = { bold: true };
        cell.alignment = { horizontal: 'right' };
      }
      for (let c = 1; c <= columns.length; c++) {
        tr.getCell(c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: SUBTOTAL_BG },
        };
      }
    }
  }

  // Reasonable column widths
  columns.forEach((col, idx) => {
    const headerLen = col.label[locale].length;
    const sampleMax = rows.slice(0, 100).reduce((max, r) => {
      const len = String(r.cells[col.key] ?? '').length;
      return Math.max(max, len);
    }, 0);
    ws.getColumn(idx + 1).width = Math.min(
      44,
      Math.max(12, headerLen + 4, sampleMax + 3),
    );
  });
}

/**
 * Generates an Excel (.xlsx) workbook faithfully mirroring the screen report (TZ §7.2):
 * - First sheet: "Xulosa" / "Итоги" (metadata, plain summary, segregated KPIs)
 * - Next sheets: primary table + any executive sections
 * - Real numbers, Excel SUM/SUMIF formulas, frozen headers, auto-filters
 * - Always light theme regardless of user's UI dark mode
 */
export async function buildReportExcel(report: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const locale = report.meta.locale;
  wb.creator = report.meta.preparedBy || 'Tradeops';
  wb.created = new Date(report.meta.asOf);

  // Sheet 1: Summary ("Xulosa" / "Итоги")
  const summarySheet = wb.addWorksheet(locale === 'ru' ? 'Итоги' : 'Xulosa');
  summarySheet.getColumn(1).width = 28;
  summarySheet.getColumn(2).width = 24;
  summarySheet.getColumn(3).width = 14;
  summarySheet.getColumn(4).width = 20;
  summarySheet.getColumn(5).width = 16;

  summarySheet.getCell(1, 1).value = report.meta.title[locale];
  summarySheet.getCell(1, 1).font = {
    bold: true,
    size: 16,
    color: { argb: HEADER_BG },
  };
  summarySheet.mergeCells(1, 1, 1, 5);

  const metaRows: Array<[string, string]> = [
    [
      locale === 'ru' ? 'Компания' : 'Kompaniya',
      report.meta.companyName[locale],
    ],
    [
      locale === 'ru' ? 'Период' : 'Davr',
      `${formatIsoDateDot(report.meta.periodFrom)} – ${formatIsoDateDot(report.meta.periodTo)}`,
    ],
    [
      locale === 'ru' ? 'Состояние данных' : 'Ma’lumot holati',
      report.meta.asOf,
    ],
    [
      locale === 'ru' ? 'Подготовил' : 'Tayyorladi',
      report.meta.preparedBy || '-',
    ],
  ];

  let rowCursor = 3;
  for (const [label, value] of metaRows) {
    summarySheet.getCell(rowCursor, 1).value = label;
    summarySheet.getCell(rowCursor, 1).font = {
      bold: true,
      color: { argb: META_LABEL_COLOR },
    };
    summarySheet.getCell(rowCursor, 2).value = value;
    summarySheet.mergeCells(rowCursor, 2, rowCursor, 5);
    rowCursor++;
  }

  rowCursor++;
  summarySheet.getCell(rowCursor, 1).value =
    locale === 'ru' ? 'Краткий вывод' : 'Xulosa';
  summarySheet.getCell(rowCursor, 1).font = { bold: true, size: 11 };
  rowCursor++;
  summarySheet.getCell(rowCursor, 1).value = report.summaryText;
  summarySheet.getCell(rowCursor, 1).alignment = {
    wrapText: true,
    vertical: 'top',
  };
  summarySheet.mergeCells(rowCursor, 1, rowCursor, 5);
  summarySheet.getRow(rowCursor).height = 42;
  rowCursor += 2;

  if (report.kpis.length > 0) {
    const hdr = summarySheet.getRow(rowCursor);
    const hdrLabels =
      locale === 'ru'
        ? [
            'Показатель',
            'Текущий период',
            'Валюта',
            'Прошлый период',
            'Изменение %',
          ]
        : [
            'Ko‘rsatkich',
            'Joriy davr',
            'Valyuta',
            'Oldingi davr',
            'O‘zgarish %',
          ];
    hdrLabels.forEach((lbl, idx) => {
      const c = hdr.getCell(idx + 1);
      c.value = lbl;
      c.font = { bold: true, color: { argb: HEADER_FG } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: HEADER_BG },
      };
      c.alignment = { horizontal: idx === 1 || idx >= 3 ? 'right' : 'left' };
    });
    rowCursor++;

    for (const kpi of report.kpis) {
      const vals = [...kpi.values].sort((a, b) =>
        compareCurrencies(a.currency ?? '', b.currency ?? ''),
      );
      for (const v of vals) {
        const r = summarySheet.getRow(rowCursor);
        r.getCell(1).value = kpi.label[locale];
        r.getCell(2).value = v.value;
        r.getCell(2).numFmt = '#,##0.##';
        r.getCell(2).alignment = { horizontal: 'right' };
        r.getCell(3).value = v.currency ?? kpi.unit ?? '';
        if (v.previousValue !== null && v.previousValue !== undefined) {
          r.getCell(4).value = v.previousValue;
          r.getCell(4).numFmt = '#,##0.##';
          r.getCell(4).alignment = { horizontal: 'right' };
        }
        if (v.changePercent !== null && v.changePercent !== undefined) {
          r.getCell(5).value = v.changePercent;
          r.getCell(5).numFmt = '0.0"%"';
          r.getCell(5).alignment = { horizontal: 'right' };
        }
        rowCursor++;
      }
    }
  }

  // Detail sheet(s)
  if (report.rows.length > 0 || !report.sections?.length) {
    writeTableSheet(
      wb,
      locale === 'ru' ? 'Данные' : 'Tafsilot',
      report.meta.title[locale],
      locale,
      report.columns,
      report.rows,
    );
  }

  if (report.sections?.length) {
    for (const section of report.sections) {
      writeTableSheet(
        wb,
        section.title[locale],
        section.title[locale],
        locale,
        section.columns,
        section.rows,
      );
    }
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
