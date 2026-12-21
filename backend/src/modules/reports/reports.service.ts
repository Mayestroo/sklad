import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import type {
  ReportArchiveDetail,
  ReportArchiveFileMeta,
  ReportArchiveSummary,
  ReportCatalogItem,
  ReportCurrencyMode,
  ReportExportJobInfo,
  ReportResult,
  ReportShareLinkInfo,
  ReportsSettings,
} from '../../../../shared/types/reports';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { PrismaService } from '../../common/prisma';
import { assertTenantOwned } from '../../common/prisma/assert-tenant-owned';
import { readCompanySettings } from '../../common/utils/company-settings';
import { asJson } from '../../common/utils/json-column';
import { AuditService } from '../audit/audit.service';
import {
  getReportDefinition,
  REPORT_DEFINITIONS,
  type ReportDefinition,
} from './definitions/report-definitions';
import type {
  CreateShareLinkDto,
  ExportReportDto,
  RunReportDto,
  SubmitReportDto,
  UpdateReportsSettingsDto,
} from './dto/reports.dto';
import { buildReportCsv } from './exporters/csv-exporter';
import {
  buildReportExcel,
  buildReportFileName,
} from './exporters/excel-exporter';
import { ReportPdfService } from './exporters/pdf-exporter';
import { buildReportPdfHtml } from './exporters/pdf-template';
import { ReportStorageAdapter } from './exporters/storage.adapter';
import {
  isPrivilegedConfidentialRole,
  ReportsRunnerService,
} from './reports-runner.service';

