import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { configureTrustProxy } from './common/rate-limit/rate-limit';
import { createAppLogger } from './common/logging/app-logger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // JSON lines in production (LOG_FORMAT / LOG_LEVEL override).
    logger: createAppLogger(process.env),
  });
  const configService = app.get(ConfigService);

  // On SIGTERM/SIGINT (deploys, container stop) run onModuleDestroy and
  // onApplicationShutdown, so the pg pool and Redis connection close cleanly.
  app.enableShutdownHooks();

  // Client IP for rate limiting when running behind a reverse proxy
  configureTrustProxy(app, configService.get<string>('TRUST_PROXY'));

  // Security
  app.use(helmet());

  // CORS
  app.enableCors({
    origin: configService.get<string>('FRONTEND_URL', 'http://localhost:3000'),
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
  const swaggerConfig = new DocumentBuilder()
    .setTitle('CRM SaaS Platform API')
    .setDescription(
      'Multi-tenant SaaS platform API — Warehouse, Sales/CRM, and Accounting (Bilingual UZ/RU)',
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .addApiKey(
      { type: 'apiKey', name: 'X-Tenant-Id', in: 'header' },
      'tenant-id',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port =
    configService.get<string>('PORT') ||
    configService.get<string>('APP_PORT') ||
    3001;
  await app.listen(port, '0.0.0.0');

  console.log(`🚀 Backend running on http://localhost:${port}`);
  console.log(`📚 Swagger docs: http://localhost:${port}/api/docs`);
}

void bootstrap();
