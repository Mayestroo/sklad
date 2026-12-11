import path from 'node:path';
import { PHASE_PRODUCTION_BUILD } from 'next/constants';
import createNextIntlPlugin from 'next-intl/plugin';
import { staticSecurityHeaders } from './src/lib/security-headers';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: {
    // The repo root, so runtime code can import the API contract from ../shared
    // (the same module the backend uses) instead of keeping a copy.
    root: path.join(__dirname, '..'),
  },
  // The Docker image runs the traced standalone server (NEXT_OUTPUT=standalone
  // in frontend/Dockerfile); local builds stay as they are. Tracing starts at
  // the repo root for the same reason as turbopack.root above.
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone' as const, outputFileTracingRoot: path.join(__dirname, '..') }
    : {}),
  poweredByHeader: false,
  // Content-Security-Policy is per request (nonce) and set in src/proxy.ts.
  async headers() {
    return [{ source: '/:path*', headers: staticSecurityHeaders(process.env.NODE_ENV === 'production') }];
  },
};

export default function config(phase: string) {
  // NEXT_PUBLIC_API_URL is inlined at build time. A production build without
  // it would call http://localhost:3001 from the customer's browser (ADR 0022).
  if (phase === PHASE_PRODUCTION_BUILD && !process.env.NEXT_PUBLIC_API_URL?.trim()) {
    throw new Error('NEXT_PUBLIC_API_URL must be set for a production build (e.g. https://api.example.uz/api).');
  }
  return withNextIntl(nextConfig);
}
