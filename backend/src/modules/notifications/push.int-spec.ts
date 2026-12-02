import { useTestDatabase } from '../../../test/use-test-database';
useTestDatabase();

import { randomUUID } from 'crypto';
import type { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthSessionsService } from '../auth/auth-sessions.service';
import { PushService } from './push.service';

jest.setTimeout(60000);

/** Device registration and the recipient query against real Postgres. */
describe('push devices (real database)', () => {
  const prisma = new PrismaService();
  const sessions = new AuthSessionsService(prisma);
  const push = new PushService(prisma, {
    get: () => undefined,
  } as unknown as ConfigService);
  const sent: { to: string }[] = [];
  jest
    .spyOn(
      push as unknown as { send: (m: { to: string }[]) => Promise<unknown[]> },
      'send',
    )
    .mockImplementation((messages) => {
      sent.push(...messages);
      return Promise.resolve(
        messages.map(() => ({ status: 'ok', id: randomUUID() })),
      );
    });

  let tenantId: string;
  let otherTenantId: string;

  async function admin(tenant: string) {
    const user = await prisma.user.create({
      data: {
        tenantId: tenant,
        email: `${randomUUID()}@test.uz`,
        passwordHash: 'x',
        firstName: 'A',
        lastName: 'B',
      },
    });
    const role = await prisma.role.upsert({
      where: { tenantId_slug: { tenantId: tenant, slug: 'company_admin' } },
      create: {
        tenantId: tenant,
        slug: 'company_admin',
        name: { uz: 'Admin', ru: 'Админ' },
      },
      update: {},
    });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    const { session } = await sessions.create(user.id, { platform: 'ios' });
    return { userId: user.id, sessionId: session.id };
  }

  beforeAll(async () => {
    tenantId = (
      await prisma.company.create({
        data: { name: { uz: 'P', ru: 'P' }, slug: `p-${randomUUID()}` },
      })
    ).id;
    otherTenantId = (
      await prisma.company.create({
        data: { name: { uz: 'Q', ru: 'Q' }, slug: `q-${randomUUID()}` },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(() => {
    sent.length = 0;
  });

  const text = { uz: { title: 'T', body: 'B' }, ru: { title: 'T', body: 'B' } };

  it('reaches only live sessions of the tenant that switched the event on', async () => {
    const a = await admin(tenantId);
    const b = await admin(tenantId);
    const off = await admin(tenantId);
    const foreign = await admin(otherTenantId);
    const reg = (
      u: { userId: string; sessionId: string },
      tenant: string,
      token: string,
      events: ('payment.received' | 'order.approval')[],
    ) =>
      push.register({ id: u.userId, tenantId: tenant }, u.sessionId, {
        token,
        platform: 'ios',
        locale: 'uz',
        events,
      });

    await reg(a, tenantId, 'ExponentPushToken[a]', ['payment.received']);
    await reg(b, tenantId, 'ExponentPushToken[b]', ['payment.received']);
    await reg(off, tenantId, 'ExponentPushToken[off]', ['order.approval']);
    await reg(foreign, otherTenantId, 'ExponentPushToken[foreign]', [
      'payment.received',
    ]);

    await sessions.revoke(b.userId, b.sessionId, 'REVOKED_BY_USER');

    await push.notify(tenantId, 'payment.received', text, '/finance');
    expect(sent.map((m) => m.to)).toEqual(['ExponentPushToken[a]']);
  });

  it('moves a token to whoever signs in on the phone next', async () => {
    const first = await admin(tenantId);
    const second = await admin(otherTenantId);
    const token = 'ExponentPushToken[shared]';
    await push.register({ id: first.userId, tenantId }, first.sessionId, {
      token,
      platform: 'android',
      locale: 'ru',
      events: ['payment.received'],
    });
    await push.register(
      { id: second.userId, tenantId: otherTenantId },
      second.sessionId,
      {
        token,
        platform: 'android',
        locale: 'ru',
        events: ['payment.received'],
      },
    );

    const rows = await prisma.pushDevice.findMany({ where: { token } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: otherTenantId,
      userId: second.userId,
    });

    await push.notify(tenantId, 'payment.received', text, '/finance');
    expect(sent.map((m) => m.to)).not.toContain(token);

    await expect(push.unregister(second.userId, token)).resolves.toEqual({
      removed: 1,
    });
  });
});
