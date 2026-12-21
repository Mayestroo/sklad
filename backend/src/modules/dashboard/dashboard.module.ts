import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DashboardSummaryService } from './dashboard-summary.service';
import { PrismaModule } from '../../common/prisma';
import { AccountingModule } from '../accounting/accounting.module';

@Module({
  imports: [PrismaModule, AccountingModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardSummaryService],
  exports: [DashboardService, DashboardSummaryService],
})
export class DashboardModule {}
