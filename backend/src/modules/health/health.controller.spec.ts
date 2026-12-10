import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import type { PrismaService } from '../../common/prisma';
import { HealthController } from './health.controller';

function setup(queryRaw: jest.Mock) {
  const controller = new HealthController({
    $queryRaw: queryRaw,
  } as unknown as PrismaService);
  const res = { status: jest.fn() };
  res.status.mockReturnValue(res);
  return { controller, res, response: res as unknown as Response };
}

describe('HealthController', () => {
  it('answers 200 ok when the database responds', async () => {
    const { controller, res, response } = setup(
      jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    );

    const body = await controller.health(response);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(body).toMatchObject({
      status: 'ok',
      services: { database: 'ok' },
    });
  });

  it('answers 503 when the database is unreachable', async () => {
    const { controller, res, response } = setup(
      jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED')),
    );

    const body = await controller.health(response);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(body).toMatchObject({
      status: 'error',
      services: { database: 'error' },
    });
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });
});
