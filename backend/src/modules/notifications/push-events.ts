import { formatMoney } from '../../../../shared/format/money';
import { isManagerOrAbove } from '../../common/utils/roles.util';

/**
 * Notification kinds a phone can receive. Each user switches them on or off
 * per device; who may receive a kind at all is decided by `mayReceive`.
 */
export const PUSH_EVENTS = [
  'order.approval',
  'order.decision',
  'payment.received',
] as const;
export type PushEvent = (typeof PUSH_EVENTS)[number];

export type PushLocale = 'uz' | 'ru';

export interface PushRecipient {
  userId: string;
  roles: string[];
  permissions: string[];
}

/** Same bypass as PermissionsGuard. */
function hasPermission(r: PushRecipient, permission: string): boolean {
  return (
    r.roles.includes('super_admin') ||
    r.roles.includes('company_admin') ||
    r.permissions.includes(permission)
  );
}

/**
 * Whether a user may receive an event at all, before their own switches:
 * approvals go to those allowed to approve, decisions to the order's author,
 * money in to those who see the cash desk.
 */
export function mayReceive(
  event: PushEvent,
  r: PushRecipient,
  audience: { userIds?: string[] } = {},
): boolean {
  switch (event) {
    case 'order.approval':
      return isManagerOrAbove(r.roles) && hasPermission(r, 'sales:view');
    case 'order.decision':
      return (
        (audience.userIds ?? []).includes(r.userId) &&
        hasPermission(r, 'sales:view')
      );
    case 'payment.received':
      return hasPermission(r, 'finance:view');
  }
}

export type PushText = Record<PushLocale, { title: string; body: string }>;

const join = (...parts: (string | null | undefined)[]) =>
  parts.filter((p) => p && p.trim()).join(' · ');

export function orderApprovalText(o: {
  orderNumber: string;
  customer: string | null;
  amount: number;
  currency: string;
}): PushText {
  const body = join(
    o.orderNumber,
    o.customer,
    formatMoney(o.amount, o.currency),
  );
  return {
    uz: { title: 'Buyurtma tasdiqlashni kutmoqda', body },
    ru: { title: 'Заказ ждёт подтверждения', body },
  };
}

export function orderDecisionText(o: {
  orderNumber: string;
  customer: string | null;
  approved: boolean;
}): PushText {
  const body = join(o.orderNumber, o.customer);
  return o.approved
    ? {
        uz: { title: 'Buyurtma tasdiqlandi', body },
        ru: { title: 'Заказ подтверждён', body },
      }
    : {
        uz: { title: 'Buyurtma rad etildi', body },
        ru: { title: 'Заказ отклонён', body },
      };
}

export function paymentReceivedText(p: {
  amount: number;
  currency: string;
  counterparty: string | null;
  /** The cash account's `{ uz, ru }` name. */
  account: unknown;
}): PushText {
  const money = formatMoney(p.amount, p.currency);
  const body = (locale: PushLocale) =>
    p.counterparty
      ? `${p.counterparty}: ${money}`
      : join(money, localName(p.account, locale));
  return {
    uz: { title: "To'lov tushdi", body: body('uz') },
    ru: { title: 'Поступила оплата', body: body('ru') },
  };
}

/** Expo accepts at most 100 messages per request. */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

/** `{ uz, ru }` name stored as JSON, or a plain string. */
export function localName(name: unknown, locale: PushLocale): string | null {
  if (!name) return null;
  if (typeof name === 'string') return name;
  if (typeof name === 'object') {
    const n = name as Partial<Record<PushLocale, string>>;
    return n[locale] || n.uz || n.ru || null;
  }
  return null;
}

export const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;
