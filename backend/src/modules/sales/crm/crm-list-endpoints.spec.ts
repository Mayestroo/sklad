import { NotFoundException } from '@nestjs/common';
import { CrmService } from './crm.service';

/** Endpoints the mobile app relies on: deal list filters, one deal, per-stage summary. */
describe('CrmService list, card and summary', () => {
  const prisma = {
    deal: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      groupBy: jest.fn(),
    },
  };
  const service = new CrmService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('filters by stage, customer and title/customer search, paged only on request', async () => {
    await service.findDeals('tenant-1', {
      stage: 'PROPOSAL',
      counterpartyId: 'cp-1',
      search: ' Opt ',
      limit: 20,
      page: 2,
    });
    expect(prisma.deal.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        tenantId: 'tenant-1',
        stage: 'PROPOSAL',
        counterpartyId: 'cp-1',
        OR: [
          { title: { contains: 'Opt', mode: 'insensitive' } },
          { counterparty: { name: { contains: 'Opt', mode: 'insensitive' } } },
        ],
      },
      skip: 20,
      take: 20,
    });

    await service.findDeals('tenant-1');
    const call = prisma.deal.findMany.mock.calls[1][0];
    expect(call.where).toEqual({ tenantId: 'tenant-1' });
    expect(call.take).toBeUndefined();
  });

  it('reads one deal within the tenant only', async () => {
    prisma.deal.findFirst.mockResolvedValueOnce({ id: 'd-1' });
    await expect(service.findDeal('tenant-1', 'd-1')).resolves.toEqual({
      id: 'd-1',
    });
    expect(prisma.deal.findFirst.mock.calls[0][0].where).toEqual({
      id: 'd-1',
      tenantId: 'tenant-1',
    });
    prisma.deal.findFirst.mockResolvedValueOnce(null);
    await expect(service.findDeal('tenant-1', 'd-x')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('summarises every stage with amounts per currency, never summed across currencies', async () => {
    prisma.deal.groupBy.mockResolvedValueOnce([
      {
        stage: 'LEAD',
        currency: 'UZS',
        _count: { _all: 2 },
        _sum: { amount: 3_000_000 },
      },
      {
        stage: 'LEAD',
        currency: 'USD',
        _count: { _all: 1 },
        _sum: { amount: 500 },
      },
      {
        stage: 'LEAD',
        currency: null,
        _count: { _all: 1 },
        _sum: { amount: 0 },
      },
      {
        stage: 'WON',
        currency: 'USD',
        _count: { _all: 1 },
        _sum: { amount: 1200 },
      },
    ]);
    const summary = await service.summary('tenant-1');
    expect(prisma.deal.groupBy.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
    });
    expect(summary.map((s) => s.stage)).toEqual([
      'LEAD',
      'QUALIFICATION',
      'PROPOSAL',
      'NEGOTIATION',
      'WON',
      'LOST',
    ]);
    expect(summary[0]).toEqual({
      stage: 'LEAD',
      count: 4,
      totals: [
        { currency: 'USD', amount: 500 },
        { currency: 'UZS', amount: 3_000_000 },
      ],
    });
    expect(summary[1]).toEqual({
      stage: 'QUALIFICATION',
      count: 0,
      totals: [],
    });
    expect(summary[4].totals).toEqual([{ currency: 'USD', amount: 1200 }]);
  });
});
