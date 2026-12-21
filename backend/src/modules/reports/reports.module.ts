import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma';
import { AccountingModule } from '../accounting/accounting.module';
import { AuditModule } from '../audit/audit.module';
import { EmailDeliveryAdapter } from './delivery/email-delivery.adapter';
import { ReportSchedulesService } from './delivery/report-schedules.service';
import { TelegramDeliveryAdapter } from './delivery/telegram-delivery.adapter';
import { ReportPdfService } from './exporters/pdf-exporter';
import { ReportStorageAdapter } from './exporters/storage.adapter';
import { PublicReportsController } from './public-reports.controller';
import { ReportsRunnerService } from './reports-runner.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [PrismaModule, AccountingModule, AuditModule],
  controllers: [ReportsController, PublicReportsController],
  providers: [
    ReportsService,
    ReportsRunnerService,
    ReportStorageAdapter,
    ReportPdfService,
    TelegramDeliveryAdapter,
    EmailDeliveryAdapter,
    ReportSchedulesService,
  ],
  exports: [ReportsService, ReportsRunnerService],
})
export class ReportsModule {}
