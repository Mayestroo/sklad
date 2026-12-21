import { Global, Module } from '@nestjs/common';
import { DashboardCacheService } from './dashboard-cache.service';

/**
 * Global singleton module for DashboardCacheService so any feature module
 * (JournalService, FinanceService, etc.) can invalidate a tenant's cached
 * dashboard summary on document events without circular imports (TZ 3.6 & 9).
 */
@Global()
@Module({
  providers: [DashboardCacheService],
  exports: [DashboardCacheService],
})
export class DashboardCacheModule {}
