import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

/** Banners also while the app is open: a new order or payment is worth seeing. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Must match the server's `channelId`; on Android 13+ it must exist before asking. */
export const CHANNEL_ID = 'default';

export async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Sklad',
    importance: AndroidImportance.HIGH,
  });
}

/** `blocked`: refused for good, only the system settings can change it. */
export type PushPermission = 'granted' | 'undetermined' | 'denied' | 'blocked';

function toPermission(p: Notifications.NotificationPermissionsStatus): PushPermission {
  if (p.granted) return 'granted';
  if (!p.canAskAgain) return 'blocked';
  return p.status === 'denied' ? 'denied' : 'undetermined';
}

export async function getPushPermission(): Promise<PushPermission> {
  return toPermission(await Notifications.getPermissionsAsync());
}

export async function requestPushPermission(): Promise<PushPermission> {
  await ensureChannel();
  return toPermission(await Notifications.requestPermissionsAsync());
}

export class PushUnavailableError extends Error {
  constructor(readonly reason: 'noProject' | 'expoGo') {
    super(reason);
  }
}

/**
 * Expo Go has no remote push (on Android its push APIs throw). Everything
 * push-related is skipped there; a development or store build has it. Same
 * check expo-notifications itself uses.
 */
export const remotePushSupported = !isRunningInExpoGo();

/** The EAS project id written by `eas init`; without it Expo cannot issue a token. */
function projectId(): string | null {
  const fromConfig = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  return fromConfig ?? Constants.easConfig?.projectId ?? null;
}

export async function getExpoPushToken(): Promise<string> {
  if (!remotePushSupported) throw new PushUnavailableError('expoGo');
  const id = projectId();
  if (!id) throw new PushUnavailableError('noProject');
  await ensureChannel();
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  return data;
}
