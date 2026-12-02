import { UnauthorizedException } from '@nestjs/common';
import type { AuthSession } from '@prisma/client';
import {
  AuthSessionsService,
  hashRefreshToken,
  nextExpiry,
  ROTATION_GRACE_MS,
  SESSION_IDLE_DAYS,
  SESSION_MAX_DAYS,
} from './auth-sessions.service';

const DAY = 24 * 60 * 60 * 1000;

type Where = Record<string, unknown>;

/** Tiny in-memory auth_sessions table supporting the filters the service uses. */
function fakePrisma() {
  const rows: AuthSession[] = [];
  let seq = 0;
  const matches = (row: AuthSession, where: Where): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (key === 'OR') return (cond as Where[]).some((w) => matches(row, w));
      const value = (row as unknown as Record<string, unknown>)[key];
      if (cond === null) return value === null;
      if (typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as { not?: unknown; gt?: Date; lt?: Date };
        if ('not' in c) return value !== c.not;
        if (c.gt) return value instanceof Date && value > c.gt;
        if (c.lt) return value instanceof Date && value < c.lt;
      }
      return value === cond;
    });
  const authSession = {
    create: jest.fn(({ data }: { data: Partial<AuthSession> }) => {
      const row = {
        id: `s-${++seq}`,
        previousTokenHash: null,
        rotatedAt: null,
        revokedAt: null,
        revokedReason: null,
        impersonatedBy: null,
        deviceName: null,
        userAgent: null,
        ipAddress: null,
        platform: 'unknown',
        ...data,
      } as AuthSession;
      rows.push(row);
      return Promise.resolve(row);
    }),
    findUnique: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.find((r) => matches(r, where)) ?? null),
    ),
    findFirst: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.find((r) => matches(r, where)) ?? null),
    ),
    findMany: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.filter((r) => matches(r, where))),
    ),
    updateMany: jest.fn(
      ({ where, data }: { where: Where; data: Partial<AuthSession> }) => {
        const hit = rows.filter((r) => matches(r, where));
        hit.forEach((r) => Object.assign(r, data));
        return Promise.resolve({ count: hit.length });
      },
    ),
    deleteMany: jest.fn(({ where }: { where: Where }) => {
      const keep = rows.filter((r) => !matches(r, where));
      const count = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return Promise.resolve({ count });
    }),
  };
  return { prisma: { authSession }, rows };
}

