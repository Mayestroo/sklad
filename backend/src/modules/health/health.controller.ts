import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../../common/prisma';

/**
 * Liveness/readiness probe for load balancers and uptime monitors. Answers
 * 503 when the database is unreachable, so the instance is taken out of
 * rotation instead of serving errors behind a green check.
 */
@Controller('api')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  async health(@Res({ passthrough: true }) res: Response) {
    let database: 'ok' | 'error' = 'ok';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'error';
    }

    const healthy = database === 'ok';
    res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: healthy ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      services: { database },
    };
  }
}
