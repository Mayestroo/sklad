import type { ReportResult } from '../../../../../shared/types/reports';
import { formatIsoDateDot } from '../reports-summary';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Neutralize spreadsheet formula injection in CSV imports.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Generates a UTF-8 BOM CSV containing strictly tabular data without formulas (TZ §7.3).
 */
export function buildReportCsv(report: ReportResult): Buffer {
  const locale = report.meta.locale;
  const headerLine = report.columns
    .map((col) => escapeCsvCell(col.label[locale]))
    .join(',');

  const dataLines = report.rows.map((row) =>
    report.columns
      .map((col) => {
        const raw = row.cells[col.key];
        if (col.type === 'date' && typeof raw === 'string') {
          return escapeCsvCell(formatIsoDateDot(raw));
        }
        return escapeCsvCell(raw);
      })
      .join(','),
  );

  // Prefix UTF-8 BOM so Excel renders Cyrillic and Uzbek characters cleanly.
  const csv = '\uFEFF' + [headerLine, ...dataLines].join('\r\n') + '\r\n';
  return Buffer.from(csv, 'utf8');
}
