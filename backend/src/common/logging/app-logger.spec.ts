import {
  createAppLogger,
  logLevelsFrom,
  pathForLog,
  useJsonLogs,
} from './app-logger';

describe('app logger', () => {
  it('writes JSON in production and text locally by default', () => {
    expect(useJsonLogs({ NODE_ENV: 'production' })).toBe(true);
    expect(useJsonLogs({ NODE_ENV: 'development' })).toBe(false);
    expect(useJsonLogs({})).toBe(false);
  });

  it('lets LOG_FORMAT override the default and refuses unknown formats', () => {
    expect(useJsonLogs({ NODE_ENV: 'production', LOG_FORMAT: 'pretty' })).toBe(
      false,
    );
    expect(useJsonLogs({ NODE_ENV: 'development', LOG_FORMAT: 'JSON' })).toBe(
      true,
    );
    expect(() => useJsonLogs({ LOG_FORMAT: 'xml' })).toThrow(/LOG_FORMAT/);
  });

  it('turns LOG_LEVEL into the levels from fatal down to it', () => {
    expect(logLevelsFrom(undefined)).toEqual(['fatal', 'error', 'warn', 'log']);
    expect(logLevelsFrom('warn')).toEqual(['fatal', 'error', 'warn']);
    expect(logLevelsFrom(' DEBUG ')).toEqual([
      'fatal',
      'error',
      'warn',
      'log',
      'debug',
    ]);
    expect(() => logLevelsFrom('loud')).toThrow(/LOG_LEVEL/);
  });

  it('writes one parseable JSON object per line in JSON mode', () => {
    const write = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    try {
      createAppLogger({ LOG_FORMAT: 'json' }).error(
        'Payment failed',
        'Error: boom\n    at x',
        'PaymentsService',
      );
      const line = String(write.mock.calls[0][0]).trim();
      expect(JSON.parse(line)).toMatchObject({
        level: 'error',
        context: 'PaymentsService',
        message: 'Payment failed',
        stack: 'Error: boom\n    at x',
      });
    } finally {
      write.mockRestore();
    }
  });

  it('drops the query string from logged paths', () => {
    expect(pathForLog('/api/sales/invoices?search=Ali&token=x')).toBe(
      '/api/sales/invoices',
    );
    expect(pathForLog('/api/health')).toBe('/api/health');
    expect(pathForLog(undefined)).toBe('');
  });
});
