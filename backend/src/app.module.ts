import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateRequiredEnv } from './common/config/required-env';

// Common
import { PrismaModule } from './common/prisma';
import { I18nMiddleware } from './common/middleware/i18n.middleware';
import { RateLimitModule } from './common/rate-limit/rate-limit';

// Feature modules
import { HealthModule } from './modules/health/health.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { SalesModule } from './modules/sales/sales.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { BillingModule } from './modules/billing/billing.module';
import { SuperAdminModule } from './modules/super-admin/super-admin.module';
import { AuditModule } from './modules/audit/audit.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { FinanceModule } from './modules/finance/finance.module';
import { DashboardCacheModule } from './modules/dashboard/dashboard-cache.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { PurchasesModule } from './modules/purchases/purchases.module';
import { ServicesModule } from './modules/services/services.module';
import { OpeningBalancesModule } from './modules/opening-balances/opening-balances.module';
import { FixedAssetsModule } from './modules/fixed-assets/fixed-assets.module';
import { ProductionModule } from './modules/production/production.module';
import { ReportsModule } from './modules/reports/reports.module';

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateRequiredEnv,
    }),

    // Rate limiting (global guard; strict limits on auth and webhooks)
    RateLimitModule,

    // Database & Audit
    PrismaModule,
    AuditModule,
    NotificationsModule,
    DashboardCacheModule,

    // Feature modules
    HealthModule,
    TenantsModule,
    AuthModule,
    UsersModule,
    InventoryModule,
    SalesModule,
    PurchasesModule,
    AccountingModule,
    AnalyticsModule,
    BillingModule,
    SuperAdminModule,
    FinanceModule,
    DashboardModule,
    ServicesModule,
    OpeningBalancesModule,
    FixedAssetsModule,
    ProductionModule,
    ReportsModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(I18nMiddleware).forRoutes('*');
  }
}
