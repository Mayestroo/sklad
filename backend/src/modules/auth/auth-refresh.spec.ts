import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { JwtStrategy } from '../../common/guards/jwt.strategy';
import { AuthService } from './auth.service';

const config = new ConfigService({
  JWT_SECRET: 'access-secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
});
const jwt = new JwtService({ secret: 'access-secret' });

const user = (over: Record<string, unknown> = {}) => ({
  id: 'user-1',
  tenantId: 'tenant-1',
  email: 'a@b.uz',
  firstName: 'A',
  lastName: 'B',
  preferredLanguage: 'uz',
  isActive: true,
  company: { id: 'tenant-1', status: 'ACTIVE' },
  userRoles: [
    {
      role: {
        slug: 'seller',
        rolePermissions: [{ permission: { slug: 'sales:view' } }],
      },
    },
  ],
  ...over,
});

function setup(found = user()) {
  const prisma = { user: { findUnique: jest.fn().mockResolvedValue(found) } };
  const sessions = {
    rotate: jest.fn().mockResolvedValue({
      session: { id: 'session-1', userId: 'user-1', impersonatedBy: null },
      refreshToken: 'next-token',
    }),
    create: jest.fn().mockResolvedValue({
      session: { id: 'session-new', userId: 'user-1', impersonatedBy: null },
      refreshToken: 'first-token',
    }),
    revoke: jest.fn().mockResolvedValue(1),
    revokeByToken: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AuthService(
    prisma as never,
    jwt,
    config,
    { logAction: jest.fn() } as never,
    { send: jest.fn() },
    sessions as never,
  );
  return { service, sessions, prisma };
}

describe('AuthService refresh and logout', () => {
  it('rotates the refresh token and ties the access token to the session', async () => {
    const { service, sessions } = setup();
    const res = await service.refreshToken(
      { refreshToken: 'opaque' },
      { ipAddress: '1.2.3.4' },
    );
    expect(sessions.rotate).toHaveBeenCalledWith('opaque', {
      ipAddress: '1.2.3.4',
    });
    expect(res.refreshToken).toBe('next-token');
    const payload = jwt.verify<{
      sid: string;
      permissions: string[];
      isImpersonated?: boolean;
    }>(res.accessToken);
    expect(payload.sid).toBe('session-1');
    expect(payload.permissions).toEqual(['sales:view']);
    expect(payload.isImpersonated).toBeUndefined();
  });

  it('keeps an impersonation session an impersonation after a refresh', async () => {
    const { service, sessions } = setup();
    sessions.rotate.mockResolvedValueOnce({
      session: { id: 'session-2', userId: 'user-1', impersonatedBy: 'super-1' },
      refreshToken: 'next',
    });
    const res = await service.refreshToken({ refreshToken: 'opaque' });
    expect(jwt.verify(res.accessToken)).toMatchObject({
      isImpersonated: true,
      impersonatedBy: 'super-1',
      sid: 'session-2',
    });
  });

  it('turns a refresh token issued before sessions (a JWT) into a session, once verified', async () => {
    const { service, sessions } = setup();
    const legacy = jwt.sign(
      { sub: 'user-1', isImpersonated: true, impersonatedBy: 'super-1' },
      { secret: 'refresh-secret' },
    );
    const res = await service.refreshToken({ refreshToken: legacy });
    expect(sessions.rotate).not.toHaveBeenCalled();
    expect(sessions.create).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ impersonatedBy: 'super-1' }),
    );
    expect(res.refreshToken).toBe('first-token');

    const forged = jwt.sign({ sub: 'user-1' }, { secret: 'wrong' });
    await expect(
      service.refreshToken({ refreshToken: forged }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('ends the session of a deactivated or blocked user instead of refreshing', async () => {
    for (const found of [
      user({ isActive: false }),
      user({ company: { id: 'tenant-1', status: 'BLOCKED' } }),
      null,
    ]) {
      const { service, sessions } = setup(found as never);
      await expect(
        service.refreshToken({ refreshToken: 'opaque' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(sessions.revoke).toHaveBeenCalledWith(
        'user-1',
        'session-1',
        'USER_DEACTIVATED',
      );
    }
  });

  it('logout revokes the token’s session and always answers success', async () => {
    const { service, sessions } = setup();
    await expect(service.logout({ refreshToken: 'opaque' })).resolves.toEqual({
      success: true,
    });
    expect(sessions.revokeByToken).toHaveBeenCalledWith('opaque');
    await expect(service.logout({ refreshToken: 'a.b.c' })).resolves.toEqual({
      success: true,
    });
    expect(sessions.revokeByToken).toHaveBeenCalledTimes(1);
  });
});

describe('JwtStrategy session check', () => {
  function strategy(sessionRow: { id: string } | null) {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user()) },
      authSession: { findFirst: jest.fn().mockResolvedValue(sessionRow) },
    };
    return { s: new JwtStrategy(config, prisma as never), prisma };
  }
  const payload = {
    sub: 'user-1',
    email: 'a@b.uz',
    roles: [],
    permissions: [],
    locale: 'uz' as const,
  };

  it('accepts a token of a live session and exposes its id', async () => {
    const { s, prisma } = strategy({ id: 'session-1' });
    await expect(
      s.validate({ ...payload, sid: 'session-1' }),
    ).resolves.toMatchObject({ sessionId: 'session-1' });
    expect(prisma.authSession.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
    });
  });

  it('rejects a token whose session was revoked (logout signs the device out at once)', async () => {
    const { s } = strategy(null);
    await expect(s.validate({ ...payload, sid: 'session-1' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('still accepts tokens issued before sessions until they expire', async () => {
    const { s, prisma } = strategy(null);
    await expect(s.validate(payload)).resolves.toMatchObject({ id: 'user-1' });
    expect(prisma.authSession.findFirst).not.toHaveBeenCalled();
  });
});
