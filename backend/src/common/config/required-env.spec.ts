import { ConfigService } from '@nestjs/config';
import { frontendUrl, validateRequiredEnv } from './required-env';
import { JwtStrategy } from '../guards/jwt.strategy';
import { PrismaService } from '../prisma';

const VALID = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  JWT_SECRET: 'access-secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
};

describe('validateRequiredEnv (startup)', () => {
  it('passes the config through when every required variable is set', () => {
    expect(validateRequiredEnv({ ...VALID, OTHER: 'x' })).toMatchObject(VALID);
  });

  it('names every missing variable in one clear error', () => {
    expect(() => validateRequiredEnv({})).toThrow(
      /DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET/,
    );
  });

  it.each(['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'])(
    'treats an empty or blank %s as missing',
    (key) => {
      expect(() => validateRequiredEnv({ ...VALID, [key]: '  ' })).toThrow(
        new RegExp(key),
      );
    },
  );

  it('refuses the same secret for access and refresh tokens', () => {
    expect(() =>
      validateRequiredEnv({ ...VALID, JWT_REFRESH_SECRET: VALID.JWT_SECRET }),
    ).toThrow(/JWT_REFRESH_SECRET must differ from JWT_SECRET/);
  });
});

describe('no hard-coded fallbacks', () => {
  const emptyConfig = new ConfigService({});

  it('JwtStrategy refuses to start without JWT_SECRET', () => {
    expect(() => new JwtStrategy(emptyConfig, {} as PrismaService)).toThrow(
      /JWT_SECRET/,
    );
  });

  it('PrismaService refuses to start without DATABASE_URL', () => {
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(() => new PrismaService()).toThrow(/DATABASE_URL/);
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL = saved;
    }
  });
});

describe('production-only requirements', () => {
  const STRONG = {
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
    JWT_SECRET: 'a'.repeat(64),
    JWT_REFRESH_SECRET: 'b'.repeat(64),
    FRONTEND_URL: 'https://app.example.uz',
    NODE_ENV: 'production',
  };

  it('accepts a complete production config', () => {
    expect(validateRequiredEnv(STRONG)).toMatchObject(STRONG);
  });

  it('requires FRONTEND_URL in production only', () => {
    expect(() => validateRequiredEnv({ ...STRONG, FRONTEND_URL: '' })).toThrow(
      /FRONTEND_URL/,
    );
    expect(() =>
      validateRequiredEnv({ ...VALID, NODE_ENV: 'development' }),
    ).not.toThrow();
  });

  it('refuses the example secrets from .env.example', () => {
    expect(() =>
      validateRequiredEnv({
        ...STRONG,
        JWT_SECRET: 'your-super-secret-jwt-key-change-in-production',
      }),
    ).toThrow(/example value/);
  });

  it('refuses short secrets in production', () => {
    expect(() =>
      validateRequiredEnv({ ...STRONG, JWT_REFRESH_SECRET: 'short' }),
    ).toThrow(/at least 32 characters/);
  });
});

describe('frontendUrl', () => {
  const cfg = (values: Record<string, string>) => ({
    get: <T>(key: string) => values[key] as T | undefined,
  });

  it('trims trailing slashes from FRONTEND_URL', () => {
    expect(frontendUrl(cfg({ FRONTEND_URL: 'https://app.example.uz/' }))).toBe(
      'https://app.example.uz',
    );
  });

  it('uses the local dev server only outside production', () => {
    expect(frontendUrl(cfg({}))).toBe('http://localhost:3000');
    expect(() => frontendUrl(cfg({ NODE_ENV: 'production' }))).toThrow(
      /FRONTEND_URL/,
    );
  });
});
