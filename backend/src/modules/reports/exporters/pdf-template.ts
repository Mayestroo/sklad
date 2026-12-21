import type {
  ReportColumnDef,
  ReportResult,
  ReportRow,
} from '../../../../../shared/types/reports';
import { compareCurrencies } from '../../../common/finance/currency-aggregates';
import { formatIsoDateDot } from '../reports-summary';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumberSpace(value: number, maxDecimals = 2): string {
  const fixed =
    Math.abs(value % 1) < 1e-6
      ? String(Math.round(value))
      : value.toFixed(maxDecimals).replace(/\.?0+$/, '');
  const [intPart, decPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return decPart ? `${grouped}.${decPart}` : grouped;
}

function formatCellHtml(col: ReportColumnDef, row: ReportRow): string {
  const raw = row.cells[col.key];
  if (raw === null || raw === undefined || raw === '') return '—';
  if (col.type === 'date' && typeof raw === 'string') {
    return escapeHtml(formatIsoDateDot(raw));
  }
  if (col.type === 'percent' && typeof raw === 'number') {
    const sign = raw > 0 ? '+' : '';
    return `${sign}${raw.toFixed(1)}%`;
  }
  if (col.type === 'money' && typeof raw === 'number') {
    const currency =
      col.fixedCurrency ||
      (col.currencyKey ? String(row.cells[col.currencyKey] ?? '') : '');
    const num = formatNumberSpace(raw, 2);
    return escapeHtml(currency ? `${num} ${currency}` : num);
  }
  if (col.type === 'number' && typeof raw === 'number') {
    return escapeHtml(formatNumberSpace(raw, 3));
  }
  return escapeHtml(String(raw));
}

function formatAsOfTashkent(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const shifted = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(shifted.getUTCDate())}.${pad(shifted.getUTCMonth() + 1)}.${shifted.getUTCFullYear()}, ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

function renderTableHtml(
  columns: ReportColumnDef[],
  rows: ReportRow[],
  locale: 'uz' | 'ru',
  totalsByCurrency?: Record<string, Record<string, number>>,
): string {
  if (rows.length === 0) {
    const msg =
      locale === 'ru'
        ? 'За выбранный период данных нет.'
        : 'Bu davrda ma’lumot yo‘q.';
    return `<div class="empty">${escapeHtml(msg)}</div>`;
  }

  const head = columns
    .map(
      (col) =>
        `<th class="${col.align === 'right' ? 'num' : ''}">${escapeHtml(col.label[locale])}</th>`,
    )
    .join('');

  const body = rows
    .map(
      (row) =>
        `<tr>${columns
          .map(
            (col) =>
              `<td class="${col.align === 'right' ? 'num' : ''}">${formatCellHtml(col, row)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');

  let foot = '';
  const currencies = totalsByCurrency
    ? Object.keys(totalsByCurrency).sort(compareCurrencies)
    : [];
  if (currencies.length > 0 && totalsByCurrency) {
    const totalLabel = locale === 'ru' ? 'Итого' : 'Jami';
    foot = `<tfoot>${currencies
      .map(
        (curr) =>
          `<tr>${columns
            .map((col, idx) => {
              if (idx === 0)
                return `<td>${totalLabel} (${escapeHtml(curr)})</td>`;
              const val = totalsByCurrency[curr]?.[col.key];
              if (col.summable && col.type === 'money' && val !== undefined) {
                return `<td class="num">${escapeHtml(`${formatNumberSpace(val, 2)} ${curr}`)}</td>`;
              }
              return '<td></td>';
            })
            .join('')}</tr>`,
      )
      .join('')}</tfoot>`;
  }

  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>`;
}

/**
 * Generates a standalone, print-safe A4 HTML document (always light theme,
 * Tradeops blue/white, repeating table headers across pages, TZ §6 & §7.1).
 * Shared by in-app preview, Playwright PDF rendering, and direct print.
 */
export function buildReportPdfHtml(
  report: ReportResult,
  options?: { preparerNote?: string | null },
): string {
  const locale = report.meta.locale;
  const title = escapeHtml(report.meta.title[locale]);
  const company = escapeHtml(report.meta.companyName[locale]);
  const period = `${formatIsoDateDot(report.meta.periodFrom)} – ${formatIsoDateDot(report.meta.periodTo)}`;
  const asOf = formatAsOfTashkent(report.meta.asOf);
  const preparedLabel = locale === 'ru' ? 'Подготовил' : 'Tayyorladi';
  const approvedLabel = locale === 'ru' ? 'Утвердил' : 'Tasdiqladi';
  const summaryLabel = locale === 'ru' ? 'Краткий вывод' : 'Oddiy xulosa';
  const attentionLabel =
    locale === 'ru' ? 'Требует внимания' : 'E’tibor talab qiladigan narsalar';
  const asOfLabel =
    locale === 'ru' ? `Данные на: ${asOf}` : `Ma’lumot: ${asOf} holatiga`;
  const noteLabel =
    locale === 'ru' ? 'Комментарий подготовившего' : 'Tayyorlovchi izohi';
  const poweredBy =
    locale === 'ru' ? 'Подготовлено в Tradeops' : 'Tradeops orqali tayyorlandi';
  const watermarkText = locale === 'ru' ? 'КОНФИДЕНЦИАЛЬНО' : 'MAXFIY';

  const kpiCardsHtml = report.kpis.length
    ? `<div class="kpis">${report.kpis
        .map(
          (kpi) => `<div class="kpi">
            <div class="kpi-label">${escapeHtml(kpi.label[locale])}</div>
            ${kpi.values
              .map((v) => {
                const formatted = v.currency
                  ? `${formatNumberSpace(v.value, 2)} ${v.currency}`
                  : formatNumberSpace(v.value, 2);
                const delta =
                  v.changePercent !== null && v.changePercent !== undefined
                    ? `<div class="kpi-delta ${v.changePercent > 0 ? 'pos' : v.changePercent < 0 ? 'neg' : ''}">${v.changePercent > 0 ? '↑ +' : v.changePercent < 0 ? '↓ ' : ''}${v.changePercent.toFixed(1)}%</div>`
                    : '';
                return `<div class="kpi-val ${v.value < 0 ? 'neg' : ''}">${escapeHtml(formatted)}</div>${delta}`;
              })
              .join('')}
          </div>`,
        )
        .join('')}</div>`
    : '';

  const attentionHtml = report.attentionItems?.length
    ? `<div class="attention">
        <div class="attention-title">${escapeHtml(attentionLabel)}</div>
        <ul>${report.attentionItems
          .map(
            (item) =>
              `<li><span>${escapeHtml(item.title[locale])}</span><strong>${escapeHtml(item.detail[locale])}</strong></li>`,
          )
          .join('')}</ul>
      </div>`
    : '';

  const chartsHtml = report.charts?.length
    ? report.charts
        .map((chart) => {
          const pts = chart.points.slice(-14);
          const allVals = pts.flatMap((p) => Object.values(p.values));
          const maxVal = Math.max(1, ...allVals);
          const bars = pts
            .map((pt) => {
              const total = Object.values(pt.values).reduce((s, v) => s + v, 0);
              const pct = Math.max(4, Math.round((total / maxVal) * 100));
              return `<div class="bar-col"><div class="bar" style="height:${pct}%"></div><div class="bar-lbl">${escapeHtml(pt.label.slice(5))}</div></div>`;
            })
            .join('');
          return `<div class="chart-box"><div class="chart-title">${escapeHtml(chart.title[locale])}</div><div class="bars">${bars}</div></div>`;
        })
        .join('')
    : '';

  const noteText = options?.preparerNote?.trim();
  const noteHtml = noteText
    ? `<div class="note"><strong>${escapeHtml(noteLabel)}:</strong> ${escapeHtml(noteText)}</div>`
    : '';

  const sectionsHtml = report.sections?.length
    ? report.sections
        .map(
          (sec) => `<section class="page-break">
            <h2>${escapeHtml(sec.title[locale])}</h2>
            ${renderTableHtml(sec.columns, sec.rows.slice(0, 200), locale)}
          </section>`,
        )
        .join('')
    : '';

  const signatureHtml = report.meta.requiresSignature
    ? `<div class="signatures">
        <div class="sig">
          <div>${escapeHtml(preparedLabel)}:</div>
          <div class="sig-line"></div>
          <div>${escapeHtml(report.meta.preparedBy || '________________')}</div>
        </div>
        <div class="sig">
          <div>${escapeHtml(approvedLabel)}:</div>
          <div class="sig-line"></div>
          <div>________________</div>
        </div>
      </div>`
    : '';

  const watermarkHtml = report.meta.confidentialWatermark
    ? `<div class="watermark">${escapeHtml(watermarkText)}</div>`
    : '';

  const footerHtml = report.meta.showPoweredByFooter
    ? `<div class="doc-footer">${escapeHtml(poweredBy)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    @page { size: A4; margin: 14mm 12mm 16mm 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Inter", "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 10px;
      line-height: 1.45;
    }
    .watermark {
      position: fixed;
      top: 42%;
      left: 12%;
      transform: rotate(-32deg);
      font-size: 62px;
      font-weight: 700;
      letter-spacing: 8px;
      color: rgba(185, 28, 28, 0.08);
      pointer-events: none;
      z-index: 0;
    }
    .wrap { position: relative; z-index: 1; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #1d4ed8;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .brand { font-size: 11px; font-weight: 600; color: #1d4ed8; text-transform: uppercase; letter-spacing: 0.4px; }
    h1 { margin: 2px 0; font-size: 19px; color: #0f172a; }
    h2 { margin: 0 0 8px; font-size: 13px; color: #1d4ed8; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .meta-right { text-align: right; font-size: 9px; color: #475569; }
    .summary {
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 12px;
    }
    .summary-title { font-weight: 700; color: #1d4ed8; margin-bottom: 4px; font-size: 10px; }
    .summary p { margin: 0; font-size: 10.5px; }
    .note { margin-top: 6px; font-size: 9.5px; color: #334155; font-style: italic; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 12px;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .kpi-label { font-size: 8.5px; color: #475569; font-weight: 600; margin-bottom: 4px; }
    .kpi-val { font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .kpi-val.neg, .kpi-delta.neg { color: #b91c1c; }
    .kpi-delta { font-size: 8.5px; margin-top: 1px; color: #475569; }
    .kpi-delta.pos { color: #15803d; }
    .attention {
      border: 1px solid #fde68a;
      background: #fffbeb;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 12px;
      break-inside: avoid;
    }
    .attention-title { font-weight: 700; color: #92400e; margin-bottom: 4px; }
    .attention ul { margin: 0; padding: 0; list-style: none; }
    .attention li { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; border-bottom: 1px dotted #fde68a; }
    .attention li:last-child { border-bottom: none; }
    .chart-box { border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; margin-bottom: 12px; break-inside: avoid; }
    .chart-title { font-weight: 600; font-size: 9.5px; margin-bottom: 6px; color: #334155; }
    .bars { display: flex; align-items: flex-end; gap: 6px; height: 70px; padding-top: 4px; }
    .bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end; }
    .bar { width: 100%; max-width: 24px; background: #1d4ed8; border-radius: 2px 2px 0 0; }
    .bar-lbl { font-size: 7px; color: #64748b; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 9px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th {
      background: #1d4ed8;
      color: #ffffff;
      text-align: left;
      padding: 5px 6px;
      font-weight: 600;
      border: 1px solid #1d4ed8;
    }
    td {
      padding: 4px 6px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tfoot td {
      background: #eff6ff;
      font-weight: 700;
      border-top: 1px solid #93c5fd;
      border-bottom: 1px solid #93c5fd;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .empty { padding: 14px; text-align: center; color: #64748b; border: 1px dashed #cbd5e1; border-radius: 6px; }
    .page-break { page-break-before: always; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      break-inside: avoid;
    }
    .sig-line { height: 28px; border-bottom: 1px solid #0f172a; margin-bottom: 4px; }
    .doc-footer {
      margin-top: 18px;
      text-align: center;
      font-size: 8px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  ${watermarkHtml}
  <div class="wrap">
    <div class="header">
      <div>
        <div class="brand">${company}</div>
        <h1>${title}</h1>
        <div>${escapeHtml(period)}</div>
      </div>
      <div class="meta-right">
        <div>${escapeHtml(asOfLabel)}</div>
        ${report.meta.preparedBy ? `<div>${escapeHtml(preparedLabel)}: <strong>${escapeHtml(report.meta.preparedBy)}</strong></div>` : ''}
      </div>
    </div>
    <div class="summary">
      <div class="summary-title">${escapeHtml(summaryLabel)}</div>
      <p>${escapeHtml(report.summaryText)}</p>
      ${noteHtml}
    </div>
    ${kpiCardsHtml}
    ${attentionHtml}
    ${chartsHtml}
    ${renderTableHtml(report.columns, report.rows, locale, report.totalsByCurrency)}
    ${sectionsHtml}
    ${signatureHtml}
    ${footerHtml}
  </div>
</body>
</html>`;
}
