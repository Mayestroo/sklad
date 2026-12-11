import type { NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';
import { API_BASE_URL } from './lib/api';
import { buildContentSecurityPolicy, createNonce } from './lib/security-headers';

const handleI18nRouting = createMiddleware(routing);

/**
 * Locale routing plus a per-request Content-Security-Policy. The CSP goes on
 * the request too: Next.js reads the nonce from it while rendering and adds
 * it to its own scripts (docs: guides/content-security-policy).
 */
export default function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    apiBaseUrl: API_BASE_URL,
    isDev: process.env.NODE_ENV === 'development',
  });
  request.headers.set('x-nonce', nonce);
  request.headers.set('Content-Security-Policy', csp);

  const response = handleI18nRouting(request);
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Match all pathnames except for API routes, static files, etc.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
