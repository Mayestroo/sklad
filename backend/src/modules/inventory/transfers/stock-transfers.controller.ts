import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { StockTransfersService } from './stock-transfers.service';
import { CreateStockTransferDto, FilterStockTransfersDto } from '../dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  CurrentLocale,
  type AppLocale,
} from '../../../common/decorators/current-locale.decorator';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/inventory/transfers')
export class StockTransfersController {
  constructor(private readonly transfersService: StockTransfersService) {}

  @Get()
  @RequirePermissions('inventory:view')
  findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterStockTransfersDto,
  ) {
    return this.transfersService.findAllByTenant(tenantId, filters);
  }

  @Get(':id')
  @RequirePermissions('inventory:view')
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.transfersService.findById(tenantId, id);
  }

  @Post()
  @RequirePermissions('inventory:create')
  create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateStockTransferDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.transfersService.createTransfer(tenantId, dto, userId);
  }

  @Post(':id/ship')
  @RequirePermissions('inventory:edit')
  ship(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.transfersService.shipTransfer(tenantId, id, userId);
  }

  @Post(':id/receive')
  @RequirePermissions('inventory:edit')
  receive(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.transfersService.receiveTransfer(tenantId, id, userId);
  }

  @Post(':id/cancel')
  @RequirePermissions('inventory:edit')
  cancel(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentLocale() locale: AppLocale,
  ) {
    return this.transfersService.cancelTransfer(tenantId, id, userId, locale);
  }

  @Delete(':id')
  @RequirePermissions('inventory:delete')
  delete(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.transfersService.deleteTransfer(tenantId, id, userId);
  }
}
