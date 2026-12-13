import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';

export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string | string[];
  timestamp: string;
  path: string;
}

const HTTP_STATUS_LABELS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

function getStatusLabel(status: number): string {
  return HTTP_STATUS_LABELS[status] || (status >= 500 ? 'Internal Server Error' : 'Request Error');
}

function isPrismaError(err: unknown): err is { code?: string; name?: string; clientVersion?: string } {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as Record<string, unknown>;
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  return (
    name.startsWith('PrismaClient') ||
    (typeof candidate.code === 'string' &&
      /^P\d{4}$/.test(candidate.code) &&
      typeof candidate.clientVersion === 'string')
  );
}

function isClickHouseOrDriverError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as Record<string, unknown>;
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const msg = typeof candidate.message === 'string' ? candidate.message : '';
  return (
    name === 'ClickHouseError' ||
    typeof candidate.type === 'string' && msg.includes('DB::Exception') ||
    msg.includes('ClickHouse') ||
    msg.includes('DB::Exception')
  );
}

/**
 * Global exception filter enforcing consistent JSON error responses across Fastify/NestJS
 * and ensuring raw Prisma, ClickHouse, or internal stack traces never leak to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const reply = ctx.getResponse<FastifyReply>();

    const path =
      (request as any)?.url ||
      (request as any)?.raw?.url ||
      '/';
    const method = (request as any)?.method || 'UNKNOWN';
    const isProduction = process.env.NODE_ENV === 'production';

    const normalized = this.normalizeException(exception, isProduction);

    if (normalized.statusCode >= 500) {
      const errObj = exception instanceof Error ? exception : undefined;
      this.logger.error(
        `${method} ${path} -> ${normalized.statusCode}: ${errObj?.message || String(exception)}`,
        errObj?.stack,
      );
    } else if (normalized.statusCode >= 400) {
      this.logger.debug(
        `${method} ${path} -> ${normalized.statusCode}: ${
          Array.isArray(normalized.message)
            ? normalized.message.join('; ')
            : normalized.message
        }`,
      );
    }

    const body: ApiErrorResponse = {
      statusCode: normalized.statusCode,
      error: normalized.error,
      message: normalized.message,
      timestamp: new Date().toISOString(),
      path,
    };

    if (typeof (reply as any)?.status === 'function') {
      reply.status(normalized.statusCode).send(body);
    } else if (typeof (reply as any)?.code === 'function') {
      (reply as any).code(normalized.statusCode).send(body);
    }
  }

  private normalizeException(
    exception: unknown,
    isProduction: boolean,
  ): { statusCode: number; error: string; message: string | string[] } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const response = exception.getResponse();

      let message: string | string[] = exception.message || getStatusLabel(statusCode);
      let error = getStatusLabel(statusCode);

      if (typeof response === 'string') {
        message = response;
      } else if (response && typeof response === 'object') {
        const resObj = response as Record<string, unknown>;
        if (typeof resObj.error === 'string' && resObj.error.trim()) {
          error = resObj.error;
        }
        if (Array.isArray(resObj.message)) {
          message = resObj.message.map(String);
        } else if (typeof resObj.message === 'string' && resObj.message.trim()) {
          message = resObj.message;
        }
      }

      if (statusCode >= 500 && isProduction && statusCode === HttpStatus.INTERNAL_SERVER_ERROR) {
        message = 'An internal server error occurred.';
      }

      return { statusCode, error, message };
    }

    if (isPrismaError(exception)) {
      switch (exception.code) {
        case 'P2002':
          return {
            statusCode: HttpStatus.CONFLICT,
            error: 'Conflict',
            message: 'A record with this unique value already exists.',
          };
        case 'P2025':
          return {
            statusCode: HttpStatus.NOT_FOUND,
            error: 'Not Found',
            message: 'Requested record was not found.',
          };
        case 'P2003':
          return {
            statusCode: HttpStatus.BAD_REQUEST,
            error: 'Bad Request',
            message: 'Invalid reference to a related resource.',
          };
        default:
          return {
            statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
            error: 'Internal Server Error',
            message: 'A database operation failed.',
          };
      }
    }

    if (isClickHouseOrDriverError(exception)) {
      return {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'Service Unavailable',
        message: 'Telemetry storage service is temporarily unavailable.',
      };
    }

    // Handle Fastify parser / payload errors (e.g. invalid JSON, body too large)
    if (exception && typeof exception === 'object') {
      const rawStatus = (exception as Record<string, unknown>).statusCode;
      if (typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 500) {
        const msg =
          typeof (exception as Record<string, unknown>).message === 'string'
            ? ((exception as Record<string, unknown>).message as string)
            : getStatusLabel(rawStatus);
        return {
          statusCode: rawStatus,
          error: getStatusLabel(rawStatus),
          message: msg,
        };
      }
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: isProduction
        ? 'An unexpected internal error occurred.'
        : 'An unexpected internal error occurred.',
    };
  }
}
