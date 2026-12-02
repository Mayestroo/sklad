import { NotFoundException } from '@nestjs/common';
import { SalesInvoicesService } from './sales-invoices.service';

jest.mock('../../../common/sequences/document-sequence');

/** Endpoints the mobile app relies on: filtered returns list, removing one price from a price list. */
describe('SalesInvoicesService returns list filters', () => {
  const prisma = { salesReturn: { findMany: jest.fn().mockResolvedValue([]) } };
  const service = new SalesInvoicesService(
    prisma as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('filters by status, customer and a search over number, customer and invoice', async () => {
    await service.findAllReturns('tenant-1', {
      status: 'DRAFT',
      counterpartyId: 'cp-1',
      search: ' VZ-1 ',
    });
    expect(prisma.salesReturn.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
      status: 'DRAFT',
      counterpartyId: 'cp-1',
      OR: [
        { returnNumber: { contains: 'VZ-1', mode: 'insensitive' } },
        { counterparty: { name: { contains: 'VZ-1', mode: 'insensitive' } } },
        {
          invoice: { invoiceNumber: { contains: 'VZ-1', mode: 'insensitive' } },
        },
      ],
    });
  });

  it('pages the list only when a limit is asked', async () => {
    await service.findAllReturns('tenant-1', { limit: 50, page: 2 });
    expect(prisma.salesReturn.findMany.mock.calls[0][0]).toMatchObject({
      skip: 50,
      take: 50,
    });
  });

  it('lists everything of the tenant without filters', async () => {
    await service.findAllReturns('tenant-1');
    expect(prisma.salesReturn.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
    });
  });
});

describe('SalesInvoicesService.removeProductPrice', () => {
  const prisma = {
    priceList: { findFirst: jest.fn() },
    productPrice: { deleteMany: jest.fn() },
  };
  const service = new SalesInvoicesService(
    prisma as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('deletes the price of one product in a list of the tenant', async () => {
    prisma.priceList.findFirst.mockResolvedValue({ id: 'pl-1' });
    prisma.productPrice.deleteMany.mockResolvedValue({ count: 1 });
    await expect(
      service.removeProductPrice('tenant-1', 'pl-1', 'p-1'),
    ).resolves.toEqual({ removed: 1 });
    expect(prisma.priceList.findFirst.mock.calls[0][0].where).toEqual({
      id: 'pl-1',
      tenantId: 'tenant-1',
    });
    expect(prisma.productPrice.deleteMany).toHaveBeenCalledWith({
      where: {
        priceListId: 'pl-1',
        productId: 'p-1',
        priceList: { tenantId: 'tenant-1' },
      },
    });
  });

  it('refuses a list of another tenant without deleting anything', async () => {
    prisma.priceList.findFirst.mockResolvedValue(null);
    await expect(
      service.removeProductPrice('tenant-1', 'pl-x', 'p-1'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.productPrice.deleteMany).not.toHaveBeenCalled();
  });

  it('reports a product that has no price in the list', async () => {
    prisma.priceList.findFirst.mockResolvedValue({ id: 'pl-1' });
    prisma.productPrice.deleteMany.mockResolvedValue({ count: 0 });
    await expect(
      service.removeProductPrice('tenant-1', 'pl-1', 'p-2'),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('SalesInvoicesService.findPriceList', () => {
  const prisma = { priceList: { findFirst: jest.fn() } };
  const service = new SalesInvoicesService(
    prisma as never,
    {} as never,
    {} as never,
  );

  it('reads one list of the tenant with light prices', async () => {
    prisma.priceList.findFirst.mockResolvedValueOnce({
      id: 'pl-1',
      prices: [],
    });
    await expect(
      service.findPriceList('tenant-1', 'pl-1'),
    ).resolves.toMatchObject({ id: 'pl-1' });
    expect(prisma.priceList.findFirst).toHaveBeenCalledWith({
      where: { id: 'pl-1', tenantId: 'tenant-1' },
      include: {
        prices: { select: { id: true, productId: true, price: true } },
      },
    });
  });

  it('refuses a list of another tenant', async () => {
    prisma.priceList.findFirst.mockResolvedValueOnce(null);
    await expect(service.findPriceList('tenant-1', 'pl-x')).rejects.toThrow(
      NotFoundException,
    );
  });
});
