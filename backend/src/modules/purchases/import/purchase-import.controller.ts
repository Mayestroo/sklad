import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { PurchaseImportAccessGuard } from './purchase-import-access.guard';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CurrentLocale } from '../../../common/decorators/current-locale.decorator';
import type { AuthenticatedUser } from '../../../common/auth/request-context';
import { PURCHASE_IMPORT_UPLOAD_OPTIONS } from './purchase-import-upload';
import { PurchaseImportService } from './purchase-import.service';
import {
  BulkUpdateImportRowsDto,
  ConfirmImportDto,
  SaveImportTemplateDto,
  UpdateImportMappingDto,
  UpdateImportRowDto,
  UpdateImportTemplateDto,
  UploadPurchaseImportDto,
} from './dto/purchase-import.dto';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/imports')
export class PurchaseImportController {
  constructor(private readonly importService: PurchaseImportService) {}

  // ─── SAMPLE TEMPLATE ──────────────────────────────────────────

  @Get('purchase/sample')
  @RequirePermissions('inventory:view')
  async downloadSample(@CurrentLocale() locale: string, @Res() res: Response) {
    const lang = locale === 'ru' ? 'ru' : 'uz';
    const buffer = await this.importService.downloadSample(lang);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="kirim_namuna.xlsx"',
    );
    res.send(buffer);
  }

  // ─── SUPPLIER IMPORT TEMPLATES ────────────────────────────────

  @Get('templates')
  @RequirePermissions('inventory:view')
  async listTemplates(
    @CurrentTenant() tenantId: string,
    @Query('supplierId') supplierId?: string,
  ) {
    return this.importService.listTemplates(tenantId, supplierId);
  }

  @Post('templates')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async createTemplate(
    @CurrentTenant() tenantId: string,
    @Body() dto: SaveImportTemplateDto,
  ) {
    return this.importService.createTemplate(tenantId, dto);
  }

  @Patch('templates/:id')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async updateTemplate(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateImportTemplateDto,
  ) {
    return this.importService.updateTemplate(tenantId, id, dto);
  }

  @Delete('templates/:id')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async deleteTemplate(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.importService.deleteTemplate(tenantId, id);
  }

  // ─── PURCHASE IMPORT FLOW (TZ §15) ────────────────────────────

  @Post('purchase')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  @UseInterceptors(FileInterceptor('file', PURCHASE_IMPORT_UPLOAD_OPTIONS))
  async uploadPurchaseFile(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadPurchaseImportDto,
  ) {
    if (!file) {
      throw new BadRequestException('Fayl yuklanishi shart / Файл обязателен');
    }
    return this.importService.uploadAndCreateSession(
      tenantId,
      user?.id,
      user?.roles,
      file,
      { supplierId: dto.supplierId, warehouseId: dto.warehouseId },
    );
  }

  @Get(':id/preview')
  @RequirePermissions('inventory:view')
  async getPreview(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.importService.getPreview(tenantId, id, user?.roles, {
      status,
      search,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Patch(':id/mapping')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async updateMapping(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateImportMappingDto,
  ) {
    return this.importService.updateMapping(tenantId, id, user?.roles, dto);
  }

  @Patch(':id/rows/:rowNo')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async updateRow(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('rowNo', ParseIntPipe) rowNo: number,
    @Body() dto: UpdateImportRowDto,
  ) {
    return this.importService.updateRow(tenantId, id, rowNo, user?.roles, dto);
  }

  @Post(':id/bulk')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async bulkUpdate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: BulkUpdateImportRowsDto,
  ) {
    return this.importService.bulkUpdateRows(tenantId, id, user?.roles, dto);
  }

  @Post(':id/split-currency')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async splitCurrency(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.importService.splitByCurrency(tenantId, id, user?.id);
  }

  @Post(':id/confirm')
  @RequirePermissions('inventory:view')
  @UseGuards(PurchaseImportAccessGuard)
  async confirmImport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ConfirmImportDto,
  ) {
    return this.importService.confirmImport(
      tenantId,
      user?.id,
      user?.roles,
      id,
      dto,
    );
  }

  @Get(':id/result')
  @RequirePermissions('inventory:view')
  async getResult(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.importService.getResult(tenantId, id);
  }
}
