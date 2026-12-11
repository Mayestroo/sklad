/** Variables the API cannot run without. There are no fallbacks for them. */
export const REQUIRED_ENV = [
  'DATABASE_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
] as const;

/**
 * Also required when NODE_ENV=production: without FRONTEND_URL the CORS
 * origin and the links in emails would point at a developer's localhost.
 */
export const REQUIRED_IN_PRODUCTION_ENV = ['FRONTEND_URL'] as const;

/** Shortest JWT secret accepted in production (256 bits as hex). */
export const MIN_PRODUCTION_SECRET_LENGTH = 32;

/** Development-only origin of the web app (`npm run dev` on :3000). */
export const DEV_FRONTEND_URL = 'http://localhost:3000';

const PLACEHOLDER_SECRET = /change-in-production|your-super-secret/i;

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === '';
}

export function isProduction(config: Record<string, unknown>): boolean {
  return config.NODE_ENV === 'production';
}

/**
 * `ConfigModule.forRoot({ validate })` hook: fails startup with one error that
 * names every missing variable, instead of booting with a guessable default.
 */
export function validateRequiredEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const production = isProduction(config);
  const required: readonly string[] = production
    ? [...REQUIRED_ENV, ...REQUIRED_IN_PRODUCTION_ENV]
    : REQUIRED_ENV;
  const missing = required.filter((key) => isBlank(config[key]));
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Set them in backend/.env (see .env.example) or the process environment.',
    );
  }
  if (config.JWT_SECRET === config.JWT_REFRESH_SECRET) {
    throw new Error(
      'JWT_REFRESH_SECRET must differ from JWT_SECRET, otherwise an access token is accepted as a refresh token.',
    );
  }
  if (production) {
    for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      const secret = String(config[key]);
      if (PLACEHOLDER_SECRET.test(secret)) {
        throw new Error(
          `${key} is still the example value from .env.example. Generate one with: openssl rand -hex 32`,
        );
      }
      if (secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
        throw new Error(
          `${key} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production. Generate one with: openssl rand -hex 32`,
        );
      }
    }
  }
  return config;
}

/**
 * Origin of the web app: the CORS origin and the base of links in emails.
 * Production requires FRONTEND_URL (checked at startup); development falls
 * back to the local Next.js dev server.
 */
export function frontendUrl(config: {
  get<T>(key: string): T | undefined;
}): string {
  const configured = config.get<string>('FRONTEND_URL');
  if (configured && configured.trim() !== '') {
    return configured.trim().replace(/\/+$/, '');
  }
  if (config.get<string>('NODE_ENV') === 'production') {
    throw new Error('FRONTEND_URL must be set in production.');
  }
  return DEV_FRONTEND_URL;
}
