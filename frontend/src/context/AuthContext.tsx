'use client';

import { createContext, useContext, useEffect, useSyncExternalStore, ReactNode } from 'react';
import { useRouter } from '@/i18n/navigation';
import { AuthResponse, TranslatableField } from '../../../shared/types';
import { API_BASE_URL, apiFetch } from '@/lib/api';

/**
 * Ends this browser's sign-in session on the server (best effort: signing
 * out must also work offline). The server revokes the session the refresh
 * token belongs to, so access tokens of this session stop working at once.
 */
function revokeSession(refreshToken: string | null) {
  if (!refreshToken) return;
  void apiFetch('/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ refreshToken }),
  }).catch(() => {});
}

interface AuthUser {
  id: string;
  tenantId?: string | null;
  email: string;
  firstName: string;
  lastName: string;
  preferredLanguage: 'uz' | 'ru';
  roles: string[];
  permissions: string[];
}

interface AuthCompany {
  id: string;
  name: TranslatableField | string;
  slug: string;
  status: string;
  defaultLanguage: string;
  settings?: {
    sales?: {
      enableMultiTierPriceLists?: boolean;
      allowSellerPriceOverride?: boolean;
      defaultCurrency?: string;
    };
    purchases?: {
      allowWarehouseCreateProductsOnImport?: boolean;
    };
    [key: string]: unknown;
  };
}

