import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../../../common/auth/request-context';
import { PrismaService } from '../../../common/prisma';
import { asJson } from '../../../common/utils/json-column';
import { AuditService } from '../../audit/audit.service';
import { getReportDefinition } from '../definitions/report-definitions';
import type {
  CreateScheduleDto,
  ScheduleRecipientDto,
  UpdateScheduleDto,
} from '../dto/schedules.dto';
import { ReportsService } from '../reports.service';
import { EmailDeliveryAdapter } from './email-delivery.adapter';
import { TelegramDeliveryAdapter } from './telegram-delivery.adapter';

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Computes next run timestamp (08:00 Asia/Tashkent = 03:00 UTC).
 */
export function computeNextRunAt(cronRule: string, from = new Date()): Date {
  const shifted = new Date(from.getTime() + TASHKENT_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();

  if (cronRule === 'DAILY_08') {
    let candidate = Date.UTC(y, m, d, 8, 0, 0) - TASHKENT_OFFSET_MS;
    if (candidate <= from.getTime()) candidate += DAY_MS;
    return new Date(candidate);
  }
  if (cronRule === 'MONTHLY_1_08') {
    let candidate = Date.UTC(y, m, 1, 8, 0, 0) - TASHKENT_OFFSET_MS;
    if (candidate <= from.getTime()) {
      candidate = Date.UTC(y, m + 1, 1, 8, 0, 0) - TASHKENT_OFFSET_MS;
    }
    return new Date(candidate);
  }
  // WEEKLY_MON_08
  const dow = shifted.getUTCDay(); // 0=Sun..1=Mon..6=Sat
  const daysUntilMon = dow === 1 ? 0 : (8 - dow) % 7;
  let candidate =
    Date.UTC(y, m, d + daysUntilMon, 8, 0, 0) - TASHKENT_OFFSET_MS;
  if (candidate <= from.getTime()) candidate += 7 * DAY_MS;
  return new Date(candidate);
}

/**
 * Resolves the completed previous period relative to Asia/Tashkent date.
 */
export function resolveScheduledPeriod(
  periodRule: string,
  now = new Date(),
): { from: string; to: string } {
  const shifted = new Date(now.getTime() + TASHKENT_OFFSET_MS);
  const today = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ),
  );
  if (periodRule === 'PREV_DAY') {
    const prev = new Date(today.getTime() - DAY_MS);
    return { from: toIsoDate(prev), to: toIsoDate(prev) };
  }
  if (periodRule === 'PREV_WEEK') {
    const dow = today.getUTCDay();
    const diffToThisMonday = dow === 0 ? 6 : dow - 1;
    const prevMonday = new Date(
      today.getTime() - (diffToThisMonday + 7) * DAY_MS,
    );
    const prevSunday = new Date(prevMonday.getTime() + 6 * DAY_MS);
    return { from: toIsoDate(prevMonday), to: toIsoDate(prevSunday) };
  }
  // PREV_MONTH
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1),
  );
  const end = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0),
  );
  return { from: toIsoDate(start), to: toIsoDate(end) };
}

