'use client';

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useRouter } from '@/i18n/navigation';
import { AuthResponse, TranslatableField } from '../../../shared/types';
import { apiFetch } from '@/lib/api';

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [company, setCompany] = useState<AuthCompany | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isImpersonated, setIsImpersonated] = useState<boolean>(false);
  const router = useRouter();

  useEffect(() => {
    // Load stored auth session from localStorage
    const storedToken = localStorage.getItem('crm_access_token');
    const storedUser = localStorage.getItem('crm_user');
    const storedCompany = localStorage.getItem('crm_company');
    const hasBackup = !!localStorage.getItem('crm_superadmin_backup');

    if (storedToken && storedUser) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- existing effect; the pending UX work moves it to useSyncOnChange
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
        setCompany(storedCompany && storedCompany !== 'undefined' ? JSON.parse(storedCompany) : null);
        setIsImpersonated(hasBackup);
      } catch {
        localStorage.removeItem('crm_access_token');
        localStorage.removeItem('crm_refresh_token');
        localStorage.removeItem('crm_user');
        localStorage.removeItem('crm_company');
      }
    }
    setIsLoading(false);

    const handleUnauthorized = () => {
      setToken(null);
      setUser(null);
      setCompany(null);
      setIsImpersonated(false);
      router.push('/login');
    };

    window.addEventListener('crm_unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('crm_unauthorized', handleUnauthorized);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- existing effect, kept as it runs today
  }, []);

  const login = (authData: AuthResponse) => {
    setToken(authData.tokens.accessToken);
    setUser(authData.user as AuthUser);
    setCompany(authData.company as AuthCompany | null);
    setIsImpersonated(false);

    localStorage.setItem('crm_access_token', authData.tokens.accessToken);
    localStorage.setItem('crm_refresh_token', authData.tokens.refreshToken);
    localStorage.setItem('crm_user', JSON.stringify(authData.user));
    if (authData.company) {
      localStorage.setItem('crm_company', JSON.stringify(authData.company));
    } else {
      localStorage.removeItem('crm_company');
    }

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
    setToken(authData.tokens.accessToken);
    setUser(authData.user as AuthUser);
    setCompany(authData.company as AuthCompany);
    setIsImpersonated(true);

    localStorage.setItem('crm_access_token', authData.tokens.accessToken);
    localStorage.setItem('crm_refresh_token', authData.tokens.refreshToken);
    localStorage.setItem('crm_user', JSON.stringify(authData.user));
    localStorage.setItem('crm_company', JSON.stringify(authData.company));

    router.push('/');
  };

  const exitImpersonation = () => {
    const backupStr = localStorage.getItem('crm_superadmin_backup');
    if (backupStr) {
      try {
        const backup = JSON.parse(backupStr);
        // The impersonation has its own session: end it.
        revokeSession(localStorage.getItem('crm_refresh_token'));
        setToken(backup.token);
        setUser(backup.user);
        setCompany(backup.company);
        setIsImpersonated(false);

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
    setToken(null);
    setUser(null);
    setCompany(null);
    setIsImpersonated(false);

    localStorage.removeItem('crm_access_token');
    localStorage.removeItem('crm_refresh_token');
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_company');
    localStorage.removeItem('crm_superadmin_backup');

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
    setCompany((prev) => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        settings: {
          ...(prev.settings || {}),
          ...newSettings,
        },
      };
      localStorage.setItem('crm_company', JSON.stringify(updated));
      return updated;
    });
  };

  useEffect(() => {
    if (!token || !company?.id) return;
    const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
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
