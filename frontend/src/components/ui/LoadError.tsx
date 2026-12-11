'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';

/** A failed page load, with the API's message and a retry button. */
export function LoadError({
  error,
  onRetry,
  retrying = false,
}: {
  error: Error | null;
  onRetry: () => void;
  retrying?: boolean;
}) {
  const tr = useTranslations('screens.LoadError');
  return (
    <div
      role="alert"
      style={{
        padding: 'var(--space-6)',
        textAlign: 'center',
        color: 'var(--color-error-700)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-3)',
      }}
    >
      <div>
        {tr('malumotlarniYuklabBolmadi')}
        {error?.message ? `: ${error.message}` : ''}
      </div>
      <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
        {tr('qaytaUrinish')}
      </Button>
    </div>
  );
}
