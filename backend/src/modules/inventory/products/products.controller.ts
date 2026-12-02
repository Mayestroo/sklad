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
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { CreateProductDto, FilterProductsDto, UpdateProductDto } from '../dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/inventory/products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @RequirePermissions('inventory:create')
  create(@CurrentTenant() tenantId: string, @Body() dto: CreateProductDto) {
    return this.productsService.create(tenantId, dto);
  }

  @Get()
  @RequirePermissions('inventory:view')
  findAll(
    @CurrentTenant() tenantId: string,
    @Query() query: FilterProductsDto,
  ) {
    return this.productsService.findAll(
      tenantId,
      query.category,
      query.search,
      query.type,
      query,
    );
  }

  @Get('low-stock')
  @RequirePermissions('inventory:view')
  findLowStockAlerts(@CurrentTenant() tenantId: string) {
    return this.productsService.findLowStockAlerts(tenantId);
  }

  @Get('barcode/:code')
  @RequirePermissions('inventory:view')
  findByBarcode(
    @CurrentTenant() tenantId: string,
    @Param('code') code: string,
  ) {
    return this.productsService.findByBarcode(tenantId, code);
  }

  @Get('/api/inventory/stock-levels')
  @RequirePermissions('inventory:view')
  findStockLevelsRoot(
    @CurrentTenant() tenantId: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.productsService.findStockLevels(tenantId, warehouseId);
  }

  @Get('stock-levels')
  @RequirePermissions('inventory:view')
  findStockLevels(
    @CurrentTenant() tenantId: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.productsService.findStockLevels(tenantId, warehouseId);
  }

  /** Same-name products, for the duplicate warning when creating one. */
  @Get('name-check')
  @RequirePermissions('inventory:view')
  findByName(
    @CurrentTenant() tenantId: string,
    @Query('name') name = '',
    @Query('excludeId') excludeId?: string,
  ) {
    return this.productsService.findByName(tenantId, name, excludeId);
  }

  @Get(':id')
  @RequirePermissions('inventory:view')
  findById(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.productsService.findById(tenantId, id);
  }

  @Put(':id')
  @RequirePermissions('inventory:edit')
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(tenantId, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('inventory:delete')
  delete(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.productsService.delete(tenantId, id);
  }
}
