import type { ReportResult } from '../../../../shared/types/reports';
import {
  computeNextRunAt,
  resolveScheduledPeriod,
} from './delivery/report-schedules.service';
import { EmailDeliveryAdapter } from './delivery/email-delivery.adapter';
import { TelegramDeliveryAdapter } from './delivery/telegram-delivery.adapter';
import { buildReportPdfHtml } from './exporters/pdf-template';

const sampleReport: ReportResult = {
  meta: {
    code: 'executive-monthly',
    department: 'executive',
    title: { uz: 'Oylik hisobot', ru: 'Ежемесячный отчёт' },
    question: { uz: '?', ru: '?' },
    companyName: { uz: 'Orient Trading', ru: 'Orient Trading' },
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
    previousPeriodFrom: '2026-10-01',
    previousPeriodTo: '2026-10-31',
    currencyMode: 'ALL_SEPARATED',
    locale: 'uz',
    asOf: '2026-12-01T05:00:00.000Z',
    timezone: 'Asia/Tashkent',
    preparedBy: 'Ali Valiyev',
    isConfidential: true,
    requiresSignature: true,
    showPoweredByFooter: true,
    confidentialWatermark: true,
  },
  summaryText: 'Noyabrda sotuv 120 mln UZS va 4 500 USD bo‘ldi.',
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
    {
      key: 'metric',
      label: { uz: 'Ko‘rsatkich', ru: 'Показатель' },
      type: 'text',
    },
    { key: 'currency', label: { uz: 'Valyuta', ru: 'Валюта' }, type: 'text' },
    {
      key: 'value',
      label: { uz: 'Qiymat', ru: 'Значение' },
      type: 'money',
      currencyKey: 'currency',
      align: 'right',
    },
  ],
  rows: [
    {
      id: '1',
      cells: { metric: 'Sotuv', currency: 'UZS', value: 120_000_000 },
    },
  ],
  totalsByCurrency: { UZS: { value: 120_000_000 } },
  numericTotals: {},
  rowCount: 1,
  isEmpty: false,
  payloadHash: 'h-1',
};

describe('PDF HTML template & delivery scheduling', () => {
  it('renders self-contained A4 HTML with summary, watermark, signature, footer, and XSS escaping', () => {
    const html = buildReportPdfHtml(
      {
        ...sampleReport,
        summaryText: '<script>alert(1)</script> Noyabrda sotuv 120 mln UZS',
      },
      { preparerNote: 'Hammasi tayyor' },
    );
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Orient Trading');
    expect(html).toContain('Oylik hisobot');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('MAXFIY');
    expect(html).toContain('Tayyorladi');
    expect(html).toContain('Tasdiqladi');
    expect(html).toContain('Tradeops orqali tayyorlandi');
    expect(html).toContain('Hammasi tayyor');
  });

  it('computes nextRunAt in Asia/Tashkent (08:00 local = 03:00 UTC)', () => {
    // 2026-12-21 is Monday 02:00 UTC (07:00 Tashkent) -> same day 03:00 UTC
    const beforeMon = new Date('2026-12-21T02:00:00.000Z');
    expect(computeNextRunAt('WEEKLY_MON_08', beforeMon).toISOString()).toBe(
      '2026-12-21T03:00:00.000Z',
    );
    // 2026-12-21 04:00 UTC (09:00 Tashkent) -> next Monday 2026-12-28 03:00 UTC
    const afterMon = new Date('2026-12-21T04:00:00.000Z');
    expect(computeNextRunAt('WEEKLY_MON_08', afterMon).toISOString()).toBe(
      '2026-12-28T03:00:00.000Z',
    );
    // Monthly from mid-December -> 2027-01-01 03:00 UTC
    expect(computeNextRunAt('MONTHLY_1_08', afterMon).toISOString()).toBe(
      '2027-01-01T03:00:00.000Z',
    );
  });

  it('resolves previous completed week and month in Asia/Tashkent', () => {
    const mon = new Date('2026-12-21T04:00:00.000Z');
    expect(resolveScheduledPeriod('PREV_WEEK', mon)).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    expect(resolveScheduledPeriod('PREV_MONTH', mon)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('reports delivery adapters unconfigured explicitly when env vars are missing', async () => {
    const prevTg = process.env.TELEGRAM_BOT_TOKEN;
    const prevSmtp = process.env.SMTP_HOST;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.SMTP_HOST;

    const tg = new TelegramDeliveryAdapter();
    const email = new EmailDeliveryAdapter();
    expect(tg.isConfigured()).toBe(false);
    expect(email.isConfigured()).toBe(false);

    await expect(
      tg.sendDocument({
        chatId: '123',
        caption: 'hi',
        attachment: {
          fileName: 'a.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('x'),
        },
      }),
    ).rejects.toThrow(/TELEGRAM_BOT_TOKEN/);

    await expect(
      email.sendReport({
        to: 'boss@example.com',
        subject: 'Report',
        text: 'body',
        attachment: {
          fileName: 'a.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('x'),
        },
      }),
    ).rejects.toThrow(/SMTP/);

    if (prevTg) process.env.TELEGRAM_BOT_TOKEN = prevTg;
    if (prevSmtp) process.env.SMTP_HOST = prevSmtp;
  });
});
