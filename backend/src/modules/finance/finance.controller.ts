import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FinanceService } from './finance.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { CreateIncomeDto } from './dto/create-income.dto';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { CreateTransferDto } from './dto/create-transfer.dto';
import { FilterTransactionsDto } from './dto/filter-transactions.dto';
import { CancelTransactionDto } from './dto/cancel-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { PushService } from '../notifications/push.service';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/finance')
export class FinanceController {
  constructor(
    private readonly financeService: FinanceService,
    private readonly push: PushService,
  ) {}

  // ─── Dashboard Metrics ───────────────────────────────────────

  @Get('dashboard')
  @RequirePermissions('finance:view')
  async getDashboard(@CurrentTenant() tenantId: string) {
    return this.financeService.getDashboardMetrics(tenantId);
  }

  // ─── Accounts ────────────────────────────────────────────────

  @Get('accounts')
  @RequirePermissions('finance:view')
  async getAccounts(@CurrentTenant() tenantId: string) {
    return this.financeService.ensureDefaultAccounts(tenantId);
  }

  // ─── Summary ─────────────────────────────────────────────────

  @Get('summary')
  @RequirePermissions('finance:view')
  async getSummary(
    @CurrentTenant() tenantId: string,
    @Query('date_from') date_from?: string,
    @Query('date_to') date_to?: string,
    @Query('currency') currency?: string,
  ) {
    return this.financeService.getSummary(tenantId, {
      date_from,
      date_to,
      currency,
    });
  }

  // ─── Journal ─────────────────────────────────────────────────

  @Get('transactions/deleted')
  @RequirePermissions('finance:view')
  async getDeletedTransactions(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterTransactionsDto,
  ) {
    return this.financeService.getDeletedTransactions(tenantId, filters);
  }

  @Get('transactions')
  @RequirePermissions('finance:view')
  async getTransactions(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterTransactionsDto,
  ) {
    return this.financeService.getTransactions(tenantId, filters);
  }

  // ─── Transaction Types ────────────────────────────────────────

  @Get('transaction-types')
  @RequirePermissions('finance:view')
  async getTransactionTypes(@CurrentTenant() tenantId: string) {
    return this.financeService.getTransactionTypes(tenantId);
  }

  // ─── Income ──────────────────────────────────────────────────

  @Post('income')
  @RequirePermissions('finance:create')
  async createIncome(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateIncomeDto,
  ) {
    const income = await this.financeService.createIncome(
      tenantId,
      dto,
      user?.id,
    );
    void this.push.notifyIncome(tenantId, income.id, user?.id);
    return income;
  }

  // ─── Expense ─────────────────────────────────────────────────

  @Post('expense')
  @RequirePermissions('finance:create')
  async createExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.financeService.createExpense(tenantId, dto, user?.id);
  }

  // ─── Transfer ─────────────────────────────────────────────────

  @Post('transfer')
  @RequirePermissions('finance:create')
  async createTransfer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTransferDto,
  ) {
    return this.financeService.createTransfer(tenantId, dto, user?.id);
  }

  // ─── Edit ─────────────────────────────────────────────────────

  @Put('transactions/:id')
  @RequirePermissions('finance:edit')
  async updateTransaction(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: UpdateTransactionDto,
  ) {
    return this.financeService.updateTransaction(tenantId, id, body);
  }

  // ─── Cancel (Storno) ─────────────────────────────────────────

  @Post('transactions/:id/cancel')
  @RequirePermissions('finance:delete')
  @HttpCode(HttpStatus.OK)
  async cancelTransaction(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelTransactionDto,
  ) {
    return this.financeService.cancelTransaction(tenantId, id, dto, user?.id);
  }

  // ─── Delete (restricted) ─────────────────────────────────────

  @Delete('transactions/:id')
  @RequirePermissions('finance:delete')
  @HttpCode(HttpStatus.OK)
  async deleteTransaction(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.deleteTransaction(tenantId, id, user?.id);
  }

  @Post('transactions/:id/restore')
  @RequirePermissions('finance:delete')
  @HttpCode(HttpStatus.OK)
  async restoreTransaction(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.financeService.restoreTransaction(tenantId, id);
  }
}