const SYNC_EXPORT_ROW_THRESHOLD = 5000;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: ReportsRunnerService,
    private readonly storage: ReportStorageAdapter,
    private readonly audit: AuditService,
    private readonly pdf: ReportPdfService,
  ) {}

  private canAccessDefinition(
    def: ReportDefinition,
    user: Partial<AuthenticatedUser>,
  ): boolean {
    const roles = new Set(user.roles ?? []);
    const isAdmin = roles.has('super_admin') || roles.has('company_admin');
    if (isAdmin) return true;

    if (def.isConfidential && !isPrivilegedConfidentialRole(user)) {
      return false;
    }

    const perms = new Set(user.permissions ?? []);
    return def.requiredAnyPermissions.some((p) => perms.has(p));
  }

  private assertCanAccess(
    def: ReportDefinition,
    user: Partial<AuthenticatedUser>,
  ) {
    if (!this.canAccessDefinition(def, user)) {
      throw new ForbiddenException(
        "Ushbu hisobotga ruxsatingiz yo'q / У вас нет доступа к этому отчёту",
      );
    }
  }

  async getCatalog(
    tenantId: string,
    user: AuthenticatedUser,
    query: { department?: string; search?: string; favoritesOnly?: boolean },
  ): Promise<ReportCatalogItem[]> {
    const prefs = await this.prisma.reportUserPreference.findMany({
      where: { tenantId, userId: user.id },
    });
    const prefMap = new Map(prefs.map((p) => [p.reportCode, p]));
    const q = query.search?.trim().toLowerCase() ?? '';

    return REPORT_DEFINITIONS.filter((def) =>
      this.canAccessDefinition(def, user),
    )
      .filter((def) => !query.department || def.department === query.department)
      .filter((def) => {
        if (!q) return true;
        return (
          def.title.uz.toLowerCase().includes(q) ||
          def.title.ru.toLowerCase().includes(q) ||
          def.question.uz.toLowerCase().includes(q) ||
          def.question.ru.toLowerCase().includes(q) ||
          def.keywords.some((kw) => kw.toLowerCase().includes(q))
        );
      })
      .map((def) => {
        const pref = prefMap.get(def.code);
        return {
          code: def.code,
          department: def.department,
          stage: def.stage,
          title: def.title,
          question: def.question,
          isConfidential: def.isConfidential,
          requiresSignature: def.requiresSignature,
          supportedFilters: def.supportedFilters,
          isFavorite: pref?.isFavorite ?? false,
          lastOpenedAt: pref?.lastOpenedAt?.toISOString() ?? null,
        };
      })
      .filter((item) => !query.favoritesOnly || item.isFavorite);
  }

  async toggleFavorite(
    tenantId: string,
    user: AuthenticatedUser,
    code: string,
    isFavorite: boolean,
  ) {
    const def = getReportDefinition(code);
    if (!def) throw new NotFoundException(`Unknown report: ${code}`);
    this.assertCanAccess(def, user);

    await this.prisma.reportUserPreference.upsert({
      where: {
        tenantId_userId_reportCode: {
          tenantId,
          userId: user.id,
          reportCode: code,
        },
      },
      create: {
        tenantId,
        userId: user.id,
        reportCode: code,
        isFavorite,
      },
      update: { isFavorite },
    });

    return { reportCode: code, isFavorite };
  }

  async runReport(
    tenantId: string,
    user: AuthenticatedUser,
    code: string,
    dto: RunReportDto,
  ): Promise<ReportResult> {
    const def = getReportDefinition(code);
    if (!def) throw new NotFoundException(`Unknown report: ${code}`);
    this.assertCanAccess(def, user);

    await this.prisma.reportUserPreference
      .upsert({
        where: {
          tenantId_userId_reportCode: {
            tenantId,
            userId: user.id,
            reportCode: code,
          },
        },
        create: {
          tenantId,
          userId: user.id,
          reportCode: code,
          lastOpenedAt: new Date(),
        },
        update: { lastOpenedAt: new Date() },
      })
      .catch(() => undefined);

    return this.runner.run(tenantId, code, dto, user);
  }

  async previewReportHtml(
    tenantId: string,
    user: AuthenticatedUser,
    code: string,
    dto: RunReportDto & { summaryTextOverride?: string; preparerNote?: string },
  ): Promise<string> {
    const def = getReportDefinition(code);
    if (!def) throw new NotFoundException(`Unknown report: ${code}`);
    this.assertCanAccess(def, user);
    const report = await this.runner.run(tenantId, code, dto, user);
    if (dto.summaryTextOverride?.trim()) {
      report.summaryText = dto.summaryTextOverride.trim();
    }
    return buildReportPdfHtml(report, { preparerNote: dto.preparerNote });
  }

  private async renderBinary(
    report: ReportResult,
    format: 'XLSX' | 'CSV' | 'PDF',
    preparerNote?: string | null,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    if (format === 'XLSX') {
      const buffer = await buildReportExcel(report);
      return {
        buffer,
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: buildReportFileName(report, 'xlsx'),
      };
    }
    if (format === 'CSV') {
      const buffer = buildReportCsv(report);
      return {
        buffer,
        mimeType: 'text/csv; charset=utf-8',
        fileName: buildReportFileName(report, 'csv'),
      };
    }
    const buffer = await this.pdf.renderPdf(report, { preparerNote });
    return {
      buffer,
      mimeType: 'application/pdf',
      fileName: buildReportFileName(report, 'pdf'),
    };
  }

  async exportReport(
    tenantId: string,
    user: AuthenticatedUser,
    code: string,
    dto: ExportReportDto,
  ): Promise<
    | { mode: 'sync'; buffer: Buffer; mimeType: string; fileName: string }
    | { mode: 'async'; job: ReportExportJobInfo }
  > {
    const def = getReportDefinition(code);
    if (!def) throw new NotFoundException(`Unknown report: ${code}`);
    this.assertCanAccess(def, user);

    await assertTenantOwned(this.prisma, tenantId, {
      warehouse: dto.warehouseId,
      counterparty: dto.counterpartyId,
      user: dto.managerId,
    });

    const report = await this.runner.run(tenantId, code, dto, user);
    if (dto.summaryTextOverride?.trim()) {
      report.summaryText = dto.summaryTextOverride.trim();
    }

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'Report',
      entityId: code,
      action: 'CREATE',
      newValue: {
        event: 'EXPORT',
        format: dto.format,
        periodFrom: report.meta.periodFrom,
        periodTo: report.meta.periodTo,
        rowCount: report.rowCount,
      },
    });

    if (report.rowCount <= SYNC_EXPORT_ROW_THRESHOLD) {
      const rendered = await this.renderBinary(
        report,
        dto.format,
        dto.preparerNote,
      );
      return { mode: 'sync', ...rendered };
    }

    // Track large export job explicitly and materialize artifact in background
    const job = await this.prisma.reportExportJob.create({
      data: {
        tenantId,
        userId: user.id,
        reportCode: code,
        format: dto.format,
        locale: report.meta.locale,
        paramsJson: asJson({ ...dto }),
        status: 'RUNNING',
      },
    });

    setImmediate(() => {
      void (async () => {
        try {
          const rendered = await this.renderBinary(
            report,
            dto.format,
            dto.preparerNote,
          );
          const key = `${tenantId}/jobs/${job.id}/${rendered.fileName}`;
          const stored = await this.storage.put(key, rendered.buffer);
          await this.prisma.reportExportJob.update({
            where: { id: job.id, tenantId },
            data: {
              status: 'DONE',
              storageKey: stored.storageKey,
              fileName: rendered.fileName,
              sizeBytes: stored.sizeBytes,
              completedAt: new Date(),
            },
          });
        } catch (err) {
          await this.prisma.reportExportJob.update({
            where: { id: job.id, tenantId },
            data: {
              status: 'FAILED',
              errorMessage: err instanceof Error ? err.message : String(err),
              completedAt: new Date(),
            },
          });
        }
      })();
    });

    return {
      mode: 'async',
      job: {
        id: job.id,
        reportCode: job.reportCode,
        format: dto.format,
        status: 'RUNNING',
        fileName: null,
        sizeBytes: null,
        errorMessage: null,
        createdAt: job.createdAt.toISOString(),
        completedAt: null,
      },
    };
  }

  async getExportJob(
    tenantId: string,
    user: AuthenticatedUser,
    jobId: string,
  ): Promise<ReportExportJobInfo> {
    const job = await this.prisma.reportExportJob.findFirst({
      where: { id: jobId, tenantId },
    });
    if (!job) throw new NotFoundException('Export job not found');
    const def = getReportDefinition(job.reportCode);
    if (def) this.assertCanAccess(def, user);

    return {
      id: job.id,
      reportCode: job.reportCode,
      format: job.format as 'XLSX' | 'CSV' | 'PDF',
      status: job.status as ReportExportJobInfo['status'],
      fileName: job.fileName,
      sizeBytes: job.sizeBytes,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt?.toISOString() ?? null,
    };
  }

  async downloadExportJob(
    tenantId: string,
    user: AuthenticatedUser,
    jobId: string,
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    const job = await this.prisma.reportExportJob.findFirst({
      where: { id: jobId, tenantId },
    });
    if (!job) throw new NotFoundException('Export job not found');
    const def = getReportDefinition(job.reportCode);
    if (def) this.assertCanAccess(def, user);
    if (job.status !== 'DONE' || !job.storageKey || !job.fileName) {
      throw new BadRequestException('Export job is not ready');
    }
    const buffer = await this.storage.get(job.storageKey);
    const mimeType =
      job.format === 'XLSX'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : job.format === 'CSV'
          ? 'text/csv; charset=utf-8'
          : 'application/pdf';
    return { buffer, fileName: job.fileName, mimeType };
  }

  async submitToArchive(
    tenantId: string,
    user: AuthenticatedUser,
    code: string,
    dto: SubmitReportDto,
    parentArchive?: { id: string; version: number },
  ): Promise<ReportArchiveDetail> {
    const def = getReportDefinition(code);
    if (!def) throw new NotFoundException(`Unknown report: ${code}`);
    this.assertCanAccess(def, user);

    await assertTenantOwned(this.prisma, tenantId, {
      warehouse: dto.warehouseId,
      counterparty: dto.counterpartyId,
      user: dto.managerId,
    });

    const report = await this.runner.run(tenantId, code, dto, user);
    if (dto.summaryTextOverride?.trim()) {
      report.summaryText = dto.summaryTextOverride.trim();
    }

    const version = parentArchive ? parentArchive.version + 1 : 1;

    // Persist frozen Excel snapshot artifact alongside immutable DB JSON
    const files: ReportArchiveFileMeta[] = [];
    const excelBuffer = await buildReportExcel(report);
    const excelName = buildReportFileName(report, 'xlsx');
    const storageKey = `${tenantId}/archive/${code}/${Date.now()}_v${version}_${excelName}`;
    const stored = await this.storage.put(storageKey, excelBuffer);
    files.push({
      format: 'XLSX',
      storageKey: stored.storageKey,
      fileName: excelName,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
    });

    const record = await this.prisma.reportArchive.create({
      data: {
        tenantId,
        reportCode: code,
        version,
        parentId: parentArchive?.id ?? null,
        titleUz: def.title.uz,
        titleRu: def.title.ru,
        locale: report.meta.locale,
        periodFrom: new Date(`${report.meta.periodFrom}T00:00:00.000Z`),
        periodTo: new Date(`${report.meta.periodTo}T00:00:00.000Z`),
        filters: asJson({
          warehouseId: dto.warehouseId ?? null,
          counterpartyId: dto.counterpartyId ?? null,
          managerId: dto.managerId ?? null,
        }),
        currencyMode: report.meta.currencyMode,
        summaryText: report.summaryText,
        preparerNote: dto.preparerNote?.trim() || null,
        payloadJson: asJson(report),
        payloadHash: report.payloadHash,
        sourceAsOf: new Date(report.meta.asOf),
        preparedById: user.id,
        submittedTo: dto.submittedTo?.trim() || null,
        filesJson: asJson(files),
      },
    });

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportArchive',
      entityId: record.id,
      action: 'CREATE',
      newValue: {
        event: parentArchive ? 'REGENERATE' : 'SUBMIT',
        reportCode: code,
        version,
        submittedTo: record.submittedTo,
        periodFrom: report.meta.periodFrom,
        periodTo: report.meta.periodTo,
      },
    });

    return {
      id: record.id,
      reportCode: record.reportCode,
      version: record.version,
      parentId: record.parentId,
      title: { uz: record.titleUz, ru: record.titleRu },
      locale: record.locale,
      periodFrom: record.periodFrom.toISOString().slice(0, 10),
      periodTo: record.periodTo.toISOString().slice(0, 10),
      currencyMode: record.currencyMode as ReportCurrencyMode,
      preparedById: record.preparedById,
      preparedByName: report.meta.preparedBy ?? null,
      submittedTo: record.submittedTo,
      submittedAt: record.submittedAt.toISOString(),
      hiddenAt: record.hiddenAt?.toISOString() ?? null,
      isStale: false,
      files,
      summaryText: record.summaryText,
      preparerNote: record.preparerNote,
      payload: report,
    };
  }

  async listArchive(
    tenantId: string,
    user: AuthenticatedUser,
    query: { reportCode?: string; includeHidden?: boolean },
  ): Promise<ReportArchiveSummary[]> {
    const records = await this.prisma.reportArchive.findMany({
      where: {
        tenantId,
        ...(query.reportCode ? { reportCode: query.reportCode } : {}),
        ...(query.includeHidden ? {} : { hiddenAt: null }),
      },
      orderBy: { submittedAt: 'desc' },
      take: 200,
    });

    const visible = records.filter((rec) => {
      const def = getReportDefinition(rec.reportCode);
      return def ? this.canAccessDefinition(def, user) : false;
    });

    const userIds = Array.from(new Set(visible.map((v) => v.preparedById)));
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds }, tenantId },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const userMap = new Map(
      users.map((u) => [
        u.id,
        [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email,
      ]),
    );

    const summaries: ReportArchiveSummary[] = [];
    for (const rec of visible) {
      const periodFrom = rec.periodFrom.toISOString().slice(0, 10);
      const periodTo = rec.periodTo.toISOString().slice(0, 10);
      const live = await this.runner.run(
        tenantId,
        rec.reportCode,
        {
          from: periodFrom,
          to: periodTo,
          currencyMode: rec.currencyMode as ReportCurrencyMode,
          locale: rec.locale,
        },
        user,
      );
      summaries.push({
        id: rec.id,
        reportCode: rec.reportCode,
        version: rec.version,
        parentId: rec.parentId,
        title: { uz: rec.titleUz, ru: rec.titleRu },
        locale: rec.locale,
        periodFrom,
        periodTo,
        currencyMode: rec.currencyMode as ReportCurrencyMode,
        preparedById: rec.preparedById,
        preparedByName: userMap.get(rec.preparedById) ?? null,
        submittedTo: rec.submittedTo,
        submittedAt: rec.submittedAt.toISOString(),
        hiddenAt: rec.hiddenAt?.toISOString() ?? null,
        isStale: live.payloadHash !== rec.payloadHash,
        files: (rec.filesJson as unknown as ReportArchiveFileMeta[]) ?? [],
      });
    }

    return summaries;
  }

  async getArchiveDetail(
    tenantId: string,
    user: AuthenticatedUser,
    archiveId: string,
  ): Promise<ReportArchiveDetail> {
    const rec = await this.prisma.reportArchive.findFirst({
      where: { id: archiveId, tenantId },
    });
    if (!rec) throw new NotFoundException('Archive report not found');

    const def = getReportDefinition(rec.reportCode);
    if (def) this.assertCanAccess(def, user);

    const periodFrom = rec.periodFrom.toISOString().slice(0, 10);
    const periodTo = rec.periodTo.toISOString().slice(0, 10);
    const live = await this.runner.run(
      tenantId,
      rec.reportCode,
      {
        from: periodFrom,
        to: periodTo,
        currencyMode: rec.currencyMode as ReportCurrencyMode,
        locale: rec.locale,
      },
      user,
    );
    const payload = rec.payloadJson as unknown as ReportResult;

    return {
      id: rec.id,
      reportCode: rec.reportCode,
      version: rec.version,
      parentId: rec.parentId,
      title: { uz: rec.titleUz, ru: rec.titleRu },
      locale: rec.locale,
      periodFrom,
      periodTo,
      currencyMode: rec.currencyMode as ReportCurrencyMode,
      preparedById: rec.preparedById,
      preparedByName: payload?.meta?.preparedBy ?? null,
      submittedTo: rec.submittedTo,
      submittedAt: rec.submittedAt.toISOString(),
      hiddenAt: rec.hiddenAt?.toISOString() ?? null,
      isStale: live.payloadHash !== rec.payloadHash,
      files: (rec.filesJson as unknown as ReportArchiveFileMeta[]) ?? [],
      summaryText: rec.summaryText,
      preparerNote: rec.preparerNote,
      payload,
    };
  }

  async regenerateArchive(
    tenantId: string,
    user: AuthenticatedUser,
    archiveId: string,
  ): Promise<ReportArchiveDetail> {
    const rec = await this.prisma.reportArchive.findFirst({
      where: { id: archiveId, tenantId },
    });
    if (!rec) throw new NotFoundException('Archive report not found');
    const filters = (rec.filters ?? {}) as Record<string, string | null>;

    return this.submitToArchive(
      tenantId,
      user,
      rec.reportCode,
      {
        from: rec.periodFrom.toISOString().slice(0, 10),
        to: rec.periodTo.toISOString().slice(0, 10),
        currencyMode: rec.currencyMode as ReportCurrencyMode,
        locale: rec.locale,
        warehouseId: filters.warehouseId ?? undefined,
        counterpartyId: filters.counterpartyId ?? undefined,
        managerId: filters.managerId ?? undefined,
        preparerNote: rec.preparerNote ?? undefined,
        submittedTo: rec.submittedTo ?? undefined,
      },
      { id: rec.id, version: rec.version },
    );
  }

  async hideArchive(
    tenantId: string,
    user: AuthenticatedUser,
    archiveId: string,
  ) {
    const rec = await this.prisma.reportArchive.findFirst({
      where: { id: archiveId, tenantId },
    });
    if (!rec) throw new NotFoundException('Archive report not found');

    const updated = await this.prisma.reportArchive.update({
      where: { id: rec.id, tenantId },
      data: { hiddenAt: new Date(), hiddenById: user.id },
    });

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportArchive',
      entityId: rec.id,
      action: 'DELETE',
      newValue: { event: 'HIDE', reportCode: rec.reportCode },
    });

    return {
      id: updated.id,
      hiddenAt: updated.hiddenAt?.toISOString() ?? null,
    };
  }

  async createShareLink(
    tenantId: string,
    user: AuthenticatedUser,
    archiveId: string,
    dto: CreateShareLinkDto,
  ): Promise<ReportShareLinkInfo> {
    const rec = await this.prisma.reportArchive.findFirst({
      where: { id: archiveId, tenantId },
    });
    if (!rec) throw new NotFoundException('Archive report not found');
    const def = getReportDefinition(rec.reportCode);
    if (def) this.assertCanAccess(def, user);

    const token = randomBytes(32).toString('base64url');
    const expiresInDays = dto.expiresInDays ?? 7;
    const expiresAt = new Date(
      Date.now() + expiresInDays * 24 * 60 * 60 * 1000,
    );
    const passwordHash = dto.password
      ? await bcrypt.hash(dto.password, 10)
      : null;

    const link = await this.prisma.reportShareLink.create({
      data: {
        tenantId,
        archiveId: rec.id,
        token,
        expiresAt,
        passwordHash,
        createdById: user.id,
      },
    });

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportShareLink',
      entityId: link.id,
      action: 'CREATE',
      newValue: {
        event: 'SHARE_LINK_CREATED',
        archiveId: rec.id,
        reportCode: rec.reportCode,
        expiresAt: expiresAt.toISOString(),
        hasPassword: Boolean(passwordHash),
      },
    });

    return {
      id: link.id,
      archiveId: link.archiveId,
      token: link.token,
      urlPath: `/share/reports/${link.token}`,
      expiresAt: link.expiresAt.toISOString(),
      hasPassword: Boolean(link.passwordHash),
      revokedAt: null,
      viewCount: 0,
      lastViewedAt: null,
      createdAt: link.createdAt.toISOString(),
    };
  }

  async revokeShareLink(
    tenantId: string,
    user: AuthenticatedUser,
    shareLinkId: string,
  ) {
    const link = await this.prisma.reportShareLink.findFirst({
      where: { id: shareLinkId, tenantId },
    });
    if (!link) throw new NotFoundException('Share link not found');

    const updated = await this.prisma.reportShareLink.update({
      where: { id: link.id, tenantId },
      data: { revokedAt: new Date(), revokedById: user.id },
    });

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportShareLink',
      entityId: link.id,
      action: 'DELETE',
      newValue: { event: 'SHARE_LINK_REVOKED', archiveId: link.archiveId },
    });

    return {
      id: updated.id,
      revokedAt: updated.revokedAt?.toISOString() ?? null,
    };
  }

  async readPublicShareLink(token: string, password?: string) {
    const link = await this.prisma.reportShareLink.findUnique({
      where: { token },
      include: { archive: true },
    });
    if (!link) {
      throw new NotFoundException('Share link not found');
    }
    if (link.revokedAt) {
      throw new GoneException(
        'Ushbu havola bekor qilingan / Эта ссылка была отозвана',
      );
    }
    if (link.expiresAt.getTime() <= Date.now()) {
      throw new GoneException(
        'Ushbu havola muddati tugagan / Срок действия ссылки истёк',
      );
    }
    if (link.passwordHash) {
      if (!password) {
        return { requiresPassword: true as const };
      }
      const match = await bcrypt.compare(password, link.passwordHash);
      if (!match) {
        throw new UnauthorizedException("Parol noto'g'ri / Неверный пароль");
      }
    }

    await this.prisma.reportShareLink.update({
      where: { id: link.id, tenantId: link.tenantId },
      data: {
        viewCount: { increment: 1 },
        lastViewedAt: new Date(),
      },
    });

    return {
      requiresPassword: false as const,
      expiresAt: link.expiresAt.toISOString(),
      summaryText: link.archive.summaryText,
      preparerNote: link.archive.preparerNote,
      submittedAt: link.archive.submittedAt.toISOString(),
      report: link.archive.payloadJson as unknown as ReportResult,
    };
  }

  async getSettings(tenantId: string): Promise<ReportsSettings> {
    const company = await this.prisma.company.findFirst({
      where: { id: tenantId },
      select: { settings: true },
    });
    const settings = readCompanySettings(company?.settings);
    return {
      showPoweredByFooter: settings.reports?.showPoweredByFooter ?? true,
      confidentialWatermark: settings.reports?.confidentialWatermark ?? false,
      defaultLocale: settings.reports?.defaultLocale ?? 'uz',
      executiveContacts: settings.reports?.executiveContacts ?? [],
    };
  }

  async updateSettings(
    tenantId: string,
    user: AuthenticatedUser,
    dto: UpdateReportsSettingsDto,
  ): Promise<ReportsSettings> {
    const company = await this.prisma.company.findFirst({
      where: { id: tenantId },
      select: { settings: true },
    });
    const current = (company?.settings as Record<string, unknown> | null) ?? {};
    const currentReports =
      (current.reports as ReportsSettings | undefined) ?? {};
    const nextReports: ReportsSettings = {
      ...currentReports,
      ...dto,
    };

    await this.prisma.company.update({
      where: { id: tenantId },
      data: {
        settings: asJson({
          ...current,
          reports: nextReports,
        }),
      },
    });

    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportSettings',
      entityId: tenantId,
      action: 'UPDATE',
      newValue: { ...nextReports },
    });

    return nextReports;
  }
}
