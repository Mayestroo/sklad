import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import type { AuthSession } from '@prisma/client';
import { PrismaService } from '../../common/prisma';

/** A refresh extends the session by this much (sliding expiry). */
export const SESSION_IDLE_DAYS = 30;
/** No session lives longer than this from sign-in, however often it refreshes. */
export const SESSION_MAX_DAYS = 90;
/**
 * The token a refresh just replaced is still accepted this long, so a phone
 * that lost the response on a bad network is not signed out. Presented later,
 * it means the token was copied: that session is revoked.
 */
export const ROTATION_GRACE_MS = 60_000;
/** Revoked or expired rows are deleted after this many days. */
const PRUNE_AFTER_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type SessionPlatform = 'web' | 'ios' | 'android' | 'unknown';

export interface SessionMeta {
  platform?: SessionPlatform;
  deviceName?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  impersonatedBy?: string | null;
}

export type RevokeReason =
  | 'LOGOUT'
  | 'REVOKED_BY_USER'
  | 'REVOKED_BY_ADMIN'
  | 'USER_DEACTIVATED'
  | 'REFRESH_TOKEN_REUSE';

/** What a client may see about a session (never the token hash). */
export const PUBLIC_SESSION_FIELDS = {
  id: true,
  platform: true,
  deviceName: true,
  userAgent: true,
  ipAddress: true,
  impersonatedBy: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
} as const;

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

function clip(value: string | null | undefined, max: number): string | null {
  const v = value?.trim();
  return v ? v.slice(0, max) : null;
}

/** Sliding expiry, capped by the absolute lifetime from sign-in. */
export function nextExpiry(createdAt: Date, now: Date): Date {
  const idle = now.getTime() + SESSION_IDLE_DAYS * DAY_MS;
  const max = createdAt.getTime() + SESSION_MAX_DAYS * DAY_MS;
  return new Date(Math.min(idle, max));
}

/**
 * Per-device sign-in sessions with rotating, opaque refresh tokens.
 * Only SHA-256 hashes are stored, so a database leak gives no usable token.
 */
@Injectable()
export class AuthSessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    meta: SessionMeta,
    now = new Date(),
  ): Promise<{ session: AuthSession; refreshToken: string }> {
    // Old rows of this user are cleaned up on the way.
    const pruneBefore = new Date(now.getTime() - PRUNE_AFTER_DAYS * DAY_MS);
    await this.prisma.authSession.deleteMany({
      where: {
        userId,
        OR: [
          { revokedAt: { lt: pruneBefore } },
          { expiresAt: { lt: pruneBefore } },
        ],
      },
    });

    const refreshToken = newRefreshToken();
    const session = await this.prisma.authSession.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(refreshToken),
        platform: meta.platform ?? 'unknown',
        deviceName: clip(meta.deviceName, 80),
        userAgent: clip(meta.userAgent, 300),
        ipAddress: clip(meta.ipAddress, 64),
        impersonatedBy: meta.impersonatedBy ?? null,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: nextExpiry(now, now),
      },
    });
    return { session, refreshToken };
  }

  /**
   * Exchanges a refresh token for a new one. The swap is conditional on the
   * stored hash, so two concurrent refreshes cannot both win.
   */
  async rotate(
    refreshToken: string,
    meta: Pick<SessionMeta, 'ipAddress' | 'userAgent'>,
    now = new Date(),
  ): Promise<{ session: AuthSession; refreshToken: string }> {
    const hash = hashRefreshToken(refreshToken);
    const isLive = (s: AuthSession) => !s.revokedAt && s.expiresAt > now;

    const current = await this.prisma.authSession.findUnique({
      where: { tokenHash: hash },
    });
    if (current) {
      if (!isLive(current)) throw this.invalid();
      const rotated = await this.swap(
        current,
        { tokenHash: hash },
        hash,
        meta,
        now,
      );
      if (rotated) return rotated;
      // Lost a race with a concurrent refresh of the same token: grace path below.
    }

    const previous = await this.prisma.authSession.findUnique({
      where: { previousTokenHash: hash },
    });
    if (!previous || !isLive(previous)) throw this.invalid();

    const withinGrace =
      previous.rotatedAt !== null &&
      now.getTime() - previous.rotatedAt.getTime() <= ROTATION_GRACE_MS;
    if (!withinGrace) {
      await this.revoke(
        previous.userId,
        previous.id,
        'REFRESH_TOKEN_REUSE',
        now,
      );
      throw this.invalid();
    }
    // Keep previousTokenHash: the client still holds that one.
    const rotated = await this.swap(
      previous,
      { previousTokenHash: hash },
      hash,
      meta,
      now,
    );
    if (!rotated) throw this.invalid();
    return rotated;
  }

  private async swap(
    session: AuthSession,
    match: { tokenHash: string } | { previousTokenHash: string },
    presentedHash: string,
    meta: Pick<SessionMeta, 'ipAddress' | 'userAgent'>,
    now: Date,
  ): Promise<{ session: AuthSession; refreshToken: string } | null> {
    const refreshToken = newRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const previousTokenHash =
      'tokenHash' in match ? presentedHash : session.previousTokenHash;
    const { count } = await this.prisma.authSession.updateMany({
      where: { id: session.id, revokedAt: null, ...match },
      data: {
        tokenHash,
        previousTokenHash,
        rotatedAt: now,
        lastUsedAt: now,
        expiresAt: nextExpiry(session.createdAt, now),
        ...(meta.ipAddress ? { ipAddress: clip(meta.ipAddress, 64) } : {}),
        ...(meta.userAgent ? { userAgent: clip(meta.userAgent, 300) } : {}),
      },
    });
    if (count === 0) return null;
    return {
      session: {
        ...session,
        tokenHash,
        previousTokenHash,
        rotatedAt: now,
        lastUsedAt: now,
        expiresAt: nextExpiry(session.createdAt, now),
      },
      refreshToken,
    };
  }

  /** Logout: revokes the session the token belongs to. Unknown tokens are ignored. */
  async revokeByToken(refreshToken: string, now = new Date()): Promise<void> {
    const hash = hashRefreshToken(refreshToken);
    await this.prisma.authSession.updateMany({
      where: {
        revokedAt: null,
        OR: [{ tokenHash: hash }, { previousTokenHash: hash }],
      },
      data: { revokedAt: now, revokedReason: 'LOGOUT' },
    });
  }

  /** Revokes one session of a user; 0 when it is not theirs or already revoked. */
  async revoke(
    userId: string,
    sessionId: string,
    reason: RevokeReason,
    now = new Date(),
  ): Promise<number> {
    const { count } = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    return count;
  }

  /** Revokes every live session of a user, optionally keeping one (the caller's). */
  async revokeAll(
    userId: string,
    reason: RevokeReason,
    exceptSessionId?: string,
    now = new Date(),
  ): Promise<number> {
    const { count } = await this.prisma.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: now, revokedReason: reason },
    });
    return count;
  }

  /** Live sessions of a user, most recently used first. */
  listActive(userId: string, now = new Date()) {
    return this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      select: PUBLIC_SESSION_FIELDS,
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  /** Used by the JWT strategy: is the session behind an access token still live? */
  async isLive(
    sessionId: string,
    userId: string,
    now = new Date(),
  ): Promise<boolean> {
    const session = await this.prisma.authSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
      select: { id: true },
    });
    return session !== null;
  }

  private invalid() {
    return new UnauthorizedException('Invalid or expired refresh token');
  }
}
