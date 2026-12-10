import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContentSecurityPolicy, createNonce, originOf, staticSecurityHeaders } from './security-headers.ts';

const directive = (csp: string, name: string) =>
  csp.split('; ').find((d) => d === name || d.startsWith(`${name} `));

test('production CSP allows only nonce scripts, the API origin and no framing', () => {
  const csp = buildContentSecurityPolicy({ nonce: 'abc123', apiBaseUrl: 'https://api.sklad.uz/api', isDev: false });

  assert.equal(directive(csp, 'script-src'), "script-src 'self' 'nonce-abc123' 'strict-dynamic'");
  assert.equal(directive(csp, 'connect-src'), "connect-src 'self' https://api.sklad.uz");
  assert.equal(directive(csp, 'frame-ancestors'), "frame-ancestors 'none'");
  assert.equal(directive(csp, 'object-src'), "object-src 'none'");
  assert.equal(directive(csp, 'base-uri'), "base-uri 'self'");
  assert.ok(directive(csp, 'upgrade-insecure-requests'));
  assert.ok(!csp.includes('unsafe-eval'));
  assert.ok(!directive(csp, 'script-src')!.includes('unsafe-inline'));
});

test('development CSP allows eval for React and does not upgrade http calls', () => {
  const csp = buildContentSecurityPolicy({ nonce: 'n', apiBaseUrl: 'http://localhost:3001/api', isDev: true });

  assert.match(directive(csp, 'script-src')!, /'unsafe-eval'/);
  assert.equal(directive(csp, 'connect-src'), "connect-src 'self' http://localhost:3001");
  assert.equal(directive(csp, 'upgrade-insecure-requests'), undefined);
});

test('CSP allows the Google Fonts stylesheet and font files', () => {
  const csp = buildContentSecurityPolicy({ nonce: 'n', apiBaseUrl: 'https://a.uz/api', isDev: false });
  assert.match(directive(csp, 'style-src')!, /https:\/\/fonts\.googleapis\.com/);
  assert.match(directive(csp, 'font-src')!, /https:\/\/fonts\.gstatic\.com/);
});

test('originOf keeps scheme, host and port and rejects a relative URL', () => {
  assert.equal(originOf('https://api.sklad.uz:8443/api/v1'), 'https://api.sklad.uz:8443');
  assert.throws(() => originOf('/api'));
});

test('nonces are random base64 of 128 bits', () => {
  const a = createNonce();
  const b = createNonce();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9+/]{22}==$/);
});

test('static headers: HSTS only in production, clickjacking and sniffing always blocked', () => {
  const keys = (headers: Array<{ key: string }>) => headers.map((h) => h.key);
  const prod = staticSecurityHeaders(true);
  const dev = staticSecurityHeaders(false);

  assert.ok(keys(prod).includes('Strict-Transport-Security'));
  assert.ok(!keys(dev).includes('Strict-Transport-Security'));
  for (const headers of [prod, dev]) {
    assert.deepEqual(headers.find((h) => h.key === 'X-Frame-Options'), { key: 'X-Frame-Options', value: 'DENY' });
    assert.deepEqual(headers.find((h) => h.key === 'X-Content-Type-Options'), { key: 'X-Content-Type-Options', value: 'nosniff' });
  }
});
