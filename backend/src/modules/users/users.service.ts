import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma';
import { AuditService } from '../audit/audit.service';
import { AuthSessionsService } from '../auth/auth-sessions.service';
import { CreateUserDto, UpdateUserDto } from './dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sessions: AuthSessionsService,
  ) {}

  /** Signed-in devices of a staff member of this tenant. */
  async listSessions(tenantId: string, userId: string) {
    await this.requireTenantUser(tenantId, userId);
    return this.sessions.listActive(userId);
  }

  /** Signs a staff member out of every device (lost phone, left the company). */
  async revokeSessions(tenantId: string, userId: string, actorUserId: string) {
    await this.requireTenantUser(tenantId, userId);
    const revoked = await this.sessions.revokeAll(userId, 'REVOKED_BY_ADMIN');
    await this.auditService.logAction({
      tenantId,
      userId: actorUserId,
      entityType: 'User',
      entityId: userId,
      action: 'UPDATE',
      newValue: { sessionsRevoked: revoked },
    });
    return { revoked };
  }

  private async requireTenantUser(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');
  }

  /**
   * Create staff user within tenant
   */
  async createUser(tenantId: string, dto: CreateUserDto, actorUserId: string) {
    const existing = await this.prisma.user.findFirst({
      where: { tenantId, email: dto.email },
    });

    if (existing) {
      throw new ConflictException(
        'User with this email already exists in company',
      );
    }

    // Resolve Role by slug
    const role = await this.prisma.role.findFirst({
      where: {
        slug: dto.roleSlug,
        OR: [{ tenantId }, { tenantId: null }],
      },
    });

    if (!role) {
      throw new BadRequestException(`Role '${dto.roleSlug}' not found`);
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        tenantId,
        email: dto.email,
        passwordHash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        preferredLanguage: dto.preferredLanguage || 'uz',
        isActive: true,
        userRoles: {
          create: {
            roleId: role.id,
          },
        },
      },
      include: {
        userRoles: {
          include: { role: true },
        },
      },
    });

    // Log Audit event
    await this.auditService.logAction({
      tenantId,
      userId: actorUserId,
      entityType: 'User',
      entityId: user.id,
      action: 'CREATE',
      newValue: { email: user.email, role: dto.roleSlug },
    });

    return this.sanitizeUser(user);
  }

  /**
   * List all users for a tenant
   */
  async findAllByTenant(tenantId: string) {
    const users = await this.prisma.user.findMany({
      where: { tenantId },
      include: {
        userRoles: {
          include: { role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map((u) => this.sanitizeUser(u));
  }

  /**
   * Find user by ID within tenant
   */
  async findById(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      include: {
        userRoles: {
          include: { role: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.sanitizeUser(user);
  }

  /**
   * Update staff user role/status
   */
  async updateUser(
    tenantId: string,
    userId: string,
    dto: UpdateUserDto,
    actorUserId: string,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      include: { userRoles: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updateData: Prisma.UserUpdateInput = {};
    if (dto.firstName) updateData.firstName = dto.firstName;
    if (dto.lastName) updateData.lastName = dto.lastName;
    if (dto.preferredLanguage)
      updateData.preferredLanguage = dto.preferredLanguage;
    if (typeof dto.isActive === 'boolean') updateData.isActive = dto.isActive;

    // Role update
    if (dto.roleSlug) {
      const newRole = await this.prisma.role.findFirst({
        where: {
          slug: dto.roleSlug,
          OR: [{ tenantId }, { tenantId: null }],
        },
      });

      if (!newRole) {
        throw new BadRequestException(`Role '${dto.roleSlug}' not found`);
      }

      // Remove existing role assignments and re-assign
      await this.prisma.userRole.deleteMany({
        where: { user: { tenantId }, userId },
      });

      await this.prisma.userRole.create({
        data: {
          userId,
          roleId: newRole.id,
        },
      });
    }

    const updatedUser = await this.prisma.user.update({
      where: { tenantId, id: userId },
      data: updateData,
      include: {
        userRoles: {
          include: { role: true },
        },
      },
    });

    // A deactivated user is signed out of every device at once.
    if (dto.isActive === false) {
      await this.sessions.revokeAll(userId, 'USER_DEACTIVATED');
    }

    await this.auditService.logAction({
      tenantId,
      userId: actorUserId,
      entityType: 'User',
      entityId: userId,
      action: 'UPDATE',
      oldValue: { isActive: user.isActive },
      newValue: updateData,
    });

    return this.sanitizeUser(updatedUser);
  }

  /**
   * List all available roles
   */
  async getRoles(tenantId: string) {
    return this.prisma.role.findMany({
      where: {
        OR: [{ tenantId }, { tenantId: null }],
      },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    });
  }

  /**
   * Delete staff user
   */
  async deleteUser(tenantId: string, userId: string, actorUserId: string) {
    if (userId === actorUserId) {
      throw new BadRequestException(
        "O'z akkauntingizni o'chira olmaysiz / Cannot delete your own user account",
      );
    }

    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      include: {
        userRoles: {
          include: { role: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Protect last owner
    const isOwner = user.userRoles?.some(
      (ur) => ur.role?.slug === 'owner' || ur.role?.slug === 'company_admin',
    );
    if (isOwner) {
      const otherOwners = await this.prisma.userRole.count({
        where: {
          role: { slug: { in: ['owner', 'company_admin'] } },
          user: { tenantId, id: { not: userId } },
        },
      });
      if (otherOwners === 0) {
        throw new BadRequestException(
          'Kompaniyada kamida bitta admin/egasi qolishi shart / Cannot delete the sole administrator',
        );
      }
    }

    // Delete role assignments first
    await this.prisma.userRole.deleteMany({
      where: { user: { tenantId }, userId },
    });

    try {
      await this.prisma.user.delete({
        where: { tenantId, id: userId },
      });
    } catch {
      // If historical documents link to this user, deactivate instead of crashing
      await this.prisma.user.update({
        where: { tenantId, id: userId },
        data: { isActive: false },
      });
      await this.sessions.revokeAll(userId, 'USER_DEACTIVATED');

      return {
        success: true,
        action: 'DEACTIVATED',
        message:
          'Foydalanuvchi orqali tizimda arxiv hujjatlari mavjudligi sababli u faolsizlantirildi (deactivated).',
      };
    }

    await this.auditService.logAction({
      tenantId,
      userId: actorUserId,
      entityType: 'User',
      entityId: userId,
      action: 'DELETE',
      oldValue: {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      newValue: null,
    });

    return {
      success: true,
      action: 'DELETED',
      message: "Foydalanuvchi muvaffaqiyatli o'chirildi.",
    };
  }

  private sanitizeUser<
    T extends {
      passwordHash: string;
      userRoles?: { role: { slug: string } }[];
    },
  >(user: T) {
    const { passwordHash, ...sanitized } = user;
    return {
      ...sanitized,
      roles: user.userRoles?.map((ur) => ur.role.slug) || [],
    };
  }
}
