import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../common/prisma';
import { PushService } from './push.service';

type Ticket =
  | { status: 'ok'; id: string }
  | { status: 'error'; details?: { error?: string } };

function device(
  token: string,
  userId: string,
  slugs: string[],
  perms: string[],
  locale = 'uz',
) {
  return {
    token,
    locale,
    userId,
    user: {
      userRoles: slugs.map((slug) => ({
        role: {
          slug,
          rolePermissions: perms.map((p) => ({ permission: { slug: p } })),
        },
      })),
    },
  };
}

function setup(
  devices: ReturnType<typeof device>[],
  tickets: (msgs: unknown[]) => Ticket[],
) {
  const prisma = {
    pushDevice: {
      findMany: jest.fn().mockResolvedValue(devices),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      upsert: jest.fn().mockResolvedValue({}),
    },
    salesOrder: { findFirst: jest.fn() },
    financeTransaction: { findFirst: jest.fn() },
    payment: { findFirst: jest.fn() },
  };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const service = new PushService(
    prisma as unknown as PrismaService,
    config as unknown as ConfigService,
  );
  const sent: unknown[][] = [];
  jest
    .spyOn(
      service as unknown as { send: (m: unknown[]) => Promise<Ticket[]> },
      'send',
    )
    .mockImplementation((msgs) => {
      sent.push(msgs);
      return Promise.resolve(tickets(msgs));
    });
  return { prisma, service, sent };
}

const text = {
  uz: { title: "To'lov tushdi", body: 'Ali: 10 UZS' },
  ru: { title: 'Поступила оплата', body: 'Ali: 10 UZS' },
};

describe('PushService.notify', () => {
  it('asks only for live, non-impersonated sessions of active users in the tenant with the event on', async () => {
    const { prisma, service } = setup([], () => []);
    await service.notify('t1', 'payment.received', text, '/finance');
    const where = prisma.pushDevice.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe('t1');
    expect(where.events).toEqual({ has: 'payment.received' });
    expect(where.session).toMatchObject({
      revokedAt: null,
      impersonatedBy: null,
    });
    expect(where.session.expiresAt.gt).toBeInstanceOf(Date);
    expect(where.user).toEqual({ isActive: true, tenantId: 't1' });
  });

  it('skips the actor and users without the permission, and speaks each phone’s language', async () => {
    const { service, sent } = setup(
      [
        device('ExponentPushToken[a]', 'actor', ['cashier'], ['finance:view']),
        device(
          'ExponentPushToken[b]',
          'cashier',
          ['cashier'],
          ['finance:view'],
          'ru',
        ),
        device('ExponentPushToken[c]', 'seller', ['seller'], ['sales:view']),
      ],
      (msgs) => msgs.map(() => ({ status: 'ok', id: 'x' })),
    );
    const count = await service.notify(
      't1',
      'payment.received',
      text,
      '/finance',
      {
        excludeUserId: 'actor',
      },
    );
    expect(count).toBe(1);
    expect(sent[0]).toEqual([
      expect.objectContaining({
        to: 'ExponentPushToken[b]',
        title: 'Поступила оплата',
        data: { url: '/finance', event: 'payment.received' },
        channelId: 'default',
      }),
    ]);
  });

  it('drops phones Expo reports as no longer registered', async () => {
    const { prisma, service } = setup(
      [
        device('ExponentPushToken[a]', 'u1', ['company_admin'], []),
        device('ExponentPushToken[b]', 'u2', ['company_admin'], []),
      ],
      () => [
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'ok', id: 'x' },
      ],
    );
    await service.notify('t1', 'payment.received', text, '/finance');
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', token: { in: ['ExponentPushToken[a]'] } },
    });
  });

  it('never throws into the document flow', async () => {
    const { prisma, service } = setup([], () => []);
    prisma.financeTransaction.findFirst.mockRejectedValue(new Error('db down'));
    await expect(service.notifyIncome('t1', 'tx1', 'u1')).resolves.toBe(0);
  });

  it('notifies approvals only while the order really waits for approval', async () => {
    const { prisma, service } = setup([], () => []);
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      status: 'APPROVED',
    });
    await expect(service.notifyOrderApproval('t1', 'o1')).resolves.toBe(0);
    expect(prisma.pushDevice.findMany).not.toHaveBeenCalled();
  });

  it('sends an order decision to its author and seller only', async () => {
    const { prisma, service } = setup([], () => []);
    prisma.salesOrder.findFirst.mockResolvedValue({
      id: 'o1',
      orderNumber: 'SO-1',
      status: 'APPROVED',
      createdById: 'author',
      assignedSellerId: 'seller',
      counterparty: { name: 'Ali' },
    });
    await service.notifyOrderDecision('t1', 'o1', true, 'manager');
    expect(prisma.pushDevice.findMany.mock.calls[0][0].where.userId).toEqual({
      in: ['author', 'seller'],
    });
  });
});

describe('PushService.register', () => {
  it('binds the token to the caller’s tenant, user and session', async () => {
    const { prisma, service } = setup([], () => []);
    await service.register({ id: 'u1', tenantId: 't1' }, 's1', {
      token: 'ExponentPushToken[a]',
      platform: 'ios',
      locale: 'ru',
      events: ['payment.received', 'payment.received'],
    });
    const args = prisma.pushDevice.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ token: 'ExponentPushToken[a]' });
    expect(args.update).toMatchObject({
      tenantId: 't1',
      userId: 'u1',
      sessionId: 's1',
      events: ['payment.received'],
    });
  });
});
