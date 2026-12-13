import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ArgumentsHost,
  BadRequestException,
  HttpStatus,
} from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createMockHost(url = '/v1/test', method = 'GET') {
  const send = vi.fn();
  const status = vi.fn().mockReturnValue({ send });
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ url, method }),
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, send };
}

describe('AllExceptionsFilter', () => {
  const prevEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = prevEnv;
    vi.restoreAllMocks();
  });

  it('formats NestJS HttpException with validation array messages cleanly', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, send } = createMockHost('/v1/auth/register', 'POST');

    filter.catch(
      new BadRequestException(['email must be an email', 'password too short']),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        error: 'Bad Request',
        message: ['email must be an email', 'password too short'],
        path: '/v1/auth/register',
      }),
    );
  });

  it('maps Prisma P2002 unique constraint errors to 409 without leaking SQL/schema details', () => {
    process.env.NODE_ENV = 'production';
    const filter = new AllExceptionsFilter();
    const { host, status, send } = createMockHost('/v1/projects', 'POST');

    const prismaErr = Object.assign(
      new Error('Unique constraint failed on the fields: (`slug`)'),
      {
        name: 'PrismaClientKnownRequestError',
        code: 'P2002',
        clientVersion: '6.3.0',
      },
    );

    filter.catch(prismaErr, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    const body = send.mock.calls[0][0];
    expect(body).toEqual(
      expect.objectContaining({
        statusCode: 409,
        error: 'Conflict',
        message: 'A record with this unique value already exists.',
        path: '/v1/projects',
      }),
    );
    expect(JSON.stringify(body)).not.toContain('PrismaClient');
    expect(JSON.stringify(body)).not.toContain('slug');
  });

  it('masks raw ClickHouse DB::Exception and unexpected errors without leaking stack traces', () => {
    process.env.NODE_ENV = 'production';
    const filter = new AllExceptionsFilter();
    const { host, status, send } = createMockHost('/v1/traces-view/search', 'GET');

    const chErr = Object.assign(
      new Error('DB::Exception: Unknown table expression identifier default.spans'),
      { name: 'ClickHouseError' },
    );

    filter.catch(chErr, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    const body = send.mock.calls[0][0];
    expect(body.message).toBe('Telemetry storage service is temporarily unavailable.');
    expect(body).not.toHaveProperty('stack');
    expect(JSON.stringify(body)).not.toContain('DB::Exception');
  });

  it('returns 500 with sanitized message for unexpected runtime errors', () => {
    process.env.NODE_ENV = 'production';
    const filter = new AllExceptionsFilter();
    const { host, status, send } = createMockHost('/v1/incidents/123', 'GET');

    filter.catch(new TypeError('Cannot read properties of undefined (reading id)'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = send.mock.calls[0][0];
    expect(body.statusCode).toBe(500);
    expect(body.message).toBe('An unexpected internal error occurred.');
    expect(body).not.toHaveProperty('stack');
  });
});
