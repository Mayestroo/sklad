import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  NotImplementedException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma';
import {
  GlobalMetrics,
  TenantCompanySummary,
  CreatedTenantSummary,
  BackupMetadata,
  BACKUPS_MANAGED_BY_NEON_MESSAGE,
  toTranslatableField,
} from '../../../../shared/types';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { CreateTenantDto } from './dto/super-admin.dto';
import { AuthSessionsService } from '../auth/auth-sessions.service';
import { TRIAL_PERIOD_DAYS } from '../../../../shared/constants';
import {
  DEFAULT_TENANT_PLAN,
  SUBSCRIPTION_PERIOD_DAYS,
  findPricingPlan,
} from '../../../../shared/constants/billing';
import type {
  PricingPlan,
  SubscriptionPlan,
} from '../../../../shared/types/billing';

function pricingPlanOrThrow(plan: SubscriptionPlan): PricingPlan {
  const pricing = findPricingPlan(plan);
  if (!pricing) {
    throw new BadRequestException(`Unknown subscription plan: ${plan}`);
  }
  return pricing;
}

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly sessions: AuthSessionsService,
  ) {}

  async impersonateTenant(superAdminUserId: string, companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });
    if (!company) {
      throw new NotFoundException('Company not found');
    }

    const users = await this.prisma.user.findMany({
      where: { tenantId: companyId, isActive: true },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
      },
    });

    if (!users || users.length === 0) {
      throw new NotFoundException(
        'No active administrator found for this tenant',
      );
    }

    const adminUser =
      users.find((u) =>
        u.userRoles.some((ur) => ur.role.slug === 'company_admin'),
      ) || users[0];

    const roleSlugs = adminUser.userRoles.map((ur) => ur.role.slug);
    const permissionSlugs = new Set<string>();

    adminUser.userRoles.forEach((ur) => {
      ur.role.rolePermissions.forEach((rp) => {
        permissionSlugs.add(rp.permission.slug);
      });
    });

    const payload = {
      sub: adminUser.id,
      tenantId: company.id,
      email: adminUser.email,
      roles: roleSlugs,
      permissions: Array.from(permissionSlugs),
      locale: adminUser.preferredLanguage || 'uz',
      isImpersonated: true,
      impersonatedBy: superAdminUserId,
    };

    const jwtExpiration = this.configService.get<string>(
      'JWT_EXPIRATION',
      '1d',
    );
    // Its own session, marked with the super-admin, so it can be revoked and
    // stays an impersonation after a refresh.
    const { session, refreshToken } = await this.sessions.create(adminUser.id, {
      platform: 'web',
      impersonatedBy: superAdminUserId,
    });
    const accessToken = this.jwtService.sign(
      { ...payload, sid: session.id },
      { expiresIn: jwtExpiration as JwtSignOptions['expiresIn'] },
    );

    await this.prisma.auditLog.create({
      data: {
        tenantId: company.id,
        userId: superAdminUserId,
        entityType: 'Company',
        entityId: company.id,
        action: 'LOGIN',
        newValue: { impersonated: true, targetUserId: adminUser.id },
      },
    });

    return {
      user: {
        id: adminUser.id,
        tenantId: company.id,
        email: adminUser.email,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        preferredLanguage: adminUser.preferredLanguage,
        roles: roleSlugs,
        permissions: Array.from(permissionSlugs),
      },
      company: {
        id: company.id,
        name: company.name,
        slug: company.slug,
        status: company.status,
        defaultLanguage: company.defaultLanguage,
      },
      tokens: {
        accessToken,
        refreshToken,
        expiresIn: 86400,
      },
      isImpersonated: true,
      impersonatedBy: superAdminUserId,
    };
  }

  async createTenant(dto: CreateTenantDto): Promise<CreatedTenantSummary> {
    const cleanSlug = dto.slug.trim().toLowerCase();
    const cleanEmail = dto.adminEmail.trim().toLowerCase();

    // 1. Check existing company slug
    const existingCompany = await this.prisma.company.findUnique({
      where: { slug: cleanSlug },
    });
    if (existingCompany) {
      throw new ConflictException('Company with this slug already exists');
    }

    // 2. Check existing admin email
    const existingUser = await this.prisma.user.findFirst({
      where: { email: cleanEmail },
    });
    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    // 3. Find system role "company_admin"
    const companyAdminRole = await this.prisma.role.findFirst({
      where: { slug: 'company_admin', tenantId: null },
    });
    if (!companyAdminRole) {
      throw new BadRequestException('System role company_admin not found.');
    }

    // No shared default password: when the operator leaves it empty, generate
    // a random one and hand it back exactly once.
    const password = dto.adminPassword
      ? dto.adminPassword
      : generateAdminPassword();
    const generatedAdminPassword = dto.adminPassword ? undefined : password;
    const passwordHash = await bcrypt.hash(password, 10);

    const trialDays = dto.trialDays ?? TRIAL_PERIOD_DAYS;
    const trialEndsAt = new Date();
    trialEndsAt.setDate(trialEndsAt.getDate() + trialDays);

    const plan = dto.plan ?? DEFAULT_TENANT_PLAN;
    const planPrice = pricingPlanOrThrow(plan);

    const company = await this.prisma.$transaction(async (tx) => {
      const newCompany = await tx.company.create({
        data: {
          name:
            typeof dto.name === 'string'
              ? { uz: dto.name, ru: dto.name }
              : dto.name,
          slug: cleanSlug,
          status: 'ACTIVE',
          trialEndsAt,
        },
      });

      const user = await tx.user.create({
        data: {
          tenantId: newCompany.id,
          email: cleanEmail,
          passwordHash,
          firstName: dto.adminFirstName,
          lastName: dto.adminLastName,
          preferredLanguage: 'uz',
          isActive: true,
        },
      });

      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: companyAdminRole.id,
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: newCompany.id,
          name: { uz: 'Bosh filial', ru: 'Главный филиал' },
          isMain: true,
        },
      });

      await tx.warehouse.create({
        data: {
          tenantId: newCompany.id,
          branchId: branch.id,
          name: { uz: 'Asosiy omborxona', ru: 'Основной склад' },
        },
      });

      const subEndDate = new Date();
      subEndDate.setDate(subEndDate.getDate() + SUBSCRIPTION_PERIOD_DAYS);
      await tx.subscription.create({
        data: {
          tenantId: newCompany.id,
          plan,
          status: 'ACTIVE',
          amount: planPrice.priceMonthly,
          currency: planPrice.currency,
          startDate: new Date(),
          endDate: subEndDate,
          nextBillingAt: subEndDate,
        },
      });

      return newCompany;
    });

    return {
      id: company.id,
      name: toTranslatableField(company.name, 'company.name'),
      slug: company.slug,
      status: company.status,
      plan,
      userCount: 1,
      createdAt: company.createdAt.toISOString(),
      trialEndsAt: company.trialEndsAt
        ? company.trialEndsAt.toISOString()
        : null,
      ...(generatedAdminPassword ? { generatedAdminPassword } : {}),
    };
  }

  async getGlobalMetrics(): Promise<GlobalMetrics> {
    const [companies, subscriptions, totalUsersCount] = await Promise.all([
      this.prisma.company.findMany(),
      this.prisma.subscription.findMany({
        where: { status: 'ACTIVE' },
      }),
      this.prisma.user.count(),
    ]);

    // ADR 0023: subscription amounts are kept apart per currency, never summed.
    const mrr = new Map<string, number>();
    for (const sub of subscriptions) {
      mrr.set(sub.currency, (mrr.get(sub.currency) ?? 0) + Number(sub.amount));
    }
    const mrrByCurrency = [...mrr].map(([currency, amount]) => ({
      currency,
      amount: Math.round(amount * 100) / 100,
    }));

    const activeTenantsCount = companies.filter(
      (c) => c.status === 'ACTIVE',
    ).length;
    const trialTenantsCount = companies.filter(
      (c) => c.status === 'TRIAL',
    ).length;

    return {
      mrrByCurrency,
      activeTenantsCount,
      trialTenantsCount,
      totalUsersCount,
    };
  }

  async getAllTenants(): Promise<TenantCompanySummary[]> {
    const companies = await this.prisma.company.findMany({
      include: {
        users: { select: { id: true } },
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });

    return companies.map((c) => {
      const activeSub = c.subscriptions[0];
      return {
        id: c.id,
        name: toTranslatableField(c.name, 'company.name'),
        slug: c.slug,
        status: c.status,
        plan: activeSub ? activeSub.plan : 'STARTER',
        userCount: c.users.length,
        createdAt: c.createdAt.toISOString(),
        trialEndsAt: c.trialEndsAt ? c.trialEndsAt.toISOString() : null,
      };
    });
  }

  async updateTenant(
    companyId: string,
    status?: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'BLOCKED',
    plan?: SubscriptionPlan,
  ) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });

    if (!company) {
      throw new NotFoundException('Company not found');
    }

    if (status) {
      await this.prisma.company.update({
        where: { id: companyId },
        data: { status },
      });
    }

    if (plan) {
      const pricing = pricingPlanOrThrow(plan);
      const existingSub = await this.prisma.subscription.findFirst({
        where: { tenantId: companyId },
        orderBy: { createdAt: 'desc' },
      });

      if (existingSub) {
        await this.prisma.subscription.update({
          where: { id: existingSub.id },
          data: {
            plan,
            amount: pricing.priceMonthly,
            currency: pricing.currency,
          },
        });
      } else {
        const endDate = new Date();
        endDate.setDate(endDate.getDate() + SUBSCRIPTION_PERIOD_DAYS);
        await this.prisma.subscription.create({
          data: {
            tenantId: companyId,
            plan,
            status: 'ACTIVE',
            amount: pricing.priceMonthly,
            currency: pricing.currency,
            startDate: new Date(),
            endDate,
            nextBillingAt: endDate,
          },
        });
      }
    }

    return this.prisma.company.findUnique({
      where: { id: companyId },
      include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
  }

  async createAnnouncement(
    title: { uz: string; ru: string },
    message: { uz: string; ru: string },
  ) {
    return this.prisma.systemAnnouncement.create({
      data: {
        title,
        message,
        isActive: true,
      },
    });
  }

  async getAnnouncements() {
    return this.prisma.systemAnnouncement.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSupportTickets() {
    return this.prisma.supportTicket.findMany({
      include: {
        company: true,
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        messages: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async replyTicket(ticketId: string, messageText: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
    });

    if (!ticket) {
      throw new NotFoundException('Support ticket not found');
    }

    const msg = await this.prisma.ticketMessage.create({
      data: {
        ticketId,
        senderName: 'SaaS Administrator',
        isFromAdmin: true,
        message: messageText,
      },
    });

    await this.prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status: 'RESOLVED' },
    });

    return msg;
  }

  /**
   * Backups come from Neon (point-in-time restore, branch snapshots), not from
   * the application. Answer 501 instead of pretending a dump was taken.
   */
  triggerBackup(locale: string): never {
    const message =
      locale === 'ru'
        ? BACKUPS_MANAGED_BY_NEON_MESSAGE.ru
        : BACKUPS_MANAGED_BY_NEON_MESSAGE.uz;
    throw new NotImplementedException(message);
  }

  /** The application keeps no backup files, so there is nothing to list. */
  getBackupHistory(): BackupMetadata[] {
    return [];
  }

  async getAuditLogs(tenantId?: string) {
    return this.prisma.auditLog.findMany({
      where: tenantId ? { tenantId } : {},
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}

/** 18 URL-safe random characters (~108 bits of entropy). */
function generateAdminPassword(): string {
  return randomBytes(18).toString('base64url').slice(0, 18);
}
