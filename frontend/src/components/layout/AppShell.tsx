'use client';

import { ReactNode, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { canAccessHref } from '@/lib/navigation';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { ImpersonationBanner } from './ImpersonationBanner';
import { GoToPalette } from './GoToPalette';
import { AccessDenied } from './AccessDenied';
import { ShortcutsHelp, isTypingTarget } from './ShortcutsHelp';
import LoginPage from '@/app/[locale]/(auth)/login/page';
import { LandingPage } from '@/components/landing/LandingPage';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading, hasPermission, hasRole } = useAuth();
  const tUx = useTranslations('ux');
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Close the phone drawer when the route changes (adjusted during render).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (navOpen) setNavOpen(false);
  }

  // Global shortcuts: Ctrl/⌘+K opens "Go to"; Esc closes the phone drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target) && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        setHelpOpen(true);
      } else if (e.key === 'Escape' && navOpen) {
        setNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navOpen]);

  const isAuthPage = pathname?.includes('/login') || pathname?.includes('/register');
  const isLandingPage = pathname === '/welcome' || /^\/(uz|ru)\/welcome$/.test(pathname ?? '');
  const isRootPage = pathname === '/' || /^\/(uz|ru)\/?$/.test(pathname ?? '');
  const isAdminPage = pathname?.includes('/admin');

  // Login, register and the public product page render without sidebar/header
  if (isAuthPage || isLandingPage) {
    return <>{children}</>;
  }

  // While checking stored auth session, show clean loading state
  if (isLoading) {
    return (
      <div
        role="status"
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg-primary)',
          color: 'var(--color-text-secondary)',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--font-medium)',
        }}
      >
        {tUx('loading')}
      </div>
    );
  }

  // Unauthenticated: the home address shows the product page, any other the login page
  if (!isAuthenticated) {
    return isRootPage ? <LandingPage /> : <LoginPage />;
  }

  // If on superadmin page, render dedicated superadmin layout without tenant sidebar
  if (isAdminPage) {
    return <>{children}</>;
  }

  const allowed = pathname ? canAccessHref(pathname, hasPermission, hasRole) : true;

  return (
    <div className="app-shell">
      <a href="#main-content" className="app-skip-link">
        {tUx('skipToContent')}
      </a>
      <Sidebar mobileOpen={navOpen} onClose={() => setNavOpen(false)} />
      {navOpen && <div className="app-nav-backdrop" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="app-shell-main">
        <ImpersonationBanner />
        <Header onOpenMenu={() => setNavOpen(true)} onOpenGoTo={() => setPaletteOpen(true)} />
        <main id="main-content" tabIndex={-1} className="app-shell-content">
          {allowed ? children : <AccessDenied />}
        </main>
      </div>
      <GoToPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
