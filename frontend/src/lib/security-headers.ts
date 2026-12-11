/**
 * HTTP security headers of the web app (the API sets its own with helmet).
 *
 * The Content-Security-Policy carries a per-request nonce, so it is built in
 * the proxy (src/proxy.ts); Next.js reads the nonce from the request's CSP
 * header and puts it on its own scripts. Every page is dynamically rendered,
 * which a nonce requires. The other headers are the same for every response
 * and are set in next.config.ts.
 */

export interface CspOptions {
  /** Fresh, unguessable value for this request (base64). */
  nonce: string;
  /** Base URL of the API (NEXT_PUBLIC_API_URL): the only origin fetch may reach. */
  apiBaseUrl: string;
  /** `next dev`: React needs eval for its error overlay, and the dev server is plain http. */
  isDev: boolean;
}

/** Origin (scheme://host:port) of an absolute URL; throws on a relative or invalid one. */
export function originOf(url: string): string {
  return new URL(url).origin;
}

export function buildContentSecurityPolicy({ nonce, apiBaseUrl, isDev }: CspOptions): string {
  const directives: string[] = [
    "default-src 'self'",
    // Only scripts with this request's nonce, and what they load ('strict-dynamic').
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // Components use React style={...} attributes, which a nonce cannot cover.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' blob: data:",
    `connect-src 'self' ${originOf(apiBaseUrl)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  // Would rewrite http://localhost API calls to https during development.
  if (!isDev) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

/** A nonce for one request: 128 random bits, base64. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** Headers for every response, page or asset. */
export function staticSecurityHeaders(isProduction: boolean): Array<{ key: string; value: string }> {
  const headers = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // The web app needs none of these; the mobile app scans barcodes, not the browser.
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ];
  // Only over HTTPS in production: a browser that saw HSTS on localhost would
  // refuse plain http there for a year.
  if (isProduction) {
    headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
  }
  return headers;
}
