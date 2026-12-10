import { ConsoleLogger, type LogLevel } from '@nestjs/common';

const LEVELS: readonly LogLevel[] = [
  'fatal',
  'error',
  'warn',
  'log',
  'debug',
  'verbose',
];

export interface LoggerEnv {
  NODE_ENV?: string;
  /** `json` (one JSON object per line) or `pretty`. Default: json in production. */
  LOG_FORMAT?: string;
  /** Lowest level written: fatal, error, warn, log, debug or verbose. Default: log. */
  LOG_LEVEL?: string;
}

/** Levels from `fatal` down to the configured one. */
export function logLevelsFrom(level: string | undefined): LogLevel[] {
  const wanted = (level ?? '').trim().toLowerCase();
  if (wanted === '') return LEVELS.slice(0, LEVELS.indexOf('log') + 1);
  const index = LEVELS.indexOf(wanted as LogLevel);
  if (index === -1) {
    throw new Error(
      `LOG_LEVEL must be one of ${LEVELS.join(', ')} (got "${level}").`,
    );
  }
  return LEVELS.slice(0, index + 1);
}

/** JSON lines unless LOG_FORMAT says otherwise; production defaults to JSON. */
export function useJsonLogs(env: LoggerEnv): boolean {
  const format = (env.LOG_FORMAT ?? '').trim().toLowerCase();
  if (format === 'json') return true;
  if (format === 'pretty') return false;
  if (format !== '') {
    throw new Error(
      `LOG_FORMAT must be json or pretty (got "${env.LOG_FORMAT}").`,
    );
  }
  return env.NODE_ENV === 'production';
}

/**
 * The API's logger. In production every line is one JSON object (timestamp,
 * level, context, message, stack) that a log collector can index; locally it
 * stays coloured text. Built from process.env before ConfigModule loads, so
 * it reads the real environment.
 */
export function createAppLogger(env: LoggerEnv): ConsoleLogger {
  const json = useJsonLogs(env);
  return new ConsoleLogger({
    json,
    colors: !json,
    logLevels: logLevelsFrom(env.LOG_LEVEL),
  });
}

/**
 * Request path for logs, without the query string: query parameters can
 * carry search text or identifiers that do not belong in a log.
 */
export function pathForLog(url: string | undefined): string {
  if (!url) return '';
  const end = url.indexOf('?');
  return end === -1 ? url : url.slice(0, end);
}
