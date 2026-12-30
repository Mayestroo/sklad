import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../../common/prisma';
import { SalesOrdersService } from './sales-orders.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Nightly reconciliation job for SalesOrder payment totals (TZ §5.3 & §14).
 * Compares every tenant's stored `sales_orders.paid_amount` against effective
 * non-cancelled payments (deduplicated across order & sales invoice links),
 * fixes any mismatch, and logs each adjustment to `audit_logs`.
 *
 * Uses a Node timer marked `.unref()` so it never blocks graceful shutdown or tests.
 */
@Injectable()
export class SalesOrderReconcileService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(SalesOrderReconcileService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly salesOrdersService: SalesOrdersService,
  ) {}

  onModuleInit() {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_ORDER_RECONCILE_CRON === 'true'
    ) {
      return;
    }
    this.timer = setInterval(() => {
      void this.reconcileAllTenants();
    }, DAY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async reconcileAllTenants() {
    if (this.running) return null;
    this.running = true;
    try {
      const companies = await this.prisma.company.findMany({
        select: { id: true },
      });
      let totalFixed = 0;
      let totalSkipped = 0;
      for (const company of companies) {
        const res = await this.salesOrdersService.recalculateAllOrdersPayments(
          company.id,
        );
        totalFixed += res.fixedCount;
        totalSkipped += res.skippedCount;
        if (res.fixedCount > 0 || res.skippedCount > 0) {
          this.logger.warn(
            `Nightly order reconcile tenant=${company.id}: fixed=${res.fixedCount}, skipped=${res.skippedCount}, total=${res.total}`,
          );
        }
      }
      return {
        tenantsChecked: companies.length,
        totalFixed,
        totalSkipped,
      };
    } catch (err) {
      this.logger.error(
        'Nightly sales order payment reconciliation failed',
        err instanceof Error ? err.stack : String(err),
      );
      return null;
    } finally {
      this.running = false;
    }
  }
}
