import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SalesOrdersService } from './sales-orders.service';
import { PushService } from '../../notifications/push.service';
import { CreateSalesOrderDto } from '../dto/create-sales-order.dto';
import { FilterSalesOrdersDto } from '../dto/filter-sales-orders.dto';
import { DispatchSalesOrderDto } from '../dto/dispatch-sales-order.dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import {
  UpdateReadyQtyDto,
  UpdateSalesOrderDto,
} from '../dto/update-sales-order.dto';

class CancelOrderDto {
  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsOptional()
  @IsEnum(['KEEP_ADVANCE', 'REFUND'])
  paymentAction?: 'KEEP_ADVANCE' | 'REFUND';

  @IsOptional()
  @IsString()
  refundCashAccountId?: string;
}

class DeliverOrderDto {
  @IsOptional()
  @IsString()
  comment?: string;
}

class TransitionDto {
  @IsEnum(['SUBMIT', 'APPROVE', 'REJECT', 'SEND_TO_PRODUCTION', 'CANCEL'])
  action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'SEND_TO_PRODUCTION' | 'CANCEL';

  @IsOptional()
  @IsString()
  comment?: string;
}

class UpdateStatusDto {
  @IsString()
  status: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsString()
  warehouseId?: string;
}

@ApiTags('Sales Orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller(['api/sales/orders', 'api/v1/sales-orders'])
export class SalesOrdersController {
  constructor(
    private readonly service: SalesOrdersService,
    private readonly push: PushService,
  ) {}

  // ─── STATS / DASHBOARD ─────────────────────────────────────────

  @Get('stats')
  @RequirePermissions('sales:view')
  getDashboardStats(@CurrentTenant() tenantId: string) {
    return this.service.getDashboardStats(tenantId);
  }

  @Post('recalculate')
  @RequirePermissions('sales:delete')
  recalculateAll(@CurrentTenant() tenantId: string) {
    return this.service.recalculateAllOrdersPayments(tenantId);
  }

  // ─── PRODUCTION ORDERS LIST ────────────────────────────────────

  @Get('production')
  @RequirePermissions('sales:view')
  findProductionOrders(
    @CurrentTenant() tenantId: string,
    @Query('salesOrderId') salesOrderId?: string,
    @Query('status') status?: string,
  ) {
    return this.service.findProductionOrders(tenantId, {
      salesOrderId,
      status,
    });
  }

  // ─── LIST & CREATE ─────────────────────────────────────────────

  @Get('by-counterparty/:counterpartyId')
  @RequirePermissions('sales:view')
  async findByCounterparty(
    @CurrentTenant() tenantId: string,
    @Param('counterpartyId') counterpartyId: string,
  ) {
    return this.service.findByCounterparty(tenantId, counterpartyId);
  }

  @Get()
  @RequirePermissions('sales:view')
  findAll(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Query() filters: FilterSalesOrdersDto,
  ) {
    return this.service.findAll(tenantId, filters, userId, roles || []);
  }

  @Post()
  @RequirePermissions('sales:create')
  async create(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Body() dto: CreateSalesOrderDto,
  ) {
    const order = await this.service.create(tenantId, userId, roles || [], dto);
    // A below-cost order lands in approval straight away (notified after commit).
    if (order?.status === 'PENDING_APPROVAL') {
      void this.push.notifyOrderApproval(tenantId, order.id, userId);
    }
    return order;
  }

  // ─── SINGLE ORDER ─────────────────────────────────────────────

  @Get(':id')
  @RequirePermissions('sales:view')
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.findOne(tenantId, id);
  }

  @Patch(':id')
  @RequirePermissions('sales:create')
  update(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateSalesOrderDto,
  ) {
    return this.service.update(tenantId, userId, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('sales:delete')
  delete(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    return this.service.delete(tenantId, userId, id);
  }

  // ─── STATUS TRANSITIONS ────────────────────────────────────────

  @Post(':id/transition')
  @RequirePermissions('sales:create')
  async transition(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
    @Body() dto: TransitionDto,
  ) {
    const order = await this.service.transition(
      tenantId,
      userId,
      id,
      dto.action,
      roles || [],
      dto.comment,
    );
    // Notifications run after the transition is committed and never fail it.
    if (dto.action === 'SUBMIT') {
      void this.push.notifyOrderApproval(tenantId, id, userId);
    } else if (dto.action === 'APPROVE' || dto.action === 'REJECT') {
      void this.push.notifyOrderDecision(
        tenantId,
        id,
        dto.action === 'APPROVE',
        userId,
      );
    }
    return order;
  }

  @Patch(':id/status')
  @RequirePermissions('sales:view')
  updateStatus(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return this.service.updateStatus(
      tenantId,
      userId,
      id,
      dto.status,
      roles || [],
      dto.warehouseId,
      dto.comment,
    );
  }

  @Post(':id/deliver')
  @RequirePermissions('sales:edit')
  deliverOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
    @Body() dto: DeliverOrderDto,
  ) {
    return this.service.deliverOrder(
      tenantId,
      userId,
      id,
      roles || [],
      dto?.comment,
    );
  }

  @Post(':id/cancel')
  @RequirePermissions('sales:create')
  cancelOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.service.cancelOrder(
      tenantId,
      userId,
      id,
      roles || [],
      dto,
    );
  }

  @Post(':id/duplicate')
  @RequirePermissions('sales:create')
  duplicateOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
  ) {
    return this.service.duplicateOrder(tenantId, userId, roles || [], id);
  }

  @Post(':id/ship')
  @RequirePermissions('inventory:create')
  shipAlias(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: DispatchSalesOrderDto,
  ) {
    return this.service.dispatch(tenantId, userId, id, dto);
  }

  @Post(':id/complete')
  @RequirePermissions('sales:edit')
  completeOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('roles') roles: string[],
    @Param('id') id: string,
  ) {
    return this.service.completeOrder(tenantId, userId, id, roles || []);
  }

  @Post(':id/recalculate')
  @RequirePermissions('sales:delete')
  recalculateOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.service.recalculateOrderPayment(tenantId, id);
  }

  // ─── DISPATCH ─────────────────────────────────────────────────

  @Post(':id/dispatch')
  @RequirePermissions('inventory:create')
  dispatch(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: DispatchSalesOrderDto,
  ) {
    return this.service.dispatch(tenantId, userId, id, dto);
  }

  // ─── PRODUCTION ORDER ACTIONS ──────────────────────────────────

  @Post('production/:productionOrderId/start')
  @RequirePermissions('sales:create')
  startProductionOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('productionOrderId') productionOrderId: string,
  ) {
    return this.service.startProductionOrder(
      tenantId,
      userId,
      productionOrderId,
    );
  }

  @Patch('production/:productionOrderId/ready-qty')
  @RequirePermissions('sales:create')
  updateReadyQty(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('productionOrderId') productionOrderId: string,
    @Body() dto: UpdateReadyQtyDto,
  ) {
    return this.service.updateProductionReadyQty(
      tenantId,
      userId,
      productionOrderId,
      dto.readyQty,
    );
  }
}
