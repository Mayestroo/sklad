import { Module } from '@nestjs/common';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { AdditionalExpensesController } from './additional-expenses.controller';
import { AdditionalExpensesService } from './additional-expenses.service';
import { PurchaseImportController } from './import/purchase-import.controller';
import { PurchaseImportService } from './import/purchase-import.service';
import { PurchaseImportMatcherService } from './import/purchase-import-matcher.service';
import { SettlementsModule } from '../settlements/settlements.module';
import { AccountingModule } from '../accounting/accounting.module';

@Module({
  imports: [SettlementsModule, AccountingModule],
  controllers: [
    PurchasesController,
    AdditionalExpensesController,
    PurchaseImportController,
  ],
  providers: [
    PurchasesService,
    AdditionalExpensesService,
    PurchaseImportService,
    PurchaseImportMatcherService,
  ],
  exports: [PurchasesService, AdditionalExpensesService, PurchaseImportService],
})
export class PurchasesModule {}