interface AuthContextType {
  user: AuthUser | null;
  company: AuthCompany | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isImpersonated: boolean;
  login: (authData: AuthResponse) => void;
  logout: () => void;
  startImpersonation: (authData: AuthResponse) => void;
  exitImpersonation: () => void;
  hasPermission: (permissionSlug: string) => boolean;
  hasRole: (roleSlug: string) => boolean;
  updateCompanySettings: (settings: AuthCompany['settings']) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// ─── Session store ───────────────────────────────────────────────
// The signed-in session lives in localStorage, which only the browser has.
// React reads it through useSyncExternalStore: the server (and the first
// hydration render) sees no session, the browser then sees the stored one,
// with no effect copying it into state.

interface AuthSession {
  token: string | null;
  user: AuthUser | null;
  company: AuthCompany | null;
  isImpersonated: boolean;
}

const NO_SESSION: AuthSession = { token: null, user: null, company: null, isImpersonated: false };
const SESSION_KEYS = ['crm_access_token', 'crm_refresh_token', 'crm_user', 'crm_company', 'crm_superadmin_backup'];
let sessionCache: AuthSession | null = null;
const sessionListeners = new Set<() => void>();

function readStoredSession(): AuthSession {
  const storedToken = localStorage.getItem('crm_access_token');
  const storedUser = localStorage.getItem('crm_user');
  if (!storedToken || !storedUser) return NO_SESSION;
  try {
    const storedCompany = localStorage.getItem('crm_company');
    return {
      token: storedToken,
      user: JSON.parse(storedUser) as AuthUser,
      company: storedCompany && storedCompany !== 'undefined' ? (JSON.parse(storedCompany) as AuthCompany) : null,
      isImpersonated: Boolean(localStorage.getItem('crm_superadmin_backup')),
    };
  } catch {
    // A corrupt stored session signs the user out.
    localStorage.removeItem('crm_access_token');
    localStorage.removeItem('crm_refresh_token');
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_company');
    return NO_SESSION;
  }
}

function getSessionSnapshot(): AuthSession {
  sessionCache ??= readStoredSession();
  return sessionCache;
}

const getServerSessionSnapshot = (): AuthSession => NO_SESSION;

function setSession(next: AuthSession) {
  sessionCache = next;
  sessionListeners.forEach((listener) => listener());
}

function subscribeSession(listener: () => void) {
  sessionListeners.add(listener);
  // Signing in or out in another tab changes this one too.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || SESSION_KEYS.includes(event.key)) setSession(readStoredSession());
  };
  window.addEventListener('storage', onStorage);
  return () => {
    sessionListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

const subscribeNever = () => () => {};

export function AuthProvider({ children }: { children: ReactNode }) {
  const { token, user, company, isImpersonated } = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot);
  // Until hydration the stored session is unknown (the server has none).
  const isLoading = !useSyncExternalStore(subscribeNever, () => true, () => false);
  const router = useRouter();

  // The API client reports an expired session; sign out locally.
  useEffect(() => {
    const handleUnauthorized = () => {
      setSession(NO_SESSION);
      router.push('/login');
    };
    window.addEventListener('crm_unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('crm_unauthorized', handleUnauthorized);
    };
  }, [router]);

  const login = (authData: AuthResponse) => {
    localStorage.setItem('crm_access_token', authData.tokens.accessToken);
    localStorage.setItem('crm_refresh_token', authData.tokens.refreshToken);
    localStorage.setItem('crm_user', JSON.stringify(authData.user));
    if (authData.company) {
      localStorage.setItem('crm_company', JSON.stringify(authData.company));
    } else {
      localStorage.removeItem('crm_company');
    }
    setSession({
      token: authData.tokens.accessToken,
      user: authData.user as AuthUser,
      company: (authData.company as AuthCompany | null) ?? null,
      isImpersonated: false,
    });

    if (authData.user.roles.includes('super_admin')) {
      router.push('/admin');
    } else {
      router.push('/');
    }
  };

  const startImpersonation = (authData: AuthResponse) => {
    // Back up current superadmin session
    const backupSession = {
      token,
      refreshToken: localStorage.getItem('crm_refresh_token'),
      user,
      company,
    };
    localStorage.setItem('crm_superadmin_backup', JSON.stringify(backupSession));

    // Set impersonated tenant session
    localStorage.setItem('crm_access_token', authData.tokens.accessToken);
    localStorage.setItem('crm_refresh_token', authData.tokens.refreshToken);
    localStorage.setItem('crm_user', JSON.stringify(authData.user));
    localStorage.setItem('crm_company', JSON.stringify(authData.company));
    setSession({
      token: authData.tokens.accessToken,
      user: authData.user as AuthUser,
      company: authData.company as AuthCompany,
      isImpersonated: true,
    });

    router.push('/');
  };

  const exitImpersonation = () => {
    const backupStr = localStorage.getItem('crm_superadmin_backup');
    if (backupStr) {
      try {
        const backup = JSON.parse(backupStr);
        // The impersonation has its own session: end it.
        revokeSession(localStorage.getItem('crm_refresh_token'));
        localStorage.setItem('crm_access_token', backup.token);
        if (backup.refreshToken) localStorage.setItem('crm_refresh_token', backup.refreshToken);
        else localStorage.removeItem('crm_refresh_token');
        localStorage.setItem('crm_user', JSON.stringify(backup.user));
        if (backup.company) {
          localStorage.setItem('crm_company', JSON.stringify(backup.company));
        } else {
          localStorage.removeItem('crm_company');
        }
        localStorage.removeItem('crm_superadmin_backup');
        setSession({ token: backup.token, user: backup.user, company: backup.company ?? null, isImpersonated: false });

        router.push('/admin');
        return;
      } catch {
        // Fallback logout if corrupt
      }
    }
    logout();
  };

  const logout = () => {
    revokeSession(localStorage.getItem('crm_refresh_token'));
    // A super-admin signing out during an impersonation ends both sessions.
    try {
      const backup = JSON.parse(localStorage.getItem('crm_superadmin_backup') || 'null');
      revokeSession(backup?.refreshToken ?? null);
    } catch {
      // corrupt backup: nothing to revoke
    }
    localStorage.removeItem('crm_access_token');
    localStorage.removeItem('crm_refresh_token');
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_company');
    localStorage.removeItem('crm_superadmin_backup');
    setSession(NO_SESSION);

    router.push('/login');
  };

  const hasPermission = (permissionSlug: string): boolean => {
    if (!user) return false;
    if (user.roles.includes('super_admin') || user.roles.includes('company_admin')) return true;
    return user.permissions.includes(permissionSlug);
  };

  const hasRole = (roleSlug: string): boolean => {
    if (!user) return false;
    return user.roles.includes(roleSlug);
  };

  const updateCompanySettings = (newSettings: AuthCompany['settings']) => {
    const current = getSessionSnapshot();
    if (!current.company) return;
    const updated = {
      ...current.company,
      settings: {
        ...(current.company.settings || {}),
        ...newSettings,
      },
    };
    localStorage.setItem('crm_company', JSON.stringify(updated));
    setSession({ ...current, company: updated });
  };

  useEffect(() => {
    if (!token || !company?.id) return;
    fetch(`${API_BASE_URL}/tenants/settings`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Tenant-Id': company.id,
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((settings) => {
        if (settings) {
          updateCompanySettings(settings);
        }
      })
      .catch(() => {});
  }, [token, company?.id]);

  return (
    <AuthContext.Provider
      value={{
        user,
        company,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        isImpersonated,
        login,
        logout,
        startImpersonation,
        exitImpersonation,
        hasPermission,
        hasRole,
        updateCompanySettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
