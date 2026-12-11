import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Res,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { type Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { OpeningBalancesService } from './opening-balances.service';
import { OpeningBalancesImportService } from './opening-balances-import.service';
import { IMPORT_UPLOAD_OPTIONS } from './import-upload';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { CreateOpeningBalanceDto } from './dto/create-opening-balance.dto';
import { UpdateOpeningBalanceLinesDto } from './dto/update-opening-balance.dto';
import { UnpostOpeningBalanceDto } from './dto/unpost-opening-balance.dto';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/opening-balances')
export class OpeningBalancesController {
  constructor(
    private readonly service: OpeningBalancesService,
    private readonly importService: OpeningBalancesImportService,
  ) {}

  @Get()
  @RequirePermissions('accounting:view')
  async findAll(@CurrentTenant() tenantId: string) {
    return this.service.findAll(tenantId);
  }

  @Get('template')
  @RequirePermissions('accounting:view')
  async downloadTemplate(@Res() res: Response) {
    const buffer = await this.importService.generateTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=boshlangich_qoldiqlar_shablon.xlsx',
    );
    res.send(buffer);
  }

  @Get(':id')
  @RequirePermissions('accounting:view')
  async findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.findOne(tenantId, id);
  }

  @Post()
  @RequirePermissions('accounting:create')
  async create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOpeningBalanceDto,
  ) {
    return this.service.create(tenantId, user.id, dto);
  }

  @Put(':id/lines')
  @RequirePermissions('accounting:edit')
  async updateLines(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateOpeningBalanceLinesDto,
  ) {
    return this.service.updateLines(tenantId, id, dto);
  }

  @Post(':id/post')
  @RequirePermissions('accounting:edit')
  async postDocument(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.service.post(tenantId, user.id, id);
  }

  @Post(':id/unpost')
  @RequirePermissions('accounting:edit')
  async unpostDocument(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto?: UnpostOpeningBalanceDto,
  ) {
    return this.service.unpost(tenantId, user.id, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('accounting:delete')
  async delete(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.delete(tenantId, id);
  }

  @Post(':id/import-preview')
  @UseInterceptors(FileInterceptor('file', IMPORT_UPLOAD_OPTIONS))
  @RequirePermissions('accounting:create')
  async importPreview(
    @CurrentTenant() tenantId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Excel fayli yuklanmadi');
    return this.importService.validateAndParse(
      tenantId,
      file.buffer,
      file.originalname,
    );
  }

  @Post(':id/import-commit')
  @UseInterceptors(FileInterceptor('file', IMPORT_UPLOAD_OPTIONS))
  @RequirePermissions('accounting:create')
  async importCommit(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: { locale?: string },
  ) {
    if (!file) throw new BadRequestException('Excel fayli yuklanmadi');
    const isRu = req.locale === 'ru';
    const result = await this.importService.validateAndParse(
      tenantId,
      file.buffer,
      file.originalname,
    );

    if (result.errors.length > 0) {
      return {
        success: false,
        message: isRu
          ? 'В файле есть ошибки. Исправьте их и загрузите файл снова.'
          : 'Faylda xatoliklar mavjud. Iltimos, xatoliklarni to‘g‘rilab qayta yuklang.',
        errors: result.errors,
      };
    }

    const lines = result.previewLines || [];
    const updated = await this.service.updateLines(tenantId, id, {
      lines,
    });

    return {
      success: true,
      message: isRu
        ? `Сохранено строк начальных остатков: ${lines.length}`
        : `${lines.length} ta boshlang‘ich qoldiq qatori muvaffaqiyatli saqlandi`,
      document: updated,
    };
  }
}
