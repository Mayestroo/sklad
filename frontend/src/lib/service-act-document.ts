/**
 * The printed service act ("Bajarilgan ishlar dalolatnomasi" / "Акт выполненных
 * работ"): one model built from the act, three outputs — the on-screen preview
 * and the print/PDF page (the same HTML) and a real .xlsx file.
 */
import { formatPrintNumber, safeFileName } from './accounting-export.ts';
import { unitLabel } from './units.ts';

export interface ServiceActDocInput {
  actNumber: string;
  type: 'PROVIDED' | 'RECEIVED';
  actDate: string;
  currency: string;
  externalNumber?: string | null;
  externalDate?: string | null;
  notes?: string | null;
  subtotal?: number | string;
  vatAmount?: number | string;
  totalAmount: number | string;
  counterparty?: { name: string; inn?: string | null; phone?: string | null } | null;
  items?: Array<{
    serviceName: string;
    description?: string | null;
    unit: string;
    quantity: number | string;
    unitPrice: number | string;
    vatRate: number | string;
    vatAmount?: number | string;
    lineTotal: number | string;
  }>;
}

export interface ServiceActParty {
  role: string;
  name: string;
  details: string[];
}

export interface ServiceActDocLine {
  no: number;
  name: string;
  description?: string;
  unit: string;
  quantity: number;
  price: number;
  /** Line amount without VAT. */
  amount: number;
  vatRate: number;
  vat: number;
  total: number;
}

export interface ServiceActDoc {
  lang: 'uz' | 'ru';
  title: string;
  numberLine: string;
  intro: string;
  basis?: string;
  executor: ServiceActParty;
  customer: ServiceActParty;
  currency: string;
  columns: { no: string; name: string; unit: string; quantity: string; price: string; amount: string; vatRate: string; vat: string; total: string };
  lines: ServiceActDocLine[];
  totals: { label: string; value: number; grand?: boolean }[];
  notes?: string;
  statement: string;
  signature: { executor: string; customer: string; sign: string; stamp: string };
  fileName: string;
}

/** Units the service-act form offers that the product units do not cover. */
const SERVICE_UNITS: Record<string, { uz: string; ru: string }> = {
  hour: { uz: 'soat', ru: 'час' },
  km: { uz: 'km', ru: 'км' },
  trip: { uz: 'reys', ru: 'рейс' },
  month: { uz: 'oy', ru: 'мес.' },
  sq_m: { uz: 'm²', ru: 'м²' },
  service: { uz: 'xizmat', ru: 'услуга' },
};

