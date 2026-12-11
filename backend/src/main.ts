import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { configureTrustProxy } from './common/rate-limit/rate-limit';
import { frontendUrl } from './common/config/required-env';
import { createAppLogger } from './common/logging/app-logger';

const DEFAULT_PORT = 3001;

/** Swagger is public API documentation: off in production unless asked for. */
function swaggerEnabled(config: ConfigService): boolean {
  const flag = config.get<string>('SWAGGER_ENABLED');
  if (flag !== undefined && flag !== '') return flag === 'true';
  return config.get<string>('NODE_ENV') !== 'production';
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // JSON lines in production (LOG_FORMAT / LOG_LEVEL override).
    logger: createAppLogger(process.env),
  });
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  // On SIGTERM/SIGINT (deploys, container stop) run onModuleDestroy and
  // onApplicationShutdown, so the pg pool and Redis connection close cleanly.
  app.enableShutdownHooks();

  // Client IP for rate limiting when running behind a reverse proxy
  configureTrustProxy(app, configService.get<string>('TRUST_PROXY'));

  // Security
  app.use(helmet());

  // CORS
  app.enableCors({
    origin: frontendUrl(configService),
    credentials: true,
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  // Global exception filter (bilingual error messages)
  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger API Documentation
  const docsEnabled = swaggerEnabled(configService);
  if (docsEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Sklad API')
      .setDescription(
        'Multi-tenant inventory, sales, purchases and accounting API (Uzbek / Russian)',
      )
      .setVersion(process.env.npm_package_version ?? '1.0.0')
      .addBearerAuth()
      .addApiKey(
        { type: 'apiKey', name: 'X-Tenant-Id', in: 'header' },
        'tenant-id',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port =
    configService.get<string>('PORT') ||
    configService.get<string>('APP_PORT') ||
    DEFAULT_PORT;
  await app.listen(port, '0.0.0.0');

  logger.log(`API listening on port ${port}`);
  if (docsEnabled) logger.log(`Swagger docs at /api/docs`);
}

void bootstrap();
