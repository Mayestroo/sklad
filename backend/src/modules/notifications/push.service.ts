import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma';
import {
  chunk,
  mayReceive,
  orderApprovalText,
  orderDecisionText,
  paymentReceivedText,
  type PushEvent,
  type PushLocale,
  type PushText,
} from './push-events';

const EXPO_SEND_URL = 'https://exp.host/--/api/v2/push/send';

export interface RegisterDeviceInput {
  token: string;
  platform: 'ios' | 'android';
  locale: PushLocale;
  events: PushEvent[];
}

interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: { url: string; event: PushEvent };
  sound: 'default';
  channelId: 'default';
  priority: 'high';
}

type ExpoTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; message?: string; details?: { error?: string } };

/**
 * Push notifications through Expo's push service. Business documents never
 * wait for or fail because of a notification: every public `notify*` method
 * runs after the document is committed, swallows its own errors (logged) and
 * resolves to the number of messages handed to Expo.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  // ── Devices ────────────────────────────────────────────────────────────

  /**
   * Binds this phone's token to the caller's current session (a token moves
   * with the phone: re-registering after another sign-in takes it over).
   */
  async register(
    user: { id: string; tenantId: string },
    sessionId: string,
    input: RegisterDeviceInput,
  ) {
    const events = [...new Set(input.events)];
    const device = await this.prisma.pushDevice.upsert({
      where: { token: input.token },
      create: {
        tenantId: user.tenantId,
        userId: user.id,
        sessionId,
        token: input.token,
        platform: input.platform,
        locale: input.locale,
        events,
      },
      update: {
        tenantId: user.tenantId,
        userId: user.id,
        sessionId,
        platform: input.platform,
        locale: input.locale,
        events,
      },
      select: { platform: true, locale: true, events: true, updatedAt: true },
    });
    return device;
  }

  /** Stops notifications to this phone for the caller. */
  async unregister(userId: string, token: string) {
    const { count } = await this.prisma.pushDevice.deleteMany({
      where: { userId, token },
    });
    return { removed: count };
  }

  // ── Events ─────────────────────────────────────────────────────────────

  /** A sales order now waits for approval: tell those who can approve it. */
  async notifyOrderApproval(
    tenantId: string,
    orderId: string,
    actorId?: string,
  ) {
    return this.guard(async () => {
      const order = await this.loadOrder(tenantId, orderId);
      if (!order || order.status !== 'PENDING_APPROVAL') return 0;
      return this.notify(
        tenantId,
        'order.approval',
        orderApprovalText({
          orderNumber: order.orderNumber,
          customer: order.counterparty?.name ?? null,
          amount: Number(order.totalAmount),
          currency: order.currency,
        }),
        `/sales/order/${order.id}`,
        { excludeUserId: actorId },
      );
    });
  }

  /** The order was approved or sent back: tell its author and seller. */
  async notifyOrderDecision(
    tenantId: string,
    orderId: string,
    approved: boolean,
    actorId?: string,
  ) {
    return this.guard(async () => {
      const order = await this.loadOrder(tenantId, orderId);
      if (!order) return 0;
      const userIds = [order.createdById, order.assignedSellerId].filter(
        (id): id is string => !!id,
      );
      if (!userIds.length) return 0;
      return this.notify(
        tenantId,
        'order.decision',
        orderDecisionText({
          orderNumber: order.orderNumber,
          customer: order.counterparty?.name ?? null,
          approved,
        }),
        `/sales/order/${order.id}`,
        { userIds, excludeUserId: actorId },
      );
    });
  }

  /** Money came into a cash desk (a finance income). */
  async notifyIncome(
    tenantId: string,
    transactionId: string,
    actorId?: string,
  ) {
    return this.guard(async () => {
      const tx = await this.prisma.financeTransaction.findFirst({
        where: { id: transactionId, tenantId, direction: 'INCOME' },
        select: {
          amount: true,
          currency: true,
          counterparty: { select: { name: true } },
          account: { select: { name: true } },
        },
      });
      if (!tx) return 0;
      return this.notify(
        tenantId,
        'payment.received',
        paymentReceivedText({
          amount: Number(tx.amount),
          currency: tx.currency,
          counterparty: tx.counterparty?.name ?? null,
          account: tx.account?.name,
        }),
        '/finance',
        { excludeUserId: actorId },
      );
    });
  }

  /** A customer paid an invoice or an order. */
  async notifyCustomerPayment(
    tenantId: string,
    paymentId: string,
    actorId?: string,
  ) {
    return this.guard(async () => {
      const payment = await this.prisma.payment.findFirst({
        where: { id: paymentId, tenantId },
        select: {
          amount: true,
          counterparty: { select: { name: true } },
          cashAccount: { select: { name: true, currency: true } },
        },
      });
      if (!payment) return 0;
      return this.notify(
        tenantId,
        'payment.received',
        paymentReceivedText({
          amount: Number(payment.amount),
          currency: payment.cashAccount.currency,
          counterparty: payment.counterparty?.name ?? null,
          account: payment.cashAccount.name,
        }),
        '/finance',
        { excludeUserId: actorId },
      );
    });
  }

  // ── Delivery ───────────────────────────────────────────────────────────

  private loadOrder(tenantId: string, id: string) {
    return this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        totalAmount: true,
        currency: true,
        createdById: true,
        assignedSellerId: true,
        counterparty: { select: { name: true } },
      },
    });
  }

  private async guard(run: () => Promise<number>): Promise<number> {
    try {
      return await run();
    } catch (err) {
      this.logger.warn(
        `Push notification not sent: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    }
  }

  /**
   * Devices of the tenant that switched this event on, on a live session that
   * is not an impersonation, of an active user allowed to receive it.
   */
  async notify(
    tenantId: string,
    event: PushEvent,
    text: PushText,
    url: string,
    audience: { userIds?: string[]; excludeUserId?: string } = {},
  ): Promise<number> {
    const now = new Date();
    const devices = await this.prisma.pushDevice.findMany({
      where: {
        tenantId,
        events: { has: event },
        ...(audience.userIds ? { userId: { in: audience.userIds } } : {}),
        session: {
          revokedAt: null,
          expiresAt: { gt: now },
          impersonatedBy: null,
        },
        user: { isActive: true, tenantId },
      },
      select: {
        token: true,
        locale: true,
        userId: true,
        user: {
          select: {
            userRoles: {
              select: {
                role: {
                  select: {
                    slug: true,
                    rolePermissions: {
                      select: { permission: { select: { slug: true } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const messages: ExpoMessage[] = devices
      .filter((d) => d.userId !== audience.excludeUserId)
      .filter((d) =>
        mayReceive(
          event,
          {
            userId: d.userId,
            roles: d.user.userRoles.map((ur) => ur.role.slug),
            permissions: d.user.userRoles.flatMap((ur) =>
              ur.role.rolePermissions.map((rp) => rp.permission.slug),
            ),
          },
          audience,
        ),
      )
      .map((d) => {
        const t = text[d.locale === 'ru' ? 'ru' : 'uz'];
        return {
          to: d.token,
          title: t.title,
          body: t.body,
          data: { url, event },
          sound: 'default',
          channelId: 'default',
          priority: 'high',
        };
      });

    let sent = 0;
    for (const batch of chunk(messages)) {
      const tickets = await this.send(batch);
      const dead = batch
        .filter((_, i) => {
          const ticket = tickets[i];
          return (
            ticket?.status === 'error' &&
            ticket.details?.error === 'DeviceNotRegistered'
          );
        })
        .map((m) => m.to);
      if (dead.length) {
        // The phone uninstalled the app or turned notifications off for good.
        await this.prisma.pushDevice.deleteMany({
          where: { tenantId, token: { in: dead } },
        });
      }
      sent += tickets.filter((t) => t?.status === 'ok').length;
    }
    return sent;
  }

  /** One request to Expo; `EXPO_ACCESS_TOKEN` is sent when push security is on. */
  protected async send(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const accessToken = this.config.get<string>('EXPO_ACCESS_TOKEN');
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(EXPO_SEND_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`Expo push service answered ${res.status}`);
    }
    const json = (await res.json()) as { data?: ExpoTicket[] };
    return json.data ?? [];
  }
}
