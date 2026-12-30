import { Module } from '@nestjs/common';
import { CounterpartiesController } from './counterparties/counterparties.controller';
import { CounterpartiesService } from './counterparties/counterparties.service';
import { SalesInvoicesController } from './invoices/sales-invoices.controller';
import { SalesInvoicesService } from './invoices/sales-invoices.service';
import { CrmController } from './crm/crm.controller';
import { CrmService } from './crm/crm.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { AccountingModule } from '../accounting/accounting.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SalesOrdersController } from './orders/sales-orders.controller';
import { SalesOrdersService } from './orders/sales-orders.service';
import { SalesOrderReconcileService } from './orders/sales-order-reconcile.service';
import { SalesExpensesController } from './expenses/sales-expenses.controller';
import { SalesExpensesService } from './expenses/sales-expenses.service';
import { SettlementsModule } from '../settlements/settlements.module';

@Module({
  imports: [AccountingModule, InventoryModule, SettlementsModule],
  controllers: [
    CounterpartiesController,
    SalesInvoicesController,
    CrmController,
    PaymentsController,
    SalesOrdersController,
    SalesExpensesController,
  ],
  providers: [
    CounterpartiesService,
    SalesInvoicesService,
    CrmService,
    PaymentsService,
    SalesOrdersService,
    SalesOrderReconcileService,
    SalesExpensesService,
  ],
  exports: [
    CounterpartiesService,
    SalesInvoicesService,
    CrmService,
    PaymentsService,
    SalesOrdersService,
    SalesOrderReconcileService,
    SalesExpensesService,
  ],
})
export class SalesModule {}
