'use client';

import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/**
 * Shown when a signed-in user navigates directly to a page outside their role's
 * permissions. API endpoints also enforce the same permissions server-side.
 */
export function AccessDenied() {
  const t = useTranslations('rd.access');
  return (
    <section
      role="alert"
      className="rd-page"
      style={{
        minHeight: '50vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: 'var(--space-3)',
        padding: 'var(--space-8) var(--space-4)',
      }}
    >
      <div
        aria-hidden
        style={{
          width: 52,
          height: 52,
          borderRadius: 'var(--radius-full)',
          backgroundColor: 'var(--color-error-50)',
          color: 'var(--color-error-600)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ShieldAlert size={26} />
      </div>
      <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)', margin: 0 }}>
        {t('deniedTitle')}
      </h1>
      <p style={{ maxWidth: 440, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
        {t('deniedDesc')}
      </p>
      <Link
        href="/"
        style={{
          marginTop: 'var(--space-2)',
          padding: '8px 16px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--color-primary-600)',
          color: 'white',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--font-medium)',
          textDecoration: 'none',
        }}
      >
        {t('goHome')}
      </Link>
    </section>
  );
}
