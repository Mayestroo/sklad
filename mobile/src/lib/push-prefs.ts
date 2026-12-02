/** Notification kinds the API can send (backend `PUSH_EVENTS`). */
export const PUSH_EVENTS = ['order.approval', 'order.decision', 'payment.received'] as const;
export type PushEvent = (typeof PUSH_EVENTS)[number];

export interface PushPrefs {
  /** The user turned notifications on for this phone. */
  enabled: boolean;
  /** Kinds switched off; new kinds start switched on. */
  muted: PushEvent[];
}

export const DEFAULT_PREFS: PushPrefs = { enabled: false, muted: [] };

const isEvent = (v: unknown): v is PushEvent => typeof v === 'string' && (PUSH_EVENTS as readonly string[]).includes(v);

/** Stored JSON → prefs; anything unreadable is the default (off), never a guess that turns pushes on. */
export function parsePrefs(raw: string | null | undefined): PushPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<PushPrefs>;
    return {
      enabled: v.enabled === true,
      muted: Array.isArray(v.muted) ? v.muted.filter(isEvent) : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const MANAGER_ROLES = ['ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN', 'MANAGER'];

/**
 * Kinds worth offering to this user (the server checks again when sending):
 * approvals to managers, decisions to sellers, money in to cash-desk viewers.
 */
export function offeredEvents(user: { roles: string[] }, can: (p: 'sales:view' | 'finance:view') => boolean): PushEvent[] {
  const manager = user.roles.some((r) => MANAGER_ROLES.includes(r.toUpperCase()));
  const out: PushEvent[] = [];
  if (manager && can('sales:view')) out.push('order.approval');
  if (can('sales:view')) out.push('order.decision');
  if (can('finance:view')) out.push('payment.received');
  return out;
}

/** What the phone asks the server for: offered kinds minus the muted ones; nothing when off. */
export function activeEvents(prefs: PushPrefs, offered: PushEvent[]): PushEvent[] {
  if (!prefs.enabled) return [];
  return offered.filter((e) => !prefs.muted.includes(e));
}

/** A notification's `data.url`, only if it is an in-app path (never an outside link). */
export function notificationRoute(data: unknown): string | null {
  const url = (data as { url?: unknown } | null | undefined)?.url;
  if (typeof url !== 'string') return null;
  return /^\/[A-Za-z0-9/_\-[\]%.?=&]*$/.test(url) && !url.startsWith('//') ? url : null;
}