describe('AuthSessionsService', () => {
  const t0 = new Date('2026-12-02T08:00:00Z');
  const at = (ms: number) => new Date(t0.getTime() + ms);

  function setup() {
    const { prisma, rows } = fakePrisma();
    return { service: new AuthSessionsService(prisma as never), rows, prisma };
  }

  it('stores only the hash of an opaque refresh token and records the device', async () => {
    const { service, rows } = setup();
    const { session, refreshToken } = await service.create(
      'user-1',
      { platform: 'ios', deviceName: '  iPhone 16  ', ipAddress: '10.0.0.1' },
      t0,
    );
    expect(refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rows[0].tokenHash).toBe(hashRefreshToken(refreshToken));
    expect(JSON.stringify(rows[0])).not.toContain(refreshToken);
    expect(session).toMatchObject({
      platform: 'ios',
      deviceName: 'iPhone 16',
      userId: 'user-1',
    });
    expect(session.expiresAt).toEqual(at(SESSION_IDLE_DAYS * DAY));
  });

  it('rotates: the new token works, the old one is kept for the grace window only', async () => {
    const { service, rows } = setup();
    const first = await service.create('user-1', {}, t0);
    const second = await service.rotate(first.refreshToken, {}, at(1000));
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(rows[0].tokenHash).toBe(hashRefreshToken(second.refreshToken));
    expect(rows[0].previousTokenHash).toBe(
      hashRefreshToken(first.refreshToken),
    );

    const third = await service.rotate(second.refreshToken, {}, at(2000));
    expect(rows[0].tokenHash).toBe(hashRefreshToken(third.refreshToken));
    expect(rows[0].revokedAt).toBeNull();
  });

  it('accepts the replaced token within the grace window (response lost on the network)', async () => {
    const { service, rows } = setup();
    const first = await service.create('user-1', {}, t0);
    await service.rotate(first.refreshToken, {}, at(1000));
    const retry = await service.rotate(
      first.refreshToken,
      {},
      at(1000 + ROTATION_GRACE_MS - 1),
    );
    expect(rows[0].tokenHash).toBe(hashRefreshToken(retry.refreshToken));
    expect(rows[0].revokedAt).toBeNull();
  });

  it('revokes the session when a replaced token comes back after the grace window', async () => {
    const { service, rows } = setup();
    const first = await service.create('user-1', {}, t0);
    const second = await service.rotate(first.refreshToken, {}, at(1000));
    await expect(
      service.rotate(first.refreshToken, {}, at(1000 + ROTATION_GRACE_MS + 1)),
    ).rejects.toThrow(UnauthorizedException);
    expect(rows[0].revokedReason).toBe('REFRESH_TOKEN_REUSE');
    // The thief and the owner are both out.
    await expect(
      service.rotate(second.refreshToken, {}, at(2 * ROTATION_GRACE_MS)),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refuses unknown, revoked and expired tokens', async () => {
    const { service } = setup();
    await expect(service.rotate('nope', {}, t0)).rejects.toThrow(
      UnauthorizedException,
    );

    const a = await service.create('user-1', {}, t0);
    await service.revokeByToken(a.refreshToken, at(1));
    await expect(service.rotate(a.refreshToken, {}, at(2))).rejects.toThrow(
      UnauthorizedException,
    );

    const b = await service.create('user-1', {}, t0);
    await expect(
      service.rotate(b.refreshToken, {}, at(SESSION_IDLE_DAYS * DAY + 1)),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('slides the expiry on refresh but never past the absolute lifetime', () => {
    expect(nextExpiry(t0, at(10 * DAY))).toEqual(
      at((10 + SESSION_IDLE_DAYS) * DAY),
    );
    expect(nextExpiry(t0, at((SESSION_MAX_DAYS - 5) * DAY))).toEqual(
      at(SESSION_MAX_DAYS * DAY),
    );
  });

  it('revokes one session of its owner only, or all but the current one', async () => {
    const { service, rows } = setup();
    const mine1 = await service.create('user-1', {}, t0);
    const mine2 = await service.create('user-1', {}, t0);
    const other = await service.create('user-2', {}, t0);

    expect(
      await service.revoke(
        'user-1',
        other.session.id,
        'REVOKED_BY_USER',
        at(1),
      ),
    ).toBe(0);
    expect(
      await service.revokeAll(
        'user-1',
        'REVOKED_BY_USER',
        mine1.session.id,
        at(1),
      ),
    ).toBe(1);
    expect(rows.find((r) => r.id === mine2.session.id)?.revokedReason).toBe(
      'REVOKED_BY_USER',
    );
    expect(rows.find((r) => r.id === mine1.session.id)?.revokedAt).toBeNull();
    expect(rows.find((r) => r.id === other.session.id)?.revokedAt).toBeNull();

    expect(await service.isLive(mine1.session.id, 'user-1', at(2))).toBe(true);
    expect(await service.isLive(mine2.session.id, 'user-1', at(2))).toBe(false);
    expect(await service.isLive(mine1.session.id, 'user-2', at(2))).toBe(false);
  });

  it('prunes long-dead rows of the user on the next sign-in', async () => {
    const { service, rows } = setup();
    const old = await service.create('user-1', {}, t0);
    await service.revokeByToken(old.refreshToken, t0);
    await service.create('user-1', {}, at(31 * DAY));
    expect(rows.map((r) => r.id)).not.toContain(old.session.id);
  });
});
