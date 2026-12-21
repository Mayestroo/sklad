import ExcelJS from 'exceljs';
import type { ReportResult } from '../../../../shared/types/reports';
import { buildReportCsv } from './exporters/csv-exporter';
import {
  buildReportExcel,
  buildReportFileName,
} from './exporters/excel-exporter';
import {
  buildExecutiveSummary,
  buildSingleLineSummary,
  computeChangePercent,
  formatPlainAmount,
} from './reports-summary';

function makeSampleSalesReport(
  overrides?: Partial<ReportResult>,
): ReportResult {
  return {
    meta: {
      code: 'sales-journal',
      department: 'sales',
      title: { uz: 'Sotuv jurnali', ru: 'Журнал продаж' },
      question: { uz: 'Qaysi sotuvlar bo‘ldi?', ru: 'Какие продажи были?' },
      companyName: { uz: 'Orient Trading', ru: 'Orient Trading' },
      periodFrom: '2026-11-01',
      periodTo: '2026-11-30',
      previousPeriodFrom: null,
      previousPeriodTo: null,
      currencyMode: 'ALL_SEPARATED',
      locale: 'uz',
      asOf: '2026-12-19T10:43:00.000Z',
      timezone: 'Asia/Tashkent',
      preparedBy: 'Ali Valiyev',
      isConfidential: false,
      requiresSignature: false,
      showPoweredByFooter: true,
      confidentialWatermark: false,
    },
    summaryText: 'Jami yozuvlar: 2 ta.',
    kpis: [
      {
        key: 'sales',
        label: { uz: 'Sotuv', ru: 'Продажи' },
        values: [
          {
            currency: 'UZS',
            value: 120_000_000,
            previousValue: 100_000_000,
            changePercent: 20,
          },
          {
            currency: 'USD',
            value: 4_500,
            previousValue: 5_000,
            changePercent: -10,
          },
        ],
      },
    ],
    columns: [
      { key: 'date', label: { uz: 'Sana', ru: 'Дата' }, type: 'date' },
      { key: 'docNumber', label: { uz: 'Raqam', ru: 'Номер' }, type: 'text' },
      { key: 'currency', label: { uz: 'Valyuta', ru: 'Валюта' }, type: 'text' },
      {
        key: 'totalAmount',
        label: { uz: 'Summa', ru: 'Сумма' },
        type: 'money',
        currencyKey: 'currency',
        summable: true,
        align: 'right',
      },
    ],
    rows: [
      {
        id: '1',
        cells: {
          date: '2026-11-10',
          docNumber: 'INV-001',
          currency: 'UZS',
          totalAmount: 120_000_000,
        },
      },
      {
        id: '2',
        cells: {
          date: '2026-11-15',
          docNumber: 'INV-002',
          currency: 'USD',
          totalAmount: 4_500,
        },
      },
    ],
    totalsByCurrency: {
      UZS: { totalAmount: 120_000_000 },
      USD: { totalAmount: 4_500 },
    },
    numericTotals: {},
    rowCount: 2,
    isEmpty: false,
    payloadHash: 'hash-1',
    ...overrides,
  };
}

