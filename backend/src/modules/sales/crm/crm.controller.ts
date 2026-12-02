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
import { CrmService } from './crm.service';
import { CreateDealDto } from '../dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import {
  FilterDealsDto,
  UpdateDealDto,
  UpdateDealStageDto,
} from './dto/update-deal.dto';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/sales/deals')
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  @Post()
  @RequirePermissions('sales:create')
  create(@CurrentTenant() tenantId: string, @Body() dto: CreateDealDto) {
    return this.crmService.createDeal(tenantId, dto);
  }

  @Get()
  @RequirePermissions('sales:view')
  findAll(@CurrentTenant() tenantId: string, @Query() filters: FilterDealsDto) {
    return this.crmService.findDeals(tenantId, filters);
  }

  @Get('summary')
  @RequirePermissions('sales:view')
  summary(@CurrentTenant() tenantId: string) {
    return this.crmService.summary(tenantId);
  }

  @Get('kanban')
  @RequirePermissions('sales:view')
  getKanban(@CurrentTenant() tenantId: string) {
    return this.crmService.findKanbanBoard(tenantId);
  }

  @Get(':id')
  @RequirePermissions('sales:view')
  findOne(@CurrentTenant() tenantId: string, @Param('id') dealId: string) {
    return this.crmService.findDeal(tenantId, dealId);
  }

  @Patch(':id/stage')
  @RequirePermissions('sales:edit')
  updateStage(
    @CurrentTenant() tenantId: string,
    @Param('id') dealId: string,
    @Body() body: UpdateDealStageDto,
  ) {
    return this.crmService.updateDealStage(tenantId, dealId, body.stage);
  }

  @Patch(':id')
  @RequirePermissions('sales:edit')
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') dealId: string,
    @Body() dto: UpdateDealDto,
  ) {
    return this.crmService.updateDeal(tenantId, dealId, dto);
  }

  @Delete(':id')
  @RequirePermissions('sales:delete')
  delete(@CurrentTenant() tenantId: string, @Param('id') dealId: string) {
    return this.crmService.deleteDeal(tenantId, dealId);
  }
}
