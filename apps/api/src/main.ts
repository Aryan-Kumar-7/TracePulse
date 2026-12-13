import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import fastifyCookie from '@fastify/cookie';
import { AppModule } from './app.module';
import { AuthConfig, createCorsOriginValidator } from './config/auth.config';
import { AllExceptionsFilter } from './common/all-exceptions.filter';

async function bootstrap() {
  const logger = new Logger('TracePulseGateway');

  process.on('unhandledRejection', (reason: unknown) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    logger.error(`Unhandled Promise Rejection: ${err.message}`, err.stack);
  });

  process.on('uncaughtException', (err: Error) => {
    logger.error(`Uncaught Exception: ${err.message}`, err.stack);
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      bodyLimit: 10 * 1024 * 1024, // 10MB payload limit for high-volume trace batches
    }),
    { rawBody: true },
  );

  // Enable NestJS lifecycle shutdown hooks so OnModuleDestroy runs cleanly on SIGTERM/SIGINT
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const authConfig = configService.getOrThrow<AuthConfig>('auth');

  // Register cookie parser for secure HttpOnly JWT session tokens
  await app.register(fastifyCookie as any, {
    secret: authConfig.cookieSecret,
  });

  // Enable CORS strictly for explicitly allowlisted trusted origins
  app.enableCors({
    origin: createCorsOriginValidator(authConfig.corsAllowedOrigins),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-TracePulse-Api-Key',
      'x-tracepulse-key',
    ],
  });

  app.useGlobalFilters(new AllExceptionsFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const port = configService.get<number>('port', 4000);
  await app.listen(port, '0.0.0.0');

  logger.log(`🚀 TracePulse Ingestion Gateway running on http://localhost:${port}`);
  logger.log(`📡 OTLP Standard Endpoint: POST http://localhost:${port}/v1/traces`);
  logger.log(`🩺 Healthcheck Endpoint:  GET  http://localhost:${port}/health`);
}

bootstrap().catch((err) => {
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});