describe('reports-summary', () => {
  it('formats amounts in plain readable UZ and RU forms', () => {
    expect(formatPlainAmount(120_000_000, 'UZS', 'uz')).toBe('120 mln UZS');
    expect(formatPlainAmount(4_500, 'USD', 'uz')).toBe('4 500 USD');
    expect(formatPlainAmount(18_500_000, 'UZS', 'ru')).toBe('18,5 млн UZS');
  });

  it('builds executive summary with segregated currencies and omits delta when prior is missing', () => {
    const withDelta = buildExecutiveSummary({
      locale: 'uz',
      periodLabel: '01.11.2026 – 30.11.2026',
      kpis: [
        {
          key: 'sales',
          label: { uz: 'Sotuv', ru: 'Продажи' },
          values: [
            {
              currency: 'UZS',
              value: 120_000_000,
              previousValue: 100_000_000,
              changePercent: computeChangePercent(120_000_000, 100_000_000),
            },
            {
              currency: 'USD',
              value: 4_500,
              previousValue: 5_000,
              changePercent: computeChangePercent(4_500, 5_000),
            },
          ],
        },
        {
          key: 'cash',
          label: { uz: 'Pul', ru: 'Деньги' },
          values: [
            { currency: 'UZS', value: 40_000_000 },
            { currency: 'USD', value: 20_633 },
          ],
        },
      ],
      overdueReceivables: [{ currency: 'UZS', value: 12_000_000 }],
    });

    expect(withDelta).toContain('120 mln UZS va 4 500 USD');
    expect(withDelta).toContain('UZS bo‘yicha 20% ko‘p');
    expect(withDelta).toContain('USD bo‘yicha 10% kam');
    expect(withDelta).toContain('40 mln UZS va 20 633 USD');

    const withoutDelta = buildExecutiveSummary({
      locale: 'ru',
      periodLabel: '01.11.2026 – 30.11.2026',
      kpis: [
        {
          key: 'sales',
          label: { uz: 'Sotuv', ru: 'Продажи' },
          values: [
            {
              currency: 'UZS',
              value: 50_000_000,
              previousValue: null,
              changePercent: null,
            },
          ],
        },
      ],
    });
    expect(withoutDelta).toContain('50 млн UZS');
    expect(withoutDelta).not.toContain('По сравнению с прошлым периодом');
  });

  it('returns empty period message (Test L)', () => {
    expect(
      buildSingleLineSummary({
        locale: 'uz',
        rowCount: 0,
        totalsByCurrency: {},
        primaryMoneyKey: 'totalAmount',
      }),
    ).toBe('Bu davrda ma’lumot yo‘q.');
  });
});

describe('excel and csv exporters', () => {
  it('builds TZ §7.4 filename for full month and custom range', () => {
    const monthly = makeSampleSalesReport();
    expect(buildReportFileName(monthly, 'xlsx')).toBe(
      'OrientTrading_salesjournal_2026-11.xlsx',
    );
    const custom = makeSampleSalesReport({
      meta: {
        ...monthly.meta,
        periodFrom: '2026-11-05',
        periodTo: '2026-11-18',
      },
    });
    expect(buildReportFileName(custom, 'csv')).toBe(
      'OrientTrading_salesjournal_2026-11-05_2026-11-18.csv',
    );
  });

  it('creates Excel workbook with Xulosa sheet, numeric cells, and currency-segregated SUMIF formulas (Tests B, C)', async () => {
    const report = makeSampleSalesReport();
    const buf = await buildReportExcel(report);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);

    expect(wb.worksheets[0].name).toBe('Xulosa');
    const detail = wb.worksheets[1];
    expect(detail.getCell('D4').value).toBe(120_000_000);
    expect(typeof detail.getCell('D4').value).toBe('number');
    expect(detail.getCell('A6').value).toBe('Jami (UZS)');
    expect((detail.getCell('D6').value as { formula: string }).formula).toBe(
      'SUMIF(C4:C5,"UZS",D4:D5)',
    );
    expect(detail.getCell('A7').value).toBe('Jami (USD)');
    expect((detail.getCell('D7').value as { formula: string }).formula).toBe(
      'SUMIF(C4:C5,"USD",D4:D5)',
    );
    expect(detail.getCell('A4').value).toBe('10.11.2026');
  });

  it('creates UTF-8 BOM formula-free CSV and neutralizes formula injection', () => {
    const report = makeSampleSalesReport({
      rows: [
        {
          id: '1',
          cells: {
            date: '2026-11-10',
            docNumber: '=CMD()',
            currency: 'UZS',
            totalAmount: 1000,
          },
        },
      ],
    });
    const text = buildReportCsv(report).toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain("'=CMD()");
    expect(text).toContain('10.11.2026');
  });
});
