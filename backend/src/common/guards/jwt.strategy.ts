import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma';
import type { JwtPayload } from '../../../../shared/types';
import type { AuthenticatedUser } from '../auth/request-context';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        company: true,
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

    if (
      !user ||
      !user.isActive ||
      (user.company && user.company.status === 'BLOCKED')
    ) {
      throw new UnauthorizedException('User account is inactive or blocked');
    }

    // A token tied to a session dies with it (logout, revoked device).
    // Tokens issued before sessions carry no sid and simply expire.
    if (payload.sid) {
      const session = await this.prisma.authSession.findFirst({
        where: {
          id: payload.sid,
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!session) throw new UnauthorizedException('Session has ended');
    }

    const roleSlugs = user.userRoles.map((ur) => ur.role.slug);
    const permissionSlugs = new Set<string>();

    user.userRoles.forEach((ur) => {
      ur.role.rolePermissions.forEach((rp) => {
        permissionSlugs.add(rp.permission.slug);
      });
    });

    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      preferredLanguage: user.preferredLanguage,
      roles: roleSlugs,
      permissions: Array.from(permissionSlugs),
      company: user.company,
      ...(payload.sid ? { sessionId: payload.sid } : {}),
    };
  }
}
