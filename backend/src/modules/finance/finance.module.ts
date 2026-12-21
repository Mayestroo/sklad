import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { CurrencyExchangeController } from './currency-exchange.controller';
import { CurrencyExchangeService } from './currency-exchange.service';
import { PrismaModule } from '../../common/prisma';
import { SettlementsModule } from '../settlements/settlements.module';
import { AccountingModule } from '../accounting/accounting.module';

@Module({
  imports: [PrismaModule, SettlementsModule, AccountingModule],
  controllers: [FinanceController, CurrencyExchangeController],
  providers: [FinanceService, CurrencyExchangeService],
  exports: [FinanceService, CurrencyExchangeService],
})
export class FinanceModule {}
