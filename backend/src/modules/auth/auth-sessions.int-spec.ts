import { useTestDatabase } from '../../../test/use-test-database';
useTestDatabase();

import { randomUUID } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthSessionsService,
  ROTATION_GRACE_MS,
} from './auth-sessions.service';

jest.setTimeout(60000);

/** Per-device sessions against real Postgres: unique hashes, conditional rotation, cascade. */
describe('auth sessions (real database)', () => {
  const prisma = new PrismaService();
  const sessions = new AuthSessionsService(prisma);
  let userId: string;

  beforeAll(async () => {
    const company = await prisma.company.create({
      data: { name: { uz: 'S', ru: 'S' }, slug: `s-${randomUUID()}` },
    });
    userId = (
      await prisma.user.create({
        data: {
          tenantId: company.id,
          email: `${randomUUID()}@test.uz`,
          passwordHash: 'x',
          firstName: 'A',
          lastName: 'B',
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('rotates, honours the grace window, and revokes on late reuse', async () => {
    const t0 = new Date();
    const first = await sessions.create(
      userId,
      { platform: 'android', deviceName: 'Pixel' },
      t0,
    );
    const second = await sessions.rotate(
      first.refreshToken,
      {},
      new Date(t0.getTime() + 1000),
    );
    // Lost response: the old token once more, within the window.
    const third = await sessions.rotate(
      first.refreshToken,
      {},
      new Date(t0.getTime() + 2000),
    );
    expect(third.refreshToken).not.toBe(second.refreshToken);
    // The token from the lost response is now neither current nor previous.
    await expect(
      sessions.rotate(second.refreshToken, {}, new Date(t0.getTime() + 3000)),
    ).rejects.toThrow(UnauthorizedException);

    const row = await prisma.authSession.findUniqueOrThrow({
      where: { id: first.session.id },
    });
    expect(row.revokedAt).toBeNull();

    await expect(
      sessions.rotate(
        first.refreshToken,
        {},
        new Date(t0.getTime() + 2000 + ROTATION_GRACE_MS + 1),
      ),
    ).rejects.toThrow(UnauthorizedException);
    const revoked = await prisma.authSession.findUniqueOrThrow({
      where: { id: first.session.id },
    });
    expect(revoked.revokedReason).toBe('REFRESH_TOKEN_REUSE');
    expect(await sessions.isLive(first.session.id, userId)).toBe(false);
  });

  it('lets only one of two concurrent refreshes of the same token rotate it', async () => {
    const { refreshToken, session } = await sessions.create(userId, {});
    const results = await Promise.allSettled([
      sessions.rotate(refreshToken, {}),
      sessions.rotate(refreshToken, {}),
    ]);
    // Both succeed (the loser takes the grace path) and the session stays live.
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await sessions.isLive(session.id, userId)).toBe(true);
  });

  it('lists live sessions without hashes, and logout revokes', async () => {
    const { refreshToken, session } = await sessions.create(userId, {
      platform: 'ios',
    });
    const list = await sessions.listActive(userId);
    const mine = list.find((s) => s.id === session.id);
    expect(mine).toMatchObject({ platform: 'ios' });
    expect(mine).not.toHaveProperty('tokenHash');

    await sessions.revokeByToken(refreshToken);
    expect(await sessions.isLive(session.id, userId)).toBe(false);
  });

  it('deletes the sessions of a deleted user', async () => {
    const other = await prisma.user.create({
      data: {
        email: `${randomUUID()}@test.uz`,
        passwordHash: 'x',
        firstName: 'C',
        lastName: 'D',
      },
    });
    const { session } = await sessions.create(other.id, {});
    await prisma.user.delete({ where: { id: other.id } });
    expect(
      await prisma.authSession.findUnique({ where: { id: session.id } }),
    ).toBeNull();
  });
});
