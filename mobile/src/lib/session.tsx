import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getLocales } from 'expo-localization';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthResponse } from '@shared/types/auth';
import { api, ApiError, installSessionBridge } from './api';
import { can, type Permission } from './permissions';
import { format, messages, type Locale, type MessageKey } from '@/i18n/messages';
import { queryClient } from './query';

const KEY_SESSION = 'sklad.session.v1';
const KEY_LOCALE = 'sklad.locale';

export type SessionUser = AuthResponse['user'];
export type SessionCompany = NonNullable<AuthResponse['company']>;

interface StoredSession {
  user: SessionUser;
  company: SessionCompany | null;
  accessToken: string;
  refreshToken: string;
}

type Status = 'loading' | 'signedOut' | 'signedIn';

interface SessionValue {
  status: Status;
  user: SessionUser | null;
  company: SessionCompany | null;
  locale: Locale;
  setLocale(locale: Locale): void;
  signIn(email: string, password: string): Promise<void>;
  signOut(revoke?: boolean): Promise<void>;
  can(permission: Permission): boolean;
  t(key: MessageKey, vars?: Record<string, string | number>): string;
}

const SessionContext = createContext<SessionValue | null>(null);

function deviceLocale(): Locale {
  const code = getLocales()[0]?.languageCode;
  return code === 'ru' ? 'ru' : 'uz';
}

export class NoTenantError extends Error {}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<StoredSession | null>(null);
  const [locale, setLocaleState] = useState<Locale>('uz');

  // Refs so the API bridge always sees the latest values without re-installing.
  const sessionRef = useRef<StoredSession | null>(null);
  const localeRef = useRef<Locale>('uz');
  const refreshing = useRef<Promise<string | null> | null>(null);

  const persist = useCallback(async (next: StoredSession | null) => {
    sessionRef.current = next;
    setSession(next);
    setStatus(next ? 'signedIn' : 'signedOut');
    if (next) await SecureStore.setItemAsync(KEY_SESSION, JSON.stringify(next));
    else await SecureStore.deleteItemAsync(KEY_SESSION);
  }, []);

  /**
   * `revoke`: also end the session on the server (the user tapped Sign out).
   * Not when the server already refused the token: there is nothing to end.
   */
  const signOut = useCallback(
    async (revoke = true) => {
      const refreshToken = sessionRef.current?.refreshToken;
      await persist(null);
      queryClient.clear();
      if (revoke && refreshToken) {
        // Best effort: signing out on the phone must work offline too.
        void api('/auth/logout', { method: 'POST', body: { refreshToken }, anonymous: true }).catch(() => {});
      }
    },
    [persist],
  );

  useEffect(() => {
    installSessionBridge({
      getAccessToken: () => sessionRef.current?.accessToken ?? null,
      getLocale: () => localeRef.current,
      onUnauthorized: () => {
        void signOut(false);
      },
      refresh: () => {
        // Concurrent 401s share one refresh call.
        if (!refreshing.current) {
          refreshing.current = (async () => {
            const current = sessionRef.current;
            if (!current) return null;
            try {
              // The refresh token rotates: the answer carries the next one.
              const res = await api<{ accessToken: string; refreshToken: string }>('/auth/refresh', {
                method: 'POST',
                body: { refreshToken: current.refreshToken },
                anonymous: true,
              });
              await persist({ ...current, accessToken: res.accessToken, refreshToken: res.refreshToken });
              return res.accessToken;
            } catch (e) {
              // Offline: keep the session, the caller sees "no connection".
              if (e instanceof ApiError && e.status === 0) throw e;
              return null;
            } finally {
              refreshing.current = null;
            }
          })();
        }
        return refreshing.current;
      },
    });
  }, [persist, signOut]);

  useEffect(() => {
    (async () => {
      const storedLocale = (await SecureStore.getItemAsync(KEY_LOCALE)) as Locale | null;
      const initialLocale = storedLocale === 'ru' || storedLocale === 'uz' ? storedLocale : deviceLocale();
      localeRef.current = initialLocale;
      setLocaleState(initialLocale);

      const raw = await SecureStore.getItemAsync(KEY_SESSION);
      if (!raw) {
        setStatus('signedOut');
        return;
      }
      try {
        const stored = JSON.parse(raw) as StoredSession;
        sessionRef.current = stored;
        setSession(stored);
        setStatus('signedIn');
      } catch {
        await persist(null);
      }
    })();
  }, [persist]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await api<AuthResponse>('/auth/login', {
        method: 'POST',
        body: {
          email: email.trim(),
          password,
          // Shown in the list of signed-in devices.
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          deviceName: Constants.deviceName?.slice(0, 80) || undefined,
        },
        anonymous: true,
      });
      // Tenant data needs a tenant; super-admins pick one in the web panel.
      if (!res.user.tenantId) throw new NoTenantError();
      await persist({
        user: res.user,
        company: res.company ?? null,
        accessToken: res.tokens.accessToken,
        refreshToken: res.tokens.refreshToken,
      });
      const preferred = res.user.preferredLanguage;
      if (preferred === 'uz' || preferred === 'ru') {
        const stored = await SecureStore.getItemAsync(KEY_LOCALE);
        if (!stored) {
          localeRef.current = preferred;
          setLocaleState(preferred);
        }
      }
    },
    [persist],
  );

  const setLocale = useCallback((next: Locale) => {
    localeRef.current = next;
    setLocaleState(next);
    void SecureStore.setItemAsync(KEY_LOCALE, next);
    // Server texts (error messages, some names) depend on Accept-Language.
    void queryClient.invalidateQueries();
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user: session?.user ?? null,
      company: session?.company ?? null,
      locale,
      setLocale,
      signIn,
      signOut,
      can: (p) => can(session?.user, p),
      t: (key, vars) => format(messages[locale][key] ?? messages.uz[key], vars),
    }),
    [status, session, locale, setLocale, signIn, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}

/** Shortcut for screens that only need translations. */
export function useT() {
  return useSession().t;
}

/** Human message for an error thrown by `api()`. */
export function errorText(error: unknown, t: SessionValue['t']): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return t('common.offline');
    if (error.status === 403) return error.message || t('common.noAccess');
    return error.message || t('common.error');
  }
  return t('common.error');
}
