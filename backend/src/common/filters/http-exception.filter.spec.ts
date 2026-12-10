import {
  BadRequestException,
  Logger,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

function hostFor(url: string) {
  const json = jest.fn();
  const response = { status: jest.fn().mockReturnValue({ json }) };
  const request = { method: 'POST', url, locale: 'uz' };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, response, json };
}

describe('HttpExceptionFilter logging', () => {
  let logError: jest.SpyInstance;

  beforeEach(() => {
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });
  afterEach(() => logError.mockRestore());

  it('logs an unexpected error once, with its stack and without the query string', () => {
    const { host, response, json } = hostFor(
      '/api/sales/invoices?search=Ali%20Valiyev',
    );
    const error = new Error('db exploded');

    new HttpExceptionFilter().catch(error, host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(logError).toHaveBeenCalledTimes(1);
    const [message, stack] = logError.mock.calls[0] as [string, string];
    expect(message).toBe('POST /api/sales/invoices → 500: db exploded');
    expect(stack).toBe(error.stack);
    expect(message).not.toContain('Ali');
    // The client gets a generic message, not the internal one.
    expect(json.mock.calls[0][0].message).not.toContain('db exploded');
  });

  it('logs other 5xx answers too', () => {
    const { host } = hostFor('/api/health');
    new HttpExceptionFilter().catch(new ServiceUnavailableException(), host);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('does not log client errors', () => {
    const { host, response } = hostFor('/api/products');
    new HttpExceptionFilter().catch(new BadRequestException('bad'), host);
    expect(response.status).toHaveBeenCalledWith(400);
    expect(logError).not.toHaveBeenCalled();
  });
});
