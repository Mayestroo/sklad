import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { TransactionStatus } from '@prisma/client';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { CurrencyExchangeService } from './currency-exchange.service';
import {
  CreateCurrencyExchangeDto,
  UpsertExchangeRateDto,
} from './dto/currency-exchange.dto';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/finance')
export class CurrencyExchangeController {
  constructor(private readonly exchangeService: CurrencyExchangeService) {}

  @Get('exchange-rates')
  @RequirePermissions('finance:view')
  listRates(
    @CurrentTenant() tenantId: string,
    @Query('currency') currency?: string,
    @Query('date') date?: string,
  ) {
    return this.exchangeService.listRates(tenantId, currency, date);
  }

  @Post('exchange-rates')
  @RequirePermissions('finance:create')
  upsertRate(
    @CurrentTenant() tenantId: string,
    @Body() dto: UpsertExchangeRateDto,
  ) {
    return this.exchangeService.upsertRate(tenantId, dto);
  }

  @Post('exchange-rates/sync-cbu')
  @RequirePermissions('finance:create')
  @HttpCode(HttpStatus.OK)
  syncCbuRate(@Query('currency') currency?: string) {
    return this.exchangeService.syncCbuRate(currency || 'USD');
  }

  @Get('exchanges')
  @RequirePermissions('finance:view')
  list(
    @CurrentTenant() tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: TransactionStatus,
  ) {
    return this.exchangeService.list(tenantId, { from, to, status });
  }

  @Post('exchanges')
  @RequirePermissions('finance:create')
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCurrencyExchangeDto,
  ) {
    return this.exchangeService.create(tenantId, dto, user?.id);
  }

  @Post('exchanges/:id/cancel')
  @RequirePermissions('finance:delete')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.exchangeService.cancel(tenantId, id, user?.id);
  }
}
