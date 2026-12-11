'use client';

/**
 * Last-resort error page: shown when the root layout itself fails, so no
 * translations, providers or global styles are available. Both languages
 * are shown, and the styles are inline.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = typeof error === 'object' && error !== null && 'digest' in error ? String((error as { digest?: unknown }).digest ?? '') : '';

  return (
    <html lang="uz">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          background: '#f8fafc',
          color: '#0f172a',
        }}
      >
        <title>Xatolik · Ошибка — Sklad</title>
        <main style={{ maxWidth: 440, padding: 24, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Kutilmagan xatolik yuz berdi</h1>
          <p lang="ru" style={{ fontSize: 16, margin: '0 0 16px', color: '#475569' }}>
            Произошла непредвиденная ошибка
          </p>
          <p style={{ fontSize: 14, margin: '0 0 20px', color: '#475569', lineHeight: 1.5 }}>
            Sahifani qayta yuklang. Takrorlansa, administratorga murojaat qiling.
            <br />
            <span lang="ru">Обновите страницу. Если ошибка повторится, обратитесь к администратору.</span>
          </p>
          {digest && (
            <p style={{ fontSize: 12, fontFamily: 'monospace', color: '#64748b', margin: '0 0 20px' }}>ID: {digest}</p>
          )}
          <button
            type="button"
            onClick={() => retry()}
            style={{ padding: '10px 18px', fontSize: 14, fontWeight: 600, border: 'none', borderRadius: 8, background: '#4f46e5' /* --color-btn-primary-bg; no globals.css here */, color: '#fff', cursor: 'pointer' }}
          >
            Qayta urinish · Повторить
          </button>
        </main>
      </body>
    </html>
  );
}
