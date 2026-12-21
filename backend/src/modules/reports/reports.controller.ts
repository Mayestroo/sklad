import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import {
  CreateShareLinkDto,
  ExportReportDto,
  RunReportDto,
  SubmitReportDto,
  ToggleFavoriteDto,
  UpdateReportsSettingsDto,
} from './dto/reports.dto';
import { CreateScheduleDto, UpdateScheduleDto } from './dto/schedules.dto';
import { ReportSchedulesService } from './delivery/report-schedules.service';
import { ReportsService } from './reports.service';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly schedules: ReportSchedulesService,
  ) {}

  @Get('catalog')
  @RequirePermissions('reports:view')
  getCatalog(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('department') department?: string,
    @Query('search') search?: string,
    @Query('favoritesOnly') favoritesOnly?: string,
  ) {
    return this.reports.getCatalog(tenantId, user, {
      department,
      search,
      favoritesOnly: favoritesOnly === 'true' || favoritesOnly === '1',
    });
  }

  @Get('settings')
  @RequirePermissions('reports:view')
  getSettings(@CurrentTenant() tenantId: string) {
    return this.reports.getSettings(tenantId);
  }

  @Put('settings')
  @RequirePermissions('reports:edit')
  updateSettings(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateReportsSettingsDto,
  ) {
    return this.reports.updateSettings(tenantId, user, dto);
  }

  @Get('archive')
  @RequirePermissions('reports:view')
  listArchive(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('reportCode') reportCode?: string,
    @Query('includeHidden') includeHidden?: string,
  ) {
    return this.reports.listArchive(tenantId, user, {
      reportCode,
      includeHidden: includeHidden === 'true' || includeHidden === '1',
    });
  }

  @Get('archive/:id')
  @RequirePermissions('reports:view')
  getArchiveDetail(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.reports.getArchiveDetail(tenantId, user, id);
  }

  @Post('archive/:id/regenerate')
  @RequirePermissions('reports:create')
  regenerateArchive(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.reports.regenerateArchive(tenantId, user, id);
  }

  @Post('archive/:id/hide')
  @RequirePermissions('reports:delete')
  hideArchive(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.reports.hideArchive(tenantId, user, id);
  }

  @Post('archive/:id/share-links')
  @RequirePermissions('reports:create')
  createShareLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateShareLinkDto,
  ) {
    return this.reports.createShareLink(tenantId, user, id, dto);
  }

  @Delete('share-links/:id')
  @RequirePermissions('reports:create')
  revokeShareLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.reports.revokeShareLink(tenantId, user, id);
  }

  @Get('jobs/:jobId')
  @RequirePermissions('reports:view')
  getExportJob(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
  ) {
    return this.reports.getExportJob(tenantId, user, jobId);
  }

  @Get('jobs/:jobId/download')
  @RequirePermissions('reports:view')
  async downloadExportJob(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
    @Res() res: Response,
  ) {
    const file = await this.reports.downloadExportJob(tenantId, user, jobId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.send(file.buffer);
  }

  @Post('favorites/:code')
  @RequirePermissions('reports:view')
  toggleFavorite(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: ToggleFavoriteDto,
  ) {
    return this.reports.toggleFavorite(tenantId, user, code, dto.isFavorite);
  }

  @Post(':code/run')
  @RequirePermissions('reports:view')
  runReport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: RunReportDto,
  ) {
    return this.reports.runReport(tenantId, user, code, dto);
  }

  @Post(':code/preview')
  @RequirePermissions('reports:view')
  async previewReport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: SubmitReportDto,
    @Res() res: Response,
  ) {
    const html = await this.reports.previewReportHtml(
      tenantId,
      user,
      code,
      dto,
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('schedules/status')
  @RequirePermissions('reports:view')
  getScheduleChannelsStatus() {
    return this.schedules.getChannelsStatus();
  }

  @Get('schedules')
  @RequirePermissions('reports:view')
  listSchedules(@CurrentTenant() tenantId: string) {
    return this.schedules.list(tenantId);
  }

  @Post('schedules')
  @RequirePermissions('reports:edit')
  createSchedule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateScheduleDto,
  ) {
    return this.schedules.create(tenantId, user, dto);
  }

  @Patch('schedules/:id')
  @RequirePermissions('reports:edit')
  updateSchedule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateScheduleDto,
  ) {
    return this.schedules.update(tenantId, user, id, dto);
  }

  @Delete('schedules/:id')
  @RequirePermissions('reports:edit')
  deleteSchedule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.schedules.remove(tenantId, user, id);
  }

  @Post('schedules/:id/run-now')
  @RequirePermissions('reports:edit')
  runScheduleNow(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.schedules.runNow(tenantId, user, id);
  }

  @Post(':code/export')
  @RequirePermissions('reports:view')
  async exportReport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: ExportReportDto,
    @Res() res: Response,
  ) {
    const result = await this.reports.exportReport(tenantId, user, code, dto);
    if (result.mode === 'async') {
      res.status(202).json(result.job);
      return;
    }
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.fileName}"`,
    );
    res.send(result.buffer);
  }

  @Post(':code/submit')
  @RequirePermissions('reports:create')
  submitReport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: SubmitReportDto,
  ) {
    return this.reports.submitToArchive(tenantId, user, code, dto);
  }
}
