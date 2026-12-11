import { Injectable, Logger } from '@nestjs/common';
import { asJson } from '../../common/utils/json-column';
import { PrismaService } from '../../common/prisma';
import { AuditAction } from '@prisma/client';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async logAction(params: {
    tenantId: string;
    userId?: string;
    entityType: string;
    entityId: string;
    action: AuditAction;
    oldValue?: object | null;
    newValue?: object | null;
    ipAddress?: string;
  }) {
    try {
      return await this.prisma.auditLog.create({
        data: {
          tenantId: params.tenantId,
          userId: params.userId,
          entityType: params.entityType,
          entityId: params.entityId,
          action: params.action,
          oldValue: params.oldValue ? asJson(params.oldValue) : undefined,
          newValue: params.newValue ? asJson(params.newValue) : undefined,
          ipAddress: params.ipAddress,
        },
      });
    } catch (error) {
      // Don't crash main request if audit log write fails
      this.logger.error(
        `Audit log not written: ${params.action} ${params.entityType} ${params.entityId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async findByTenant(tenantId: string, limit = 50) {
    return this.prisma.auditLog.findMany({
      where: { tenantId },
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
