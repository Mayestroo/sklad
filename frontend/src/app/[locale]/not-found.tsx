import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

/**
 * 404 inside the app (unknown address or notFound()), in the user's language
 * and within the app shell. A Server Component: Next.js sends it with every
 * route under [locale].
 */
export default async function NotFound() {
  const t = await getTranslations('screens.notFound');

  return (
    <main
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-4)',
        minHeight: '60vh',
        padding: 'var(--space-6)',
        textAlign: 'center',
      }}
    >
      <p
        aria-hidden
        className="tabular-nums"
        style={{ margin: 0, fontSize: '3.5rem', fontWeight: 'var(--font-bold)', color: 'var(--color-text-placeholder)', lineHeight: 1 }}
      >
        404
      </p>
      <h1 style={{ margin: 0, fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>{t('title')}</h1>
      <p style={{ margin: 0, maxWidth: 420, fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--color-text-secondary)' }}>{t('description')}</p>
      <Link
        href="/"
        className="ui-btn ui-btn-primary"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          padding: '10px 18px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--color-btn-primary-bg, var(--color-primary-600))',
          color: 'var(--color-btn-primary-text, #ffffff)',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--font-semibold)',
          textDecoration: 'none',
        }}
      >
        {t('home')}
      </Link>
    </main>
  );
}
