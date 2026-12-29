import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  CreateSalesExpenseDto,
  FilterSalesExpensesDto,
  UpdateSalesExpenseDto,
} from '../dto/sales-expense.dto';
import { SalesExpensesService } from './sales-expenses.service';

@ApiTags('Sales Expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/sales/expenses')
export class SalesExpensesController {
  constructor(private readonly service: SalesExpensesService) {}

  @Get()
  @RequirePermissions('sales:view')
  findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterSalesExpensesDto,
  ) {
    return this.service.findAll(tenantId, filters);
  }

  @Get(':id')
  @RequirePermissions('sales:view')
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.findOne(tenantId, id);
  }

  @Post()
  @RequirePermissions('sales:create')
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateSalesExpenseDto,
  ) {
    return this.service.create(tenantId, userId, dto);
  }

  @Patch(':id')
  @RequirePermissions('sales:edit')
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateSalesExpenseDto,
  ) {
    return this.service.update(tenantId, id, dto);
  }

  @Post(':id/post')
  @RequirePermissions('sales:edit')
  post(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    return this.service.post(tenantId, userId, id);
  }

  @Post(':id/cancel')
  @RequirePermissions('sales:edit')
  cancel(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    return this.service.cancel(tenantId, userId, id);
  }

  @Delete(':id')
  @RequirePermissions('sales:delete')
  remove(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.remove(tenantId, id);
  }
}
