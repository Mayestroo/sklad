import { ReactNode } from 'react';
import { getLocale } from 'next-intl/server';
import './globals.css';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} suppressHydrationWarning>
      <body suppressHydrationWarning style={{ margin: 0, padding: 0, backgroundColor: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}>
        {children}
      </body>
    </html>
  );
}