export function serviceUnitLabel(unit: string, locale: string): string {
  const own = SERVICE_UNITS[unit];
  if (own) return locale === 'ru' ? own.ru : own.uz;
  return unitLabel(unit, locale === 'ru' ? 'ru' : 'uz');
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** "2026-12-02…" → "02.12.2026" (the act's own calendar date, no time-zone shift). */
export function dmy(value: string | null | undefined): string {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

/** Quantity as printed: up to 3 decimals, grouped with a no-break space, comma decimal ("1 250,5"). */
export function formatPrintQuantity(value: number): string {
  if (!Number.isFinite(value)) return '';
  const [int, frac] = (Math.round(value * 1000) / 1000).toString().split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return frac ? `${grouped},${frac}` : grouped;
}

export function buildServiceActDoc(act: ServiceActDocInput, companyName: string, locale: string): ServiceActDoc {
  const ru = locale === 'ru';
  const t = (uz: string, r: string) => (ru ? r : uz);
  const counterparty = act.counterparty;
  const cpDetails = [
    counterparty?.inn ? `${t('STIR', 'ИНН')}: ${counterparty.inn}` : '',
    counterparty?.phone ? `${t('Tel', 'Тел')}: ${counterparty.phone}` : '',
  ].filter(Boolean);
  const company: Omit<ServiceActParty, 'role'> = { name: companyName, details: [] };
  const other: Omit<ServiceActParty, 'role'> = { name: counterparty?.name || '—', details: cpDetails };
  const isProvided = act.type === 'PROVIDED';
  const executor = { role: t('Ijrochi', 'Исполнитель'), ...(isProvided ? company : other) };
  const customer = { role: t('Buyurtmachi', 'Заказчик'), ...(isProvided ? other : company) };

  const lines: ServiceActDocLine[] = (act.items ?? []).map((item, i) => {
    const quantity = num(item.quantity);
    const price = num(item.unitPrice);
    const total = num(item.lineTotal);
    const vat = item.vatAmount != null ? num(item.vatAmount) : 0;
    return {
      no: i + 1,
      name: item.serviceName,
      description: item.description || undefined,
      unit: serviceUnitLabel(item.unit, locale),
      quantity,
      price,
      amount: total - vat,
      vatRate: num(item.vatRate),
      vat,
      total,
    };
  });

  const subtotal = act.subtotal != null ? num(act.subtotal) : lines.reduce((s, l) => s + l.amount, 0);
  const vatTotal = act.vatAmount != null ? num(act.vatAmount) : lines.reduce((s, l) => s + l.vat, 0);
  const date = dmy(act.actDate);

  return {
    lang: ru ? 'ru' : 'uz',
    title: t('Bajarilgan ishlar (ko‘rsatilgan xizmatlar) dalolatnomasi', 'Акт выполненных работ (оказанных услуг)'),
    numberLine: t(`№ ${act.actNumber}, ${date}`, `№ ${act.actNumber} от ${date}`),
    intro: t(
      `Biz, quyida imzo chekuvchilar, Ijrochi — ${executor.name} va Buyurtmachi — ${customer.name}, ushbu dalolatnomani Ijrochi quyidagi ishlarni (xizmatlarni) bajarganligi haqida tuzdik:`,
      `Мы, нижеподписавшиеся, Исполнитель — ${executor.name} и Заказчик — ${customer.name}, составили настоящий акт о том, что Исполнитель выполнил следующие работы (оказал услуги):`,
    ),
    basis: act.externalNumber
      ? t(
          `Asos: ${act.externalNumber}${act.externalDate ? `, ${dmy(act.externalDate)}` : ''}`,
          `Основание: ${act.externalNumber}${act.externalDate ? ` от ${dmy(act.externalDate)}` : ''}`,
        )
      : undefined,
    executor,
    customer,
    currency: act.currency,
    columns: {
      no: '№',
      name: t('Ish / xizmat nomi', 'Наименование работ / услуг'),
      unit: t('Birlik', 'Ед. изм.'),
      quantity: t('Miqdori', 'Кол-во'),
      price: t('Narxi', 'Цена'),
      amount: t('Summa (QQSsiz)', 'Сумма без НДС'),
      vatRate: t('QQS %', 'НДС %'),
      vat: t('QQS summasi', 'Сумма НДС'),
      total: t('Jami (QQS bilan)', 'Всего с НДС'),
    },
    lines,
    totals: [
      { label: t('QQSsiz jami', 'Итого без НДС'), value: subtotal },
      { label: t('QQS', 'НДС'), value: vatTotal },
      { label: t('Jami to‘lanishi kerak', 'Всего к оплате'), value: num(act.totalAmount), grand: true },
    ],
    notes: act.notes || undefined,
    statement: t(
      'Yuqorida ko‘rsatilgan ishlar (xizmatlar) to‘liq va o‘z vaqtida bajarildi. Buyurtmachining hajm, sifat va muddatlar bo‘yicha e’tirozlari yo‘q.',
      'Вышеперечисленные работы (услуги) выполнены полностью и в срок. Заказчик претензий по объёму, качеству и срокам не имеет.',
    ),
    signature: {
      executor: t('Ijrochi', 'Исполнитель'),
      customer: t('Buyurtmachi', 'Заказчик'),
      sign: t('imzo', 'подпись'),
      stamp: t('M.O‘.', 'М.П.'),
    },
    fileName: safeFileName(`${t('Dalolatnoma', 'Акт')} ${act.actNumber} ${date}`),
  };
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const money = (v: number) => (v === 0 ? '0,00' : formatPrintNumber(v));

/** A complete A4 page: the on-screen preview and what goes to the printer (or "Save as PDF"). */
export function buildServiceActHtml(doc: ServiceActDoc): string {
  const c = doc.columns;
  const party = (p: ServiceActParty) => `
    <div class="party">
      <div class="role">${esc(p.role)}</div>
      <div class="name">${esc(p.name)}</div>
      ${p.details.map((d) => `<div class="detail">${esc(d)}</div>`).join('')}
    </div>`;
  const rows = doc.lines
    .map(
      (l) => `<tr>
        <td class="c">${l.no}</td>
        <td>${esc(l.name)}${l.description ? `<div class="desc">${esc(l.description)}</div>` : ''}</td>
        <td class="c">${esc(l.unit)}</td>
        <td class="num">${formatPrintQuantity(l.quantity)}</td>
        <td class="num">${money(l.price)}</td>
        <td class="num">${money(l.amount)}</td>
        <td class="c">${l.vatRate ? `${formatPrintQuantity(l.vatRate)}%` : '—'}</td>
        <td class="num">${l.vat ? money(l.vat) : '—'}</td>
        <td class="num strong">${money(l.total)}</td>
      </tr>`,
    )
    .join('');
  const totals = doc.totals
    .map((tl) => `<tr class="${tl.grand ? 'grand' : 'sub'}"><td colspan="8" class="right">${esc(tl.label)}, ${esc(doc.currency)}</td><td class="num">${money(tl.value)}</td></tr>`)
    .join('');
  const sign = (role: string, name: string) => `
    <div class="sign">
      <div class="role">${esc(role)}</div>
      <div class="name">${esc(name)}</div>
      <div class="line"></div>
      <div class="hint"><span>${esc(doc.signature.sign)}</span><span>${esc(doc.signature.stamp)}</span></div>
    </div>`;
  return `<!doctype html>
<html lang="${doc.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.fileName)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  html { background: #fff; }
  body { margin: 0; padding: 10mm 12mm; font-family: Arial, "Helvetica Neue", sans-serif; font-size: 10pt; line-height: 1.4; color: #000; background: #fff; }
  @media print { body { padding: 0; } }
  h1 { font-size: 13pt; text-align: center; text-transform: uppercase; margin: 0 0 1mm; letter-spacing: .02em; }
  .number { text-align: center; margin: 0 0 6mm; font-size: 10.5pt; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-bottom: 5mm; }
  .party { border: 0.5pt solid #999; border-radius: 1.5mm; padding: 3mm 4mm; }
  .party .role { font-size: 8.5pt; text-transform: uppercase; color: #555; letter-spacing: .04em; }
  .party .name { font-weight: bold; font-size: 11pt; margin: .5mm 0 1mm; }
  .party .detail { font-size: 9pt; color: #333; }
  .intro, .basis, .notes, .statement { margin: 0 0 3mm; }
  .basis, .notes { font-size: 9.5pt; color: #333; }
  table { width: 100%; border-collapse: collapse; margin: 2mm 0 5mm; }
  thead { display: table-header-group; }
  th, td { border: 0.5pt solid #888; padding: 1.5mm 1.8mm; vertical-align: top; }
  th { background: #eee; font-size: 8.5pt; font-weight: bold; text-align: center; }
  td { font-size: 9.5pt; }
  .c { text-align: center; }
  .right { text-align: right; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .strong { font-weight: bold; }
  .desc { font-size: 8.5pt; color: #555; margin-top: .5mm; }
  tr { page-break-inside: avoid; }
  tr.sub td { font-weight: bold; background: #fafafa; }
  tr.grand td { font-weight: bold; font-size: 10.5pt; background: #eee; border-top: 1.2pt solid #000; }
  .currency { font-size: 9pt; color: #333; text-align: right; margin: 0; }
  .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 14mm; margin-top: 10mm; page-break-inside: avoid; }
  .sign .role { font-weight: bold; text-transform: uppercase; font-size: 9pt; }
  .sign .name { font-size: 9.5pt; margin-top: .5mm; }
  .sign .line { border-bottom: 0.8pt solid #000; height: 12mm; }
  .sign .hint { display: flex; justify-content: space-between; font-size: 8pt; color: #555; margin-top: 1mm; }
</style>
</head>
<body>
<h1>${esc(doc.title)}</h1>
<p class="number">${esc(doc.numberLine)}</p>
<div class="parties">${party(doc.executor)}${party(doc.customer)}</div>
<p class="intro">${esc(doc.intro)}</p>
${doc.basis ? `<p class="basis">${esc(doc.basis)}</p>` : ''}
<p class="currency">${esc(doc.lang === 'ru' ? 'Валюта' : 'Valyuta')}: ${esc(doc.currency)}</p>
<table>
<thead><tr>
  <th style="width:6%">${esc(c.no)}</th><th>${esc(c.name)}</th><th style="width:8%">${esc(c.unit)}</th>
  <th style="width:8%">${esc(c.quantity)}</th><th style="width:11%">${esc(c.price)}</th><th style="width:12%">${esc(c.amount)}</th>
  <th style="width:7%">${esc(c.vatRate)}</th><th style="width:10%">${esc(c.vat)}</th><th style="width:13%">${esc(c.total)}</th>
</tr></thead>
<tbody>${rows}</tbody>
<tfoot>${totals}</tfoot>
</table>
${doc.notes ? `<p class="notes">${esc(doc.notes)}</p>` : ''}
<p class="statement">${esc(doc.statement)}</p>
<div class="signs">${sign(doc.signature.executor, doc.executor.name)}${sign(doc.signature.customer, doc.customer.name)}</div>
</body>
</html>`;
}

/** The act as an .xlsx workbook (exceljs is loaded only when asked for). */
export async function buildServiceActXlsx(doc: ServiceActDoc): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet(doc.lang === 'ru' ? 'Акт' : 'Dalolatnoma', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
  });
  const N = 9;
  const thin = { style: 'thin' as const, color: { argb: 'FF909090' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const moneyFmt = '#,##0.00';
  const qtyFmt = '#,##0.###';
  const widths = [5, 40, 9, 10, 15, 16, 8, 14, 17];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const merged = (text: string, opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; wrap?: boolean; height?: number; italic?: boolean; color?: string } = {}) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, N);
    const cell = row.getCell(1);
    cell.font = { bold: opts.bold, size: opts.size ?? 10, italic: opts.italic, color: opts.color ? { argb: opts.color } : undefined };
    cell.alignment = { horizontal: opts.align ?? 'left', vertical: 'top', wrapText: opts.wrap ?? false };
    if (opts.height) row.height = opts.height;
    return row;
  };

  merged(doc.title.toUpperCase(), { bold: true, size: 13, align: 'center' });
  merged(doc.numberLine, { align: 'center' });
  ws.addRow([]);

  // Parties side by side: executor in A–D, customer in E–I.
  const partyRows = Math.max(doc.executor.details.length, doc.customer.details.length) + 2;
  for (let i = 0; i < partyRows; i++) {
    const pick = (p: ServiceActParty) => (i === 0 ? p.role.toUpperCase() : i === 1 ? p.name : p.details[i - 2] ?? '');
    const row = ws.addRow([pick(doc.executor), '', '', '', pick(doc.customer)]);
    ws.mergeCells(row.number, 1, row.number, 4);
    ws.mergeCells(row.number, 5, row.number, N);
    for (const col of [1, 5]) {
      const cell = row.getCell(col);
      cell.font = i === 0 ? { size: 8, color: { argb: 'FF555555' } } : i === 1 ? { bold: true, size: 11 } : { size: 9 };
    }
  }
  ws.addRow([]);
  merged(doc.intro, { wrap: true, height: 30 });
  if (doc.basis) merged(doc.basis, { color: 'FF333333' });
  merged(`${doc.lang === 'ru' ? 'Валюта' : 'Valyuta'}: ${doc.currency}`, { align: 'right', size: 9 });

  const c = doc.columns;
  const header = ws.addRow([c.no, c.name, c.unit, c.quantity, c.price, c.amount, c.vatRate, c.vat, c.total]);
  header.height = 30;
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 9 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    cell.border = border;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  for (const l of doc.lines) {
    const row = ws.addRow([l.no, l.description ? `${l.name}\n${l.description}` : l.name, l.unit, l.quantity, l.price, l.amount, l.vatRate / 100, l.vat, l.total]);
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = border;
      cell.alignment = { vertical: 'top', wrapText: col === 2, horizontal: col === 1 || col === 3 || col === 7 ? 'center' : col === 2 ? 'left' : 'right' };
    });
    row.getCell(4).numFmt = qtyFmt;
    for (const col of [5, 6, 8, 9]) row.getCell(col).numFmt = moneyFmt;
    row.getCell(7).numFmt = '0%';
    row.getCell(9).font = { bold: true };
  }

  for (const tl of doc.totals) {
    const row = ws.addRow([`${tl.label}, ${doc.currency}`, '', '', '', '', '', '', '', tl.value]);
    ws.mergeCells(row.number, 1, row.number, N - 1);
    const label = row.getCell(1);
    const value = row.getCell(N);
    label.alignment = { horizontal: 'right' };
    label.font = { bold: true, size: tl.grand ? 11 : 10 };
    value.numFmt = moneyFmt;
    value.font = { bold: true, size: tl.grand ? 11 : 10 };
    for (const cell of [label, value]) {
      cell.border = tl.grand ? { ...border, top: { style: 'medium', color: { argb: 'FF000000' } } } : border;
      if (tl.grand) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    }
  }

  ws.addRow([]);
  if (doc.notes) merged(doc.notes, { wrap: true, color: 'FF333333' });
  merged(doc.statement, { wrap: true, height: 30 });
  ws.addRow([]);
  ws.addRow([]);

  const signRow = (a: string, b: string, font: Partial<{ bold: boolean; size: number; color: { argb: string } }>) => {
    const row = ws.addRow([a, '', '', '', '', b]);
    ws.mergeCells(row.number, 1, row.number, 4);
    ws.mergeCells(row.number, 6, row.number, N);
    row.getCell(1).font = font;
    row.getCell(6).font = font;
    return row;
  };
  signRow(doc.signature.executor.toUpperCase(), doc.signature.customer.toUpperCase(), { bold: true, size: 9 });
  signRow(doc.executor.name, doc.customer.name, { size: 9.5 });
  const lineRow = signRow('', '', {});
  lineRow.height = 28;
  for (const col of [1, 6]) lineRow.getCell(col).border = { bottom: { style: 'thin', color: { argb: 'FF000000' } } };
  signRow(`${doc.signature.sign} / ${doc.signature.stamp}`, `${doc.signature.sign} / ${doc.signature.stamp}`, { size: 8, color: { argb: 'FF555555' } });

  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