@Injectable()
export class ReportSchedulesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReportSchedulesService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
    private readonly telegram: TelegramDeliveryAdapter,
    private readonly email: EmailDeliveryAdapter,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (process.env.REPORTS_SCHEDULER_ENABLED === 'true') {
      this.timer = setInterval(() => {
        void this.tickDueSchedules();
      }, 60_000);
      this.logger.log('Report scheduler enabled (60s poll)');
    }
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getChannelsStatus() {
    return {
      telegramConfigured: this.telegram.isConfigured(),
      emailConfigured: this.email.isConfigured(),
      schedulerEnabled: process.env.REPORTS_SCHEDULER_ENABLED === 'true',
    };
  }

  async list(tenantId: string) {
    return this.prisma.reportSchedule.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(
    tenantId: string,
    user: AuthenticatedUser,
    dto: CreateScheduleDto,
  ) {
    const def = getReportDefinition(dto.reportCode);
    if (!def) {
      throw new NotFoundException(`Unknown report: ${dto.reportCode}`);
    }
    const nextRunAt = computeNextRunAt(dto.cronRule);
    const created = await this.prisma.reportSchedule.create({
      data: {
        tenantId,
        reportCode: dto.reportCode,
        cronRule: dto.cronRule,
        periodRule: dto.periodRule,
        format: dto.format,
        locale: dto.locale,
        recipients: asJson(dto.recipients),
        nextRunAt,
        createdById: user.id,
      },
    });
    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportSchedule',
      entityId: created.id,
      action: 'CREATE',
      newValue: {
        reportCode: dto.reportCode,
        cronRule: dto.cronRule,
        format: dto.format,
      },
    });
    return created;
  }

  async update(
    tenantId: string,
    user: AuthenticatedUser,
    id: string,
    dto: UpdateScheduleDto,
  ) {
    const existing = await this.prisma.reportSchedule.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException('Schedule not found');

    const nextCron = dto.cronRule ?? existing.cronRule;
    const updated = await this.prisma.reportSchedule.update({
      where: { id: existing.id, tenantId },
      data: {
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.cronRule ? { cronRule: dto.cronRule } : {}),
        ...(dto.periodRule ? { periodRule: dto.periodRule } : {}),
        ...(dto.format ? { format: dto.format } : {}),
        ...(dto.locale ? { locale: dto.locale } : {}),
        ...(dto.recipients ? { recipients: asJson(dto.recipients) } : {}),
        ...(dto.cronRule ? { nextRunAt: computeNextRunAt(nextCron) } : {}),
      },
    });
    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportSchedule',
      entityId: updated.id,
      action: 'UPDATE',
      newValue: { ...dto },
    });
    return updated;
  }

  async remove(tenantId: string, user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.reportSchedule.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException('Schedule not found');
    await this.prisma.reportSchedule.delete({
      where: { id: existing.id, tenantId },
    });
    await this.audit.logAction({
      tenantId,
      userId: user.id,
      entityType: 'ReportSchedule',
      entityId: existing.id,
      action: 'DELETE',
      newValue: { reportCode: existing.reportCode },
    });
    return { deleted: true, id: existing.id };
  }

  async runNow(tenantId: string, user: AuthenticatedUser, id: string) {
    const schedule = await this.prisma.reportSchedule.findFirst({
      where: { id, tenantId },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');
    return this.executeSchedule(schedule, user);
  }

  async tickDueSchedules() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const due = await this.prisma.reportSchedule.findMany({
        where: { isActive: true, nextRunAt: { lte: new Date() } },
        take: 20,
      });
      for (const sched of due) {
        const systemUser: AuthenticatedUser = {
          id: sched.createdById,
          tenantId: sched.tenantId,
          email: 'scheduler@tradeops.local',
          firstName: 'Tradeops',
          lastName: 'Scheduler',
          preferredLanguage: sched.locale,
          roles: ['company_admin'],
          permissions: ['reports:view', 'reports:create'],
          company: null,
        };
        await this.executeSchedule(sched, systemUser);
      }
    } finally {
      this.ticking = false;
    }
  }

  private async executeSchedule(
    schedule: {
      id: string;
      tenantId: string;
      reportCode: string;
      cronRule: string;
      periodRule: string;
      format: string;
      locale: 'uz' | 'ru';
      recipients: unknown;
    },
    actor: AuthenticatedUser,
  ) {
    const period = resolveScheduledPeriod(schedule.periodRule);
    const recipients = (schedule.recipients as ScheduleRecipientDto[]) ?? [];
    const format = schedule.format as 'PDF' | 'XLSX';

    try {
      const archived = await this.reports.submitToArchive(
        schedule.tenantId,
        actor,
        schedule.reportCode,
        {
          from: period.from,
          to: period.to,
          locale: schedule.locale,
          currencyMode: 'ALL_SEPARATED',
          submittedTo: recipients.map((r) => r.name).join(', ') || undefined,
        },
      );

      const exported = await this.reports.exportReport(
        schedule.tenantId,
        actor,
        schedule.reportCode,
        {
          from: period.from,
          to: period.to,
          locale: schedule.locale,
          currencyMode: 'ALL_SEPARATED',
          format,
        },
      );

      if (exported.mode === 'sync') {
        const caption = `${archived.title[schedule.locale]} (${period.from} – ${period.to})\n${archived.summaryText}`;
        for (const r of recipients) {
          if (r.channel === 'TELEGRAM') {
            await this.telegram.sendDocument({
              chatId: r.address,
              caption,
              attachment: {
                fileName: exported.fileName,
                mimeType: exported.mimeType,
                buffer: exported.buffer,
              },
            });
          } else if (r.channel === 'EMAIL') {
            await this.email.sendReport({
              to: r.address,
              subject: `${archived.title[schedule.locale]} — ${period.from} – ${period.to}`,
              text: caption,
              attachment: {
                fileName: exported.fileName,
                mimeType: exported.mimeType,
                buffer: exported.buffer,
              },
            });
          }
        }
      }

      const nextRunAt = computeNextRunAt(schedule.cronRule);
      await this.prisma.reportSchedule.update({
        where: { id: schedule.id, tenantId: schedule.tenantId },
        data: {
          lastRunAt: new Date(),
          lastStatus: 'OK',
          lastError: null,
          nextRunAt,
        },
      });
      return { status: 'OK' as const, archiveId: archived.id, nextRunAt };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Schedule ${schedule.id} failed: ${message}`);
      await this.prisma.reportSchedule.update({
        where: { id: schedule.id, tenantId: schedule.tenantId },
        data: {
          lastRunAt: new Date(),
          lastStatus: 'FAILED',
          lastError: message.slice(0, 500),
          nextRunAt: computeNextRunAt(schedule.cronRule),
        },
      });
      return { status: 'FAILED' as const, error: message };
    }
  }
}
