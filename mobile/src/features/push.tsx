import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from '@/lib/api';
import { getExpoPushToken, getPushPermission, remotePushSupported, type PushPermission } from '@/lib/push-native';
import { activeEvents, notificationRoute, offeredEvents, parsePrefs, type PushEvent, type PushPrefs } from '@/lib/push-prefs';
import { useSession } from '@/lib/session';

/** Per user: a colleague signing in on the same phone does not inherit someone's choice. */
const prefsKey = (userId: string) => `sklad.push.v1.${userId}`;
const TOKEN_KEY = 'sklad.push.token';

export async function readPushPrefs(userId: string): Promise<PushPrefs> {
  return parsePrefs(await SecureStore.getItemAsync(prefsKey(userId)));
}

export async function writePushPrefs(userId: string, prefs: PushPrefs): Promise<void> {
  await SecureStore.setItemAsync(prefsKey(userId), JSON.stringify(prefs));
}

export const pushKey = (userId: string) => ['push', userId] as const;

/** This phone's switches and the system permission, for the settings screen. */
export function usePushState(userId: string | undefined) {
  return useQuery({
    queryKey: pushKey(userId ?? ''),
    queryFn: async (): Promise<{ prefs: PushPrefs; permission: PushPermission }> => ({
      prefs: await readPushPrefs(userId!),
      permission: await getPushPermission(),
    }),
    enabled: !!userId,
  });
}

/**
 * Tells the server what this phone wants. On: register the token for the
 * current session with the active kinds. Off: unregister it. Called after
 * sign-in (every sign-in is a new session), on a language change and when
 * Expo rotates the token. Never asks for permission itself.
 */
export async function syncPush(args: {
  userId: string;
  locale: 'uz' | 'ru';
  offered: PushEvent[];
  token?: string;
}): Promise<void> {
  const prefs = await readPushPrefs(args.userId);
  const events = activeEvents(prefs, args.offered);
  if (!prefs.enabled) {
    const stored = await SecureStore.getItemAsync(TOKEN_KEY);
    if (stored) {
      await api('/auth/push-devices', { method: 'DELETE', body: { token: stored } });
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
    return;
  }
  if ((await getPushPermission()) !== 'granted') return;
  const token = args.token ?? (await getExpoPushToken());
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await api('/auth/push-devices', {
    method: 'PUT',
    body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android', locale: args.locale, events },
  });
}

/**
 * Mounted while signed in: keeps the server registration current and opens
 * the document a tapped notification points to.
 */
export function PushSync() {
  const { user, locale, can } = useSession();
  const qc = useQueryClient();
  const userId = user?.id;
  const offered = user ? offeredEvents(user, can) : [];
  const offeredKey = offered.join(',');

  useEffect(() => {
    // Expo Go: no remote push, and its token APIs throw on Android.
    if (!userId || !remotePushSupported) return;
    const events = offeredKey ? (offeredKey.split(',') as PushEvent[]) : [];
    const run = (token?: string) =>
      syncPush({ userId, locale, offered: events, token }).catch(() => {
        // Offline or not built with an EAS project yet: try again next time.
      });
    void run();
    let sub: { remove(): void } | null = null;
    try {
      sub = Notifications.addPushTokenListener((t) => void run(typeof t.data === 'string' ? t.data : undefined));
    } catch {
      // A client without remote push: notifications stay off, the app keeps working.
    }
    return () => sub?.remove();
  }, [userId, locale, offeredKey]);

  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      const route = notificationRoute(response?.notification.request.content.data);
      if (!route) return;
      void qc.invalidateQueries();
      router.push(route as Href);
      void Notifications.clearLastNotificationResponseAsync();
    };
    // The tap that launched the app, then taps while it runs.
    void Notifications.getLastNotificationResponseAsync().then(open);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [qc]);

  return null;
}
