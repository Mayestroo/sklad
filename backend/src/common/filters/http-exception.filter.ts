import {
  Logger,
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { translateValidationMessages } from './validation-message';
import { knownPrismaError } from './prisma-error';
import { pathForLog } from '../logging/app-logger';

const ERROR_MESSAGES: Record<string, Record<string, string>> = {
  UNAUTHORIZED: {
    uz: 'Avtorizatsiya talab qilinadi',
    ru: 'Требуется авторизация',
  },
  FORBIDDEN: {
    uz: 'Ruxsat berilmagan',
    ru: 'Доступ запрещён',
  },
  NOT_FOUND: {
    uz: 'Topilmadi',
    ru: 'Не найдено',
  },
  INTERNAL_SERVER_ERROR: {
    uz: 'Ichki server xatosi',
    ru: 'Внутренняя ошибка сервера',
  },
  BAD_REQUEST: {
    uz: "Noto'g'ri so'rov",
    ru: 'Неверный запрос',
  },
  VALIDATION_ERROR: {
    uz: "Ma'lumotlar tekshiruvi xatosi",
    ru: 'Ошибка валидации данных',
  },
};

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { locale?: string }>();

    const locale = request.locale || 'uz';

    // Prisma errors the user can act on get their own status and message.
    const prismaError = knownPrismaError(exception, locale);
    if (prismaError) {
      if (prismaError.status >= 500) {
        this.logServerError(request, prismaError.status, exception);
      }
      response.status(prismaError.status).json({
        statusCode: prismaError.status,
        message: prismaError.message,
        details: null,
        timestamp: new Date().toISOString(),
        path: request.url,
      });
      return;
    }

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= 500) {
      this.logServerError(request, status, exception);
    }

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    let message: string;
    let details: string[] | null = null;

    if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const resp = exceptionResponse as { message?: string | string[] };
      // Handle class-validator errors
      if (Array.isArray(resp.message)) {
        // class-validator: English messages with property paths → user language.
        details = translateValidationMessages(resp.message, locale);
        message = details.join('; ');
      } else {
        message = resp.message || this.getLocalizedMessage(status, locale);
      }
    } else if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
    } else {
      message = this.getLocalizedMessage(status, locale);
    }

    response.status(status).json({
      statusCode: status,
      message,
      details,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }

  /**
   * One error line per failed request: method, path without the query
   * string, status, and the stack. Never the request body or headers.
   */
  private logServerError(
    request: Request,
    status: number,
    exception: unknown,
  ): void {
    const reason =
      exception instanceof Error ? exception.message : String(exception);
    this.logger.error(
      `${request.method} ${pathForLog(request.url)} → ${status}: ${reason}`,
      exception instanceof Error ? exception.stack : undefined,
    );
  }

  private getLocalizedMessage(status: number, locale: string): string {
    const key = HttpStatus[status] || 'INTERNAL_SERVER_ERROR';
    const localized =
      ERROR_MESSAGES[key] || ERROR_MESSAGES['INTERNAL_SERVER_ERROR'];
    return localized?.[locale] || 'An error occurred';
  }
}
