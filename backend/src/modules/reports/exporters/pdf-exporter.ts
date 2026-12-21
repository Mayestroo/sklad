import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ReportResult } from '../../../../../shared/types/reports';
import { formatIsoDateDot } from '../reports-summary';
import { buildReportPdfHtml } from './pdf-template';

interface PlaywrightBrowserLike {
  newPage(): Promise<{
    setContent(html: string, opts?: { waitUntil?: string }): Promise<void>;
    pdf(opts: Record<string, unknown>): Promise<Buffer>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
  isConnected?(): boolean;
}

interface PlaywrightModuleLike {
  chromium: {
    launch(opts?: Record<string, unknown>): Promise<PlaywrightBrowserLike>;
  };
}

/**
 * Server-side A4 PDF renderer backed by headless Chromium (Playwright).
 * Loads Playwright lazily with bounded concurrency so the API boots cleanly
 * even on hosts without Chromium; fails explicitly when PDF rendering is
 * requested without a browser binary (ADR 0022).
 */
@Injectable()
export class ReportPdfService implements OnModuleDestroy {
  private readonly logger = new Logger(ReportPdfService.name);
  private browser: PlaywrightBrowserLike | null = null;
  private activeCount = 0;
  private readonly maxConcurrency = 2;
  private readonly waiters: Array<() => void> = [];

  private async acquireSlot(): Promise<void> {
    if (this.activeCount < this.maxConcurrency) {
      this.activeCount++;
      return;
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.activeCount++;
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.waiters.shift();
    if (next) next();
  }

  private loadPlaywright(): PlaywrightModuleLike {
    for (const pkg of ['playwright', 'playwright-core']) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require(pkg) as PlaywrightModuleLike;
      } catch {
        // Try next candidate
      }
    }
    throw new ServiceUnavailableException(
      'PDF yaratish uchun Playwright/Chromium o‘rnatilmagan. "Oldindan ko‘rish" yoki "Chop etish" dan foydalaning / Для генерации PDF не установлен Playwright/Chromium. Используйте «Предпросмотр» или «Печать»',
    );
  }

  private async getBrowser(): Promise<PlaywrightBrowserLike> {
    if (this.browser && (this.browser.isConnected?.() ?? true)) {
      return this.browser;
    }
    const pw = this.loadPlaywright();
    const executablePath =
      process.env.REPORTS_CHROMIUM_PATH?.trim() || undefined;
    try {
      this.browser = await pw.chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });
      return this.browser;
    } catch (err) {
      this.logger.error('Failed to launch Chromium for PDF export', err);
      throw new ServiceUnavailableException(
        'Chromium ishga tushmadi (REPORTS_CHROMIUM_PATH ni tekshiring) / Не удалось запустить Chromium (проверьте REPORTS_CHROMIUM_PATH)',
      );
    }
  }

  async renderPdf(
    report: ReportResult,
    options?: { preparerNote?: string | null },
  ): Promise<Buffer> {
    await this.acquireSlot();
    let page: Awaited<ReturnType<PlaywrightBrowserLike['newPage']>> | null =
      null;
    try {
      const browser = await this.getBrowser();
      page = await browser.newPage();
      const html = buildReportPdfHtml(report, options);
      await page.setContent(html, { waitUntil: 'load' });

      const locale = report.meta.locale;
      const title = report.meta.title[locale];
      const period = `${formatIsoDateDot(report.meta.periodFrom)} – ${formatIsoDateDot(report.meta.periodTo)}`;

      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: `<div style="width:100%;font-size:7px;color:#64748b;padding:0 12mm;display:flex;justify-content:space-between;"><span>${title.replace(/</g, '&lt;')}</span><span>${period}</span></div>`,
        footerTemplate: `<div style="width:100%;font-size:7px;color:#64748b;padding:0 12mm;display:flex;justify-content:space-between;"><span>${report.meta.companyName[locale].replace(/</g, '&lt;')}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
        margin: { top: '16mm', right: '12mm', bottom: '16mm', left: '12mm' },
      });
      return Buffer.from(pdf);
    } finally {
      if (page) {
        await page.close().catch(() => undefined);
      }
      this.releaseSlot();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => undefined);
      this.browser = null;
    }
  }
}
