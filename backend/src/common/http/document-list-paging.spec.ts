import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FilterPurchaseReceiptsDto } from '../../modules/purchases/dto/filter-purchase-receipts.dto';
import { SalesInvoicesService } from '../../modules/sales/invoices/sales-invoices.service';
import { PurchasesService } from '../../modules/purchases/purchases.service';
import { StockTransfersService } from '../../modules/inventory/transfers/stock-transfers.service';
import { InventoryDocumentsService } from '../../modules/inventory/documents/inventory-documents.service';

jest.mock('../sequences/document-sequence');

/**
 * Document lists grow without bound, so their list screens page on the
 * server: with `limit` the API answers `{ data, total, page, limit }`, the
 * total counted with the same filters as the page. Without `limit` the old
 * plain array stays (pickers and existing callers).
 */
type Delegate = { findMany: jest.Mock; count: jest.Mock };

const cases: Array<{
  name: string;
  model: string;
  list: (prisma: Record<string, Delegate>, filters: object) => Promise<unknown>;
  filters: object;
  where: object;
}> = [
  {
    name: 'sales invoices',
    model: 'salesInvoice',
    list: (prisma, filters) =>
      new SalesInvoicesService(
        prisma as never,
        {} as never,
        {} as never,
      ).findAll('t-1', filters),
    filters: { status: 'POSTED' },
    where: { tenantId: 't-1', status: 'POSTED' },
  },
  {
    name: 'purchase receipts',
    model: 'purchaseReceipt',
    list: (prisma, filters) =>
      new PurchasesService(
        prisma as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      ).findAllReceipts('t-1', filters),
    // paymentStatus used to be stripped by the whitelist and ignored.
    filters: { status: 'POSTED', paymentStatus: 'UNPAID' },
    where: { tenantId: 't-1', status: 'POSTED', paymentStatus: 'UNPAID' },
  },
  {
    name: 'stock transfers',
    model: 'stockTransfer',
    list: (prisma, filters) =>
      new StockTransfersService(
        prisma as never,
        {} as never,
        {} as never,
      ).findAllByTenant('t-1', filters),
    filters: { status: 'IN_TRANSIT' },
    where: { tenantId: 't-1', status: 'IN_TRANSIT' },
  },
  {
    name: 'inventory documents',
    model: 'inventoryDocument',
    list: (prisma, filters) =>
      new InventoryDocumentsService(
        prisma as never,
        {} as never,
        {} as never,
      ).findAllByTenant('t-1', filters),
    filters: { type: 'WRITE_OFF' },
    where: { tenantId: 't-1', docType: 'WRITE_OFF' },
  },
];

describe.each(cases)('$name list paging', ({ model, list, filters, where }) => {
  const setup = () => {
    const delegate: Delegate = {
      findMany: jest.fn().mockResolvedValue([{ id: 'd-1' }]),
      count: jest.fn().mockResolvedValue(73),
    };
    return { delegate, prisma: { [model]: delegate } };
  };

  it('with a limit, returns one page and the total under the same filters', async () => {
    const { delegate, prisma } = setup();

    const result = await list(prisma, { ...filters, page: 2, limit: 25 });

    expect(result).toEqual({
      data: [{ id: 'd-1' }],
      total: 73,
      page: 2,
      limit: 25,
    });
    const args = delegate.findMany.mock.calls[0][0];
    expect(args).toMatchObject({
      where,
      skip: 25,
      take: 25,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    expect(delegate.count).toHaveBeenCalledWith({ where: args.where });
  });

  it('without a limit, returns the whole list as before and does not count', async () => {
    const { delegate, prisma } = setup();

    const result = await list(prisma, filters);

    expect(result).toEqual([{ id: 'd-1' }]);
    const args = delegate.findMany.mock.calls[0][0];
    expect(args).not.toHaveProperty('take');
    expect(args.where).toEqual(where);
    expect(delegate.count).not.toHaveBeenCalled();
  });
});

describe('purchase receipts payment filter', () => {
  const validate = (query: object) =>
    validateSync(plainToInstance(FilterPurchaseReceiptsDto, query), {
      whitelist: true,
    });

  it('keeps a valid payment status in the query', () => {
    const dto = plainToInstance(FilterPurchaseReceiptsDto, {
      paymentStatus: 'PARTIALLY_PAID',
    });
    expect(validateSync(dto, { whitelist: true })).toHaveLength(0);
    expect(dto.paymentStatus).toBe('PARTIALLY_PAID');
  });

  it('refuses an unknown payment status', () => {
    expect(validate({ paymentStatus: 'SOMETIMES' }).length).toBeGreaterThan(0);
  });
});

describe('inventory documents per type', () => {
  it('counts the whole tenant list per type, with 0 for a missing type', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { docType: 'INBOUND', _count: { _all: 120 } },
      { docType: 'STOCKTAKING', _count: { _all: 3 } },
    ]);
    const service = new InventoryDocumentsService(
      { inventoryDocument: { groupBy } } as never,
      {} as never,
      {} as never,
    );

    await expect(service.countByType('t-1')).resolves.toEqual({
      INBOUND: 120,
      OUTBOUND: 0,
      STOCKTAKING: 3,
      TRANSFER: 0,
    });
    expect(groupBy).toHaveBeenCalledWith({
      by: ['docType'],
      where: { tenantId: 't-1' },
      _count: { _all: true },
    });
  });
});
