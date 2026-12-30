import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { DashboardCacheService } from '../../dashboard/dashboard-cache.service';
import { readCompanySettings } from '../../../common/utils/company-settings';
import { translatableText } from '../../../common/utils/translatable-text';
import { PrismaService } from '../../../common/prisma';
import { StockReservationService } from '../../inventory/stock-reservation/stock-reservation.service';
import { CreateSalesOrderDto } from '../dto/create-sales-order.dto';
import { FilterSalesOrdersDto } from '../dto/filter-sales-orders.dto';
import { DispatchSalesOrderDto } from '../dto/dispatch-sales-order.dto';
import {
  Prisma,
  SalesOrderStatus,
  PaymentCondition,
  ProductionOrderStatus,
  SalesDocStatus,
  SalesPaymentStatus,
  SalesReturnStatus,
  CounterpartySettlementSide,
  SettlementAllocationTarget,
} from '@prisma/client';
import {
  isAdmin,
  isManagerOrAbove,
  isWarehouseOrAbove,
} from '../../../common/utils/roles.util';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import {
  SUPPORTED_CURRENCIES,
  isSupportedCurrency,
} from '../../../common/validators/currency.validator';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import { SettlementAllocationService } from '../../settlements/settlement-allocation.service';
import {
  calculateIncrementalLineAmounts,
  calculateSalesDocumentTotals,
  calculateSalesLineAmounts,
  sumSalesDocumentTotals,
  grossProfitInUzs,
} from '../sales-calculations';
import { JournalService } from '../../accounting/journal/journal.service';
import { consumeFifoBatches } from '../../inventory/fifo/fifo-batches';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { LEDGER_CURRENCY } from '../../../../../shared/constants/currency';
import {
  computeOrderPaymentMetrics,
  computeOrderShippingMetrics,
  computeDeliveryOverdue,
  sumOrderEffectivePayments,
  ORDER_TERMINAL_STATUSES,
  ORDER_INACTIVE_STATUSES,
  findTransitionRule,
} from '../../../../../shared/sales/order-status';

type FullSalesOrder = Prisma.SalesOrderGetPayload<{
  include: {
    counterparty: true;
    priceList: true;
    warehouse: true;
    assignedSeller: { select: { id: true; firstName: true; lastName: true } };
    createdBy: { select: { id: true; firstName: true; lastName: true } };
    items: {
      include: {
        product: true;
        productionOrders: true;
      };
    };
    productionOrders: {
      include: {
        product: true;
        assignedTo: { select: { id: true; firstName: true; lastName: true } };
      };
    };
    payments: true;
    salesInvoices: {
      select: {
        id: true;
        invoiceNumber: true;
        status: true;
        totalAmount: true;
        totalCogs: true;
        grossProfit: true;
        createdAt: true;
      };
    };
    reservations: {
      include: {
        warehouse: true;
        product: true;
      };
    };
  };
}>;

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stockReservationService: StockReservationService,
    private readonly settlementService: CounterpartySettlementService,
    private readonly settlementAllocationService: SettlementAllocationService,
    private readonly journalService: JournalService,
    @Optional() private readonly dashboardCache?: DashboardCacheService,
  ) {}

  private invalidateDashboard(tenantId: string): void {
    this.dashboardCache?.invalidate(tenantId);
  }

  private async recordStatusHistory(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      orderId: string;
      fromStatus: SalesOrderStatus | null;
      toStatus: SalesOrderStatus;
      userId?: string | null;
      comment?: string | null;
    },
  ): Promise<void> {
    if (typeof tx.orderStatusHistory?.create === 'function') {
      await tx.orderStatusHistory.create({
        data: {
          tenantId: input.tenantId,
          orderId: input.orderId,
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          userId: input.userId ?? null,
          comment: input.comment ?? null,
        },
      });
    }
  }

  private async getSalesSettings(tenantId: string) {
    if (typeof this.prisma.company?.findUnique !== 'function') return {};
    const company = await this.prisma.company.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    return readCompanySettings(company?.settings).sales ?? {};
  }

  private hasRoleSlug(roles: string[], slug: string): boolean {
    const upper = slug.toUpperCase();
    return (roles || []).some(
      (r) => typeof r === 'string' && r.toUpperCase() === upper,
    );
  }

  private isSellerOnly(roles: string[]): boolean {
    if (!roles || roles.length === 0) return false;
    if (
      isAdmin(roles) ||
      isManagerOrAbove(roles) ||
      isWarehouseOrAbove(roles) ||
      this.hasRoleSlug(roles, 'cashier') ||
      this.hasRoleSlug(roles, 'accountant')
    ) {
      return false;
    }
    return (
      this.hasRoleSlug(roles, 'seller') ||
      this.hasRoleSlug(roles, 'sales_manager')
    );
  }

  // ─── NUMBER GENERATOR ──────────────────────────────────────────

  private async generateOrderNumber(tenantId: string): Promise<string> {
    return nextDocumentNumber(this.prisma, tenantId, 'SALES_ORDER');
  }

  // ─── DISPATCH GATE HELPER ──────────────────────────────────────

  private computeGateStatus(order: {
    paymentCondition: PaymentCondition;
    paidAmount: number | Prisma.Decimal | string;
    totalAmount: number | Prisma.Decimal | string;
    requiredPaymentPercent?: number | Prisma.Decimal | string | null;
  }): 'OPEN' | 'SATISFIED' | 'BYPASSED' {
    if (order.paymentCondition === PaymentCondition.CREDIT) return 'BYPASSED';
    const paid = Number(order.paidAmount);
    const total = Number(order.totalAmount);
    if (order.paymentCondition === PaymentCondition.PREPAID_100) {
      return paid >= total ? 'SATISFIED' : 'OPEN';
    }
    // PARTIAL
    const requiredPct = Number(order.requiredPaymentPercent || 0);
    const requiredAmount = (total * requiredPct) / 100;
    return paid >= requiredAmount ? 'SATISFIED' : 'OPEN';
  }

  private isGateSatisfied(order: {
    paymentCondition: PaymentCondition;
    paidAmount: number | Prisma.Decimal | string;
    totalAmount: number | Prisma.Decimal | string;
    requiredPaymentPercent?: number | Prisma.Decimal | string | null;
  }): boolean {
    return this.computeGateStatus(order) !== 'OPEN';
  }

  private buildOrderInclude() {
    return {
      counterparty: true,
      priceList: true,
      warehouse: true,
      assignedSeller: { select: { id: true, firstName: true, lastName: true } },
      createdBy: { select: { id: true, firstName: true, lastName: true } },
      items: {
        include: {
          product: true,
          productionOrders: true,
        },
      },
      productionOrders: {
        include: {
          product: true,
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      payments: {
        orderBy: { createdAt: 'desc' as const },
      },
      salesInvoices: {
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          paymentStatus: true,
          totalCogs: true,
          grossProfit: true,
          createdAt: true,
        },
      },
      reservations: {
        include: {
          warehouse: true,
          product: true,
        },
      },
    };
  }

  private startOfTodayUtc(): Date {
    const now = new Date();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
  }

  private buildOverdueWhere(): Prisma.SalesOrderWhereInput {
    return {
      deliveryDate: { lt: this.startOfTodayUtc() },
      status: {
        notIn: ORDER_TERMINAL_STATUSES as unknown as SalesOrderStatus[],
      },
    };
  }

  private enrichOrder(order: FullSalesOrder) {
    let hasBelowCost = false;
    const itemsWithComputed = (order.items || []).map((item) => {
      const qty = Number(item.quantity);
      const ready = Number(item.readyQty || 0);
      const shipped = Number(item.shippedQty || 0);
      const reserved = Number(item.reservedQty || 0);
      const cost = Number(item.product?.costPrice || 0);
      const effectivePrice =
        Number(item.unitPrice) * (1 - Number(item.discount || 0) / 100);
      const isBelowCost = cost > 0 && effectivePrice < cost;
      if (isBelowCost) hasBelowCost = true;

      return {
        ...item,
        unreadyQty: Math.max(0, qty - ready),
        remainingQty: Math.max(0, qty - shipped),
        reservedQty: reserved,
        shippedQty: shipped,
        isBelowCost,
      };
    });

    // Single source of truth for payment, shipping, and delivery status (TZ §3, §5, §6.3)
    const paymentMetrics = computeOrderPaymentMetrics({
      totalAmount: order.totalAmount,
      paidAmount: order.paidAmount,
      currency: order.currency,
    });
    const shippingMetrics = computeOrderShippingMetrics(order.items);
    const deliveryStatus = computeDeliveryOverdue(
      order.deliveryDate,
      order.status,
    );

    return {
      ...order,
      items: itemsWithComputed,
      paymentStatus: paymentMetrics.paymentStatus,
      remainingAmount: paymentMetrics.remainingAmount,
      debtAmount: paymentMetrics.debtAmount,
      overpaidAmount: paymentMetrics.overpaidAmount,
      paymentPercent: paymentMetrics.paymentPercent,
      shippingStatus: shippingMetrics.shippingStatus,
      totalQty: shippingMetrics.totalQty,
      totalShippedQty: shippingMetrics.totalShippedQty,
      remainingQty: shippingMetrics.remainingQty,
      isOverdue: deliveryStatus.isOverdue,
      daysOverdue: deliveryStatus.daysOverdue,
      daysUntilDue: deliveryStatus.daysUntilDue,
      hasBelowCost,
      gateStatus: this.computeGateStatus(order),
    };
  }

  // ─── LIST ──────────────────────────────────────────────────────

  async findAll(
    tenantId: string,
    filters: FilterSalesOrdersDto,
    userId?: string,
    userRoles?: string[],
  ) {
    const andConditions: Prisma.SalesOrderWhereInput[] = [];
    const where: Prisma.SalesOrderWhereInput = { tenantId };

    // TZ §13: seller-only users see only their own orders
    if (userId && userRoles && this.isSellerOnly(userRoles)) {
      andConditions.push({
        OR: [{ assignedSellerId: userId }, { createdById: userId }],
      });
    }

    if (filters.search) {
      where.OR = [
        { orderNumber: { contains: filters.search, mode: 'insensitive' } },
        {
          counterparty: {
            name: { contains: filters.search, mode: 'insensitive' },
          },
        },
        {
          counterparty: {
            phone: { contains: filters.search, mode: 'insensitive' },
          },
        },
        { deliveryAddress: { contains: filters.search, mode: 'insensitive' } },
        {
          salesInvoices: {
            some: {
              invoiceNumber: { contains: filters.search, mode: 'insensitive' },
            },
          },
        },
      ];
    }
    if (filters.counterpartyId) where.counterpartyId = filters.counterpartyId;
    if (filters.status) {
      where.status = filters.status;
    } else if (filters.statuses) {
      const validStatuses = new Set<string>(Object.values(SalesOrderStatus));
      const parsed = filters.statuses
        .split(',')
        .map((s) => s.trim())
        .filter((s) => validStatuses.has(s)) as SalesOrderStatus[];
      if (parsed.length > 0) {
        where.status = { in: parsed };
      }
    } else if (filters.activeOnly === 'true' || filters.activeOnly === '1') {
      where.status = {
        notIn: ORDER_INACTIVE_STATUSES as unknown as SalesOrderStatus[],
      };
    }

    if (filters.assignedSellerId)
      where.assignedSellerId = filters.assignedSellerId;
    if (filters.currency) where.currency = filters.currency;

    if (filters.dateFrom || filters.dateTo) {
      where.orderDate = {};
      if (filters.dateFrom) where.orderDate.gte = new Date(filters.dateFrom);
      if (filters.dateTo) where.orderDate.lte = new Date(filters.dateTo);
    }
    if (filters.deliveryDateFrom || filters.deliveryDateTo) {
      where.deliveryDate = {};
      if (filters.deliveryDateFrom)
        where.deliveryDate.gte = new Date(filters.deliveryDateFrom);
      if (filters.deliveryDateTo)
        where.deliveryDate.lte = new Date(filters.deliveryDateTo);
    }

    if (
      filters.overdue === 'true' ||
      filters.overdue === '1' ||
      filters.deliveryDue === 'overdue'
    ) {
      andConditions.push(this.buildOverdueWhere());
    } else if (filters.deliveryDue === 'today') {
      const start = this.startOfTodayUtc();
      const end = new Date(start.getTime() + 86_400_000);
      andConditions.push({
        deliveryDate: { gte: start, lt: end },
        status: {
          notIn: ORDER_TERMINAL_STATUSES as unknown as SalesOrderStatus[],
        },
      });
    } else if (filters.deliveryDue === 'this_week') {
      const start = this.startOfTodayUtc();
      const end = new Date(start.getTime() + 7 * 86_400_000);
      andConditions.push({
        deliveryDate: { gte: start, lt: end },
        status: {
          notIn: ORDER_TERMINAL_STATUSES as unknown as SalesOrderStatus[],
        },
      });
    }

    if (filters.shippingStatus === 'SHIPPED') {
      andConditions.push({
        status: { in: [SalesOrderStatus.SHIPPED, SalesOrderStatus.COMPLETED] },
      });
    } else if (filters.shippingStatus === 'PARTIALLY_SHIPPED') {
      andConditions.push({ status: SalesOrderStatus.PARTIALLY_SHIPPED });
    } else if (filters.shippingStatus === 'NOT_SHIPPED') {
      andConditions.push({
        status: {
          notIn: [
            SalesOrderStatus.PARTIALLY_SHIPPED,
            SalesOrderStatus.SHIPPED,
            SalesOrderStatus.COMPLETED,
          ],
        },
      });
    }

    if (filters.productId) {
      where.items = { some: { productId: filters.productId } };
    }

    // Payment status is derived from paidAmount vs totalAmount; filter in SQL so
    // that paging and total describe the same set of orders.
    const totalAmountField = this.prisma.salesOrder.fields.totalAmount;
    if (filters.paymentStatus === 'PAID') {
      where.totalAmount = { gt: 0 };
      where.paidAmount = { equals: totalAmountField };
    } else if (filters.paymentStatus === 'OVERPAID') {
      where.paidAmount = { gt: totalAmountField };
    } else if (filters.paymentStatus === 'PARTIALLY_PAID') {
      where.paidAmount = { gt: 0, lt: totalAmountField };
    } else if (filters.paymentStatus === 'UNPAID') {
      where.paidAmount = 0;
    } else if (filters.paymentStatus === 'PENDING') {
      andConditions.push({ status: { not: SalesOrderStatus.CANCELLED } });
      where.paidAmount = { lt: totalAmountField };
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const orders = await this.prisma.salesOrder.findMany({
      where,
      include: this.buildOrderInclude(),
      orderBy: { createdAt: 'desc' },
      skip: filters.skip || 0,
      take: filters.take || 50,
    });

    const total = await this.prisma.salesOrder.count({ where });

    const enriched = orders.map((o) => this.enrichOrder(o));

    return {
      data: enriched,
      total,
      page: Math.floor((filters.skip || 0) / (filters.take || 50)) + 1,
      pageSize: filters.take || 50,
    };
  }

  // ─── STATS / PIPELINE COUNTERS ────────────────────────────────

  /**
   * A customer's latest orders plus totals over ALL their orders. The totals
   * come from the database, not from the page of orders shown, and stay one
   * per currency (ADR 0023).
   */
  async findByCounterparty(tenantId: string, counterpartyId: string) {
    const [page, sums] = await Promise.all([
      this.findAll(tenantId, { counterpartyId }),
      this.prisma.salesOrder.groupBy({
        by: ['currency'],
        where: { tenantId, counterpartyId },
        _sum: { totalAmount: true },
        orderBy: { currency: 'asc' },
      }),
    ]);
    return {
      orders: page.data,
      summary: {
        totalOrders: page.total,
        totalsByCurrency: sums.map((row) => ({
          currency: row.currency,
          totalAmount: Number(row._sum.totalAmount ?? 0),
        })),
      },
    };
  }

  async getStats(tenantId: string) {
    const totalAmountField = this.prisma.salesOrder.fields.totalAmount;
    const [byStatus, financialsByCurrency, overdueCount, pendingRows] =
      await Promise.all([
        this.prisma.salesOrder.groupBy({
          by: ['status'],
          where: { tenantId },
          _count: { _all: true },
        }),
        this.prisma.salesOrder.groupBy({
          by: ['currency'],
          where: { tenantId, status: { not: SalesOrderStatus.CANCELLED } },
          _sum: { totalAmount: true, paidAmount: true },
          _count: { _all: true },
          orderBy: { currency: 'asc' },
        }),
        this.prisma.salesOrder.count({
          where: { tenantId, ...this.buildOverdueWhere() },
        }),
        this.prisma.salesOrder.groupBy({
          by: ['currency'],
          where: {
            tenantId,
            status: { not: SalesOrderStatus.CANCELLED },
            paidAmount: { lt: totalAmountField },
          },
          _sum: { totalAmount: true, paidAmount: true },
          _count: { _all: true },
          orderBy: { currency: 'asc' },
        }),
      ]);

    const counts = new Map(
      byStatus
        .filter((row) => row.status !== undefined)
        .map((row) => [row.status, row._count?._all ?? 0]),
    );
    const count = (...statuses: SalesOrderStatus[]) =>
      statuses.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0);
    const S = SalesOrderStatus;
    const finished: SalesOrderStatus[] = [S.SHIPPED, S.COMPLETED, S.CANCELLED];

    // Keep totals separated by currency (TZ §6.1, §6.3, ADR 0023).
    const totalsByCurrency = financialsByCurrency
      .filter((row) => typeof row.currency === 'string')
      .map((row) => {
        const totalAmount = Number(row._sum?.totalAmount ?? 0);
        const paidAmount = Number(row._sum?.paidAmount ?? 0);
        return {
          currency: row.currency,
          count: row._count?._all ?? 0,
          totalAmount,
          paidAmount,
          remainingAmount: Math.max(0, totalAmount - paidAmount),
        };
      });

    const pendingPaymentByCurrency = pendingRows
      .filter((row) => typeof row.currency === 'string')
      .map((row) => {
        const totalAmount = Number(row._sum?.totalAmount ?? 0);
        const paidAmount = Number(row._sum?.paidAmount ?? 0);
        return {
          currency: row.currency,
          count: row._count?._all ?? 0,
          remainingAmount: Math.max(0, totalAmount - paidAmount),
        };
      });

    const pendingPaymentCount = pendingPaymentByCurrency.reduce(
      (sum, row) => sum + row.count,
      0,
    );

    const totalOrdersAmount = totalsByCurrency.reduce(
      (sum, row) => sum + row.totalAmount,
      0,
    );
    const totalCollectedAmount = totalsByCurrency.reduce(
      (sum, row) => sum + row.paidAmount,
      0,
    );

    return {
      draft: count(S.DRAFT),
      new: count(S.NEW),
      pendingApproval: count(S.PENDING_APPROVAL),
      approved: count(S.APPROVED),
      accepted: count(S.ACCEPTED),
      processing: count(S.PROCESSING),
      sentToProduction: count(S.SENT_TO_PRODUCTION),
      inProduction: count(S.IN_PRODUCTION),
      partiallyReady: count(S.PARTIALLY_READY),
      ready: count(S.READY),
      awaitingPayment: count(S.AWAITING_PAYMENT),
      paymentConfirmed: count(S.PAYMENT_CONFIRMED),
      // Both statuses mean "ready to ship" (sales flow vs warehouse flow, ADR 0018)
      readyToShip: count(S.READY_TO_SHIP, S.READY_FOR_SHIPMENT),
      partiallyShipped: count(S.PARTIALLY_SHIPPED),
      shipped: count(S.SHIPPED),
      delivered: count(S.DELIVERED),
      completed: count(S.COMPLETED),
      cancelled: count(S.CANCELLED),
      activeOrders: count(
        ...Object.values(S).filter((status) => !finished.includes(status)),
      ),
      overdueCount,
      pendingPaymentCount,
      pendingPaymentByCurrency,
      totalsByCurrency,
      totalOrdersAmount,
      totalCollectedAmount,
      outstandingAmount: Math.max(0, totalOrdersAmount - totalCollectedAmount),
    };
  }

  async getDashboardStats(tenantId: string) {
    return this.getStats(tenantId);
  }

  // ─── FIND ONE ──────────────────────────────────────────────────

  async findOne(tenantId: string, id: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: this.buildOrderInclude(),
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');

    const [auditLogs, statusHistory, cpBalances] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: {
          tenantId,
          entityType: 'SalesOrder',
          entityId: id,
        },
        include: {
          user: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      typeof this.prisma.orderStatusHistory?.findMany === 'function'
        ? this.prisma.orderStatusHistory.findMany({
            where: { tenantId, orderId: id },
            include: {
              user: { select: { id: true, firstName: true, lastName: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      typeof this.prisma.counterpartyBalance?.findMany === 'function'
        ? this.prisma.counterpartyBalance.findMany({
            where: { tenantId, counterpartyId: order.counterpartyId },
            select: {
              currency: true,
              customerDebt: true,
              supplierDebt: true,
            },
          })
        : Promise.resolve([]),
    ]);

    return {
      ...this.enrichOrder(order),
      auditLogs,
      statusHistory,
      counterpartyBalancesByCurrency: (cpBalances ?? []).map((b) => ({
        currency: b.currency,
        customerDebt: Number(b.customerDebt ?? 0),
        supplierDebt: Number(b.supplierDebt ?? 0),
      })),
    };
  }

  // ─── CREATE ────────────────────────────────────────────────────

  /** Every order reserves and ships from one designated warehouse of its tenant (ADR 0018). */
  private async requireTenantWarehouse(
    tenantId: string,
    warehouseId: string | undefined,
  ) {
    if (!warehouseId) {
      throw new BadRequestException('Buyurtma uchun ombor tanlanishi shart');
    }
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId },
    });
    if (!warehouse) {
      throw new NotFoundException('Ombor topilmadi');
    }
  }

  async create(
    tenantId: string,
    userId: string,
    userRoles: string[],
    dto: CreateSalesOrderDto,
  ) {
    if (!dto.items?.length) {
      throw new BadRequestException(
        'Buyurtmada kamida bitta tovar tanlanishi shart',
      );
    }
    await this.requireTenantWarehouse(tenantId, dto.warehouseId);

    if (!dto.currency || !isSupportedCurrency(dto.currency)) {
      throw new BadRequestException(
        `Valyuta ko'rsatilishi shart va faqat quyidagilardan biri bo'lishi mumkin: ${SUPPORTED_CURRENCIES.join(', ')}`,
      );
    }

    let exchangeRate = 1;
    if (dto.currency !== LEDGER_CURRENCY) {
      if (
        dto.exchangeRate == null ||
        isNaN(Number(dto.exchangeRate)) ||
        Number(dto.exchangeRate) <= 0
      ) {
        throw new BadRequestException(
          "Xorijiy valyutada kurs (exchangeRate) 0 dan katta bo'lishi shart",
        );
      }
      exchangeRate = Number(dto.exchangeRate);
    }

    for (const item of dto.items) {
      const qty = Number(item.quantity);
      if (item.quantity == null || isNaN(qty) || qty <= 0) {
        throw new BadRequestException(
          "Buyurtma qatorida miqdor (quantity) 0 dan katta bo'lishi shart",
        );
      }
      const unitPrice = Number(item.unitPrice);
      if (item.unitPrice == null || isNaN(unitPrice) || unitPrice < 0) {
        throw new BadRequestException(
          "Buyurtma qatorida narx (unitPrice) 0 yoki undan katta bo'lishi shart",
        );
      }
      if (
        item.discount != null &&
        (isNaN(Number(item.discount)) ||
          Number(item.discount) < 0 ||
          Number(item.discount) > 100)
      ) {
        throw new BadRequestException(
          'Chegirma foizi 0 va 100 orasida bo‘lishi shart',
        );
      }
      if (
        item.vatRate != null &&
        (!Number.isFinite(Number(item.vatRate)) ||
          Number(item.vatRate) < 0 ||
          Number(item.vatRate) > 100)
      ) {
        throw new BadRequestException(
          'QQS stavkasi 0 va 100 orasida bo‘lishi shart',
        );
      }
    }

    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId,
      priceList: dto.priceListId,
      user: dto.assignedSellerId,
      product: dto.items.map((item) => item.productId),
    });

    const orderNumber = await this.generateOrderNumber(tenantId);

    let isAnyBelowCost = false;

    // Fetch products to verify pricing vs cost
    const productIds = dto.items.map((i) => i.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenantId },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const lineInputs = dto.items.map((item) => {
      const product = productMap.get(item.productId);
      const vatRate =
        item.vatRate !== undefined
          ? Number(item.vatRate)
          : Number(product?.vatRate ?? 0);
      return {
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discountPercent: Number(item.discount ?? 0),
        vatRate,
      };
    });
    const additionalChargeAmount = Number(dto.additionalChargeAmount ?? 0);
    const additionalChargeVatRate = Number(dto.additionalChargeVatRate ?? 12);
    let totals: ReturnType<typeof calculateSalesDocumentTotals>;
    try {
      totals = calculateSalesDocumentTotals(
        lineInputs,
        additionalChargeAmount,
        additionalChargeVatRate,
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : 'Buyurtma summalarini hisoblab bo‘lmadi',
      );
    }

    const preparedItems = dto.items.map((item, index) => {
      const qty = Number(item.quantity);
      const unitPrice = Number(item.unitPrice);
      const disc = Number(item.discount ?? 0);
      const vatRate = lineInputs[index].vatRate;
      const amounts = calculateSalesLineAmounts(lineInputs[index]);
      const prd = productMap.get(item.productId);
      // Catalog cost in UZS; a USD cost without a usable rate is unknown
      // (never converted at 1, ADR 0022) and gives no below-cost warning.
      const costRate =
        prd?.costPriceCurrency === 'USD'
          ? Number(prd.costPriceExchangeRate)
          : 1;
      const costInUzs =
        Number.isFinite(costRate) && costRate > 0
          ? Number(prd?.costPrice || 0) * costRate
          : 0;
      const orderToUzsRate = dto.currency === 'USD' ? exchangeRate : 1;
      const effectivePriceInUzs = (amounts.netAmount * orderToUzsRate) / qty;
      if (costInUzs > 0 && effectivePriceInUzs < costInUzs) {
        isAnyBelowCost = true;
      }

      return {
        productId: item.productId,
        quantity: qty,
        unitPrice: unitPrice,
        discount: disc,
        vatRate,
        vatAmount: amounts.vatAmount,
        totalPrice: amounts.totalAmount,
        reservedQty: 0,
        readyQty: 0,
        shippedQty: 0,
      };
    });

    const { subtotalAmount, discountAmount, vatAmount, totalAmount } = totals;

    // If caller explicitly requests DRAFT, keep as DRAFT without reserving stock (TZ §4.1).
    // Otherwise, below-cost orders by non-managers go to PENDING_APPROVAL.
    const initialStatus =
      dto.status === 'DRAFT'
        ? SalesOrderStatus.DRAFT
        : isAnyBelowCost && !isManagerOrAbove(userRoles)
          ? SalesOrderStatus.PENDING_APPROVAL
          : SalesOrderStatus.NEW;

    const order = await this.prisma.salesOrder.create({
      data: {
        tenantId,
        orderNumber,
        counterpartyId: dto.counterpartyId,
        currency: dto.currency,
        exchangeRate: exchangeRate,
        paymentCondition: dto.paymentCondition,
        requiredPaymentPercent:
          dto.paymentCondition === 'PARTIAL'
            ? dto.requiredPaymentPercent
            : null,
        deliveryDate: dto.deliveryDate ? new Date(dto.deliveryDate) : null,
        deliveryAddress: dto.deliveryAddress || null,
        comment: dto.comment || null,
        priceListId: dto.priceListId || null,
        warehouseId: dto.warehouseId,
        assignedSellerId: dto.assignedSellerId || null,
        createdById: userId,
        status: initialStatus,
        subtotalAmount,
        discountAmount,
        vatAmount,
        additionalChargeAmount: totals.additionalChargeAmount,
        additionalChargeVatRate,
        additionalChargeVatAmount: totals.additionalChargeVatAmount,
        totalAmount,
        paidAmount: 0,
        items: { create: preparedItems },
      },
      include: this.buildOrderInclude(),
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        entityType: 'SalesOrder',
        entityId: order.id,
        action: 'CREATE',
        newValue: {
          status: initialStatus,
          orderNumber,
          isBelowCost: isAnyBelowCost,
        },
      },
    });
    await this.recordStatusHistory(this.prisma, {
      tenantId,
      orderId: order.id,
      fromStatus: null,
      toStatus: initialStatus,
      userId,
      comment: dto.comment || null,
    });

    // Auto-reserve stock in the order's designated warehouse (skip for DRAFT, TZ §4.1)
    if (
      initialStatus !== SalesOrderStatus.DRAFT &&
      order.items &&
      order.items.length > 0
    ) {
      await this.stockReservationService.reserveStockForOrder(
        tenantId,
        order.id,
        dto.warehouseId,
        order.items.map((i) => ({
          orderItemId: i.id,
          productId: i.productId,
          quantity: Number(i.quantity),
        })),
      );
    }

    const refreshedOrder = await this.prisma.salesOrder.findFirst({
      where: { tenantId, id: order.id },
      include: this.buildOrderInclude(),
    });

    return this.enrichOrder(refreshedOrder || order);
  }

  // ─── UPDATE (only in NEW or PENDING_APPROVAL) ──────────────────

  async update(
    tenantId: string,
    userId: string,
    id: string,
    dto: Partial<CreateSalesOrderDto>,
  ) {
    // Fail fast with a clear message; the status is checked again under the lock.
    const current = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      select: { status: true },
    });
    if (!current) throw new NotFoundException('Buyurtma topilmadi');
    this.assertOrderEditable(current.status);
    if (dto.warehouseId !== undefined) {
      await this.requireTenantWarehouse(tenantId, dto.warehouseId);
    }
    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId,
      priceList: dto.priceListId,
      user: dto.assignedSellerId,
      product: dto.items?.map((item) => item.productId),
    });

    // F9: the header, lines, totals and stock reservations change in ONE
    // transaction (PrismaService default: 30 s timeout, as for posting), so a
    // failure part-way leaves the order exactly as it was.
    await this.prisma.$transaction(async (tx) => {
      // Lock the order row and re-check it is still editable: a concurrent edit
      // waits here, and an approval committed after the read above is seen.
      const [locked] = await tx.$queryRaw<{ status: SalesOrderStatus }[]>(
        Prisma.sql`
          SELECT "status" FROM "sales_orders"
          WHERE "id" = ${id} AND "tenant_id" = ${tenantId}
          FOR UPDATE
        `,
      );
      if (!locked) throw new NotFoundException('Buyurtma topilmadi');
      this.assertOrderEditable(locked.status);

      // Read the order under the lock: totals of a header-only edit are
      // computed from the lines as they are now, not from a stale read.
      const order = await tx.salesOrder.findFirst({
        where: { id, tenantId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Buyurtma topilmadi');

      const currency = dto.currency ?? order.currency;
      const exchangeRate =
        dto.exchangeRate !== undefined
          ? Number(dto.exchangeRate)
          : Number(order.exchangeRate);
      if (
        !SUPPORTED_CURRENCIES.includes(
          currency as (typeof SUPPORTED_CURRENCIES)[number],
        )
      ) {
        throw new BadRequestException(
          'Sotuv buyurtmasi valyutasi USD yoki UZS bo‘lishi kerak',
        );
      }
      if (
        currency !== LEDGER_CURRENCY &&
        (!Number.isFinite(exchangeRate) || exchangeRate <= 0)
      ) {
        throw new BadRequestException(
          'Xorijiy valyuta uchun 0 dan katta kursni kiriting',
        );
      }

      const replaceItems = Boolean(dto.items?.length);
      const warehouseId =
        dto.warehouseId !== undefined ? dto.warehouseId : order.warehouseId;
      // Checked before any write (it used to throw after the lines were replaced).
      if (replaceItems && !warehouseId) {
        throw new BadRequestException('Buyurtma uchun ombor tanlanishi shart');
      }

      const updateData: Prisma.SalesOrderUncheckedUpdateInput = {
        currency: dto.currency ?? undefined,
        exchangeRate:
          dto.exchangeRate !== undefined ? dto.exchangeRate : undefined,
        paymentCondition: dto.paymentCondition
          ? dto.paymentCondition
          : undefined,
        requiredPaymentPercent:
          dto.paymentCondition === 'PARTIAL'
            ? dto.requiredPaymentPercent
            : dto.paymentCondition
              ? null
              : undefined,
        // null clears the date; undefined leaves it as it is.
        deliveryDate:
          dto.deliveryDate === null
            ? null
            : dto.deliveryDate
              ? new Date(dto.deliveryDate)
              : undefined,
        deliveryAddress: dto.deliveryAddress,
        comment: dto.comment,
        priceListId:
          dto.priceListId !== undefined ? dto.priceListId : undefined,
        warehouseId: dto.warehouseId,
        assignedSellerId: dto.assignedSellerId,
      };

      const sourceItems = replaceItems && dto.items ? dto.items : order.items;
      const products = await tx.product.findMany({
        where: {
          tenantId,
          id: { in: sourceItems.map((item) => item.productId) },
        },
      });
      const productMap = new Map(
        products.map((product) => [product.id, product]),
      );
      const lineInputs = sourceItems.map((item) => ({
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discountPercent: Number(item.discount ?? 0),
        vatRate:
          item.vatRate !== undefined
            ? Number(item.vatRate)
            : Number(productMap.get(item.productId)?.vatRate ?? 0),
      }));
      const additionalChargeAmount = Number(
        dto.additionalChargeAmount ?? order.additionalChargeAmount ?? 0,
      );
      const additionalChargeVatRate = Number(
        dto.additionalChargeVatRate ?? order.additionalChargeVatRate ?? 12,
      );
      let totals: ReturnType<typeof calculateSalesDocumentTotals>;
      try {
        totals = calculateSalesDocumentTotals(
          lineInputs,
          additionalChargeAmount,
          additionalChargeVatRate,
        );
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error
            ? error.message
            : 'Buyurtma summalarini hisoblab bo‘lmadi',
        );
      }
      updateData.subtotalAmount = totals.subtotalAmount;
      updateData.discountAmount = totals.discountAmount;
      updateData.vatAmount = totals.vatAmount;
      updateData.additionalChargeAmount = totals.additionalChargeAmount;
      updateData.additionalChargeVatRate = additionalChargeVatRate;
      updateData.additionalChargeVatAmount = totals.additionalChargeVatAmount;
      updateData.totalAmount = totals.totalAmount;

      if (replaceItems && dto.items) {
        updateData.items = {
          create: dto.items.map((item, index) => {
            const amounts = calculateSalesLineAmounts(lineInputs[index]);
            return {
              productId: item.productId,
              quantity: Number(item.quantity),
              unitPrice: Number(item.unitPrice),
              discount: Number(item.discount ?? 0),
              vatRate: lineInputs[index].vatRate,
              vatAmount: amounts.vatAmount,
              totalPrice: amounts.totalAmount,
              reservedQty: 0,
              readyQty: 0,
              shippedQty: 0,
            };
          }),
        };
        // Existing reservations reference the old order items and must not
        // survive an edit; released and recreated in this same transaction.
        await this.stockReservationService.releaseOrderReservations(
          tenantId,
          id,
          tx,
        );
        await tx.salesOrderItem.deleteMany({
          where: { order: { tenantId }, orderId: id },
        });
      }

      const updated = await tx.salesOrder.update({
        where: { tenantId, id },
        data: updateData,
        include: { items: true },
      });

      if (replaceItems && warehouseId) {
        await this.stockReservationService.reserveStockForOrder(
          tenantId,
          id,
          warehouseId,
          updated.items.map((item) => ({
            orderItemId: item.id,
            productId: item.productId,
            quantity: Number(item.quantity),
          })),
          tx,
        );
      }
    });

    const refreshed = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: this.buildOrderInclude(),
    });
    if (!refreshed) throw new NotFoundException('Buyurtma topilmadi');
    return this.enrichOrder(refreshed);
  }

  private assertOrderEditable(status: SalesOrderStatus) {
    if (
      status !== SalesOrderStatus.DRAFT &&
      status !== SalesOrderStatus.NEW &&
      status !== SalesOrderStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        "Faqat 'Qoralama', 'Yangi' yoki 'Tasdiqlashda' statusidagi buyurtmani tahrirlash mumkin",
      );
    }
  }

  // ─── DELETE (only in NEW, PENDING_APPROVAL, or CANCELLED) ─────

  async delete(tenantId: string, userId: string, id: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: {
        salesInvoices: { select: { id: true, invoiceNumber: true } },
        productionOrders: { select: { id: true } },
        // A cancelled payment no longer ties the order down.
        payments: { where: { cancelledAt: null }, select: { id: true } },
      },
    });

    if (!order) {
      throw new NotFoundException('Buyurtma topilmadi');
    }

    if (order.salesInvoices.length > 0) {
      throw new BadRequestException(
        "Ushbu buyurtma bo'yicha sotuv fakturasi chiqarilgan, uni o'chirish mumkin emas",
      );
    }

    if (order.payments.length > 0) {
      throw new BadRequestException(
        "Ushbu buyurtma bo'yicha to'lovlar kiritilgan, uni o'chirish mumkin emas",
      );
    }

    if (order.productionOrders.length > 0) {
      throw new BadRequestException(
        "Ushbu buyurtma bo'yicha ishlab chiqarish topshiriqlari mavjud, uni o'chirish mumkin emas",
      );
    }

    const allowedStatuses: SalesOrderStatus[] = [
      SalesOrderStatus.NEW,
      SalesOrderStatus.PENDING_APPROVAL,
      SalesOrderStatus.ACCEPTED,
      SalesOrderStatus.PROCESSING,
      SalesOrderStatus.READY_FOR_SHIPMENT,
      SalesOrderStatus.READY_TO_SHIP,
      SalesOrderStatus.CANCELLED,
    ];

    if (!allowedStatuses.includes(order.status)) {
      throw new BadRequestException(
        "Faqat jo'natilmagan yoki bekor qilingan buyurtmalarni o'chirish mumkin",
      );
    }

    // Release stock reservations if any exist
    await this.stockReservationService.releaseOrderReservations(tenantId, id);

    // Delete order items
    await this.prisma.salesOrderItem.deleteMany({
      where: { order: { tenantId }, orderId: id },
    });

    await this.prisma.salesOrder.delete({
      where: { tenantId, id },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        entityType: 'SalesOrder',
        entityId: id,
        action: 'DELETE',
        oldValue: { orderNumber: order.orderNumber, status: order.status },
      },
    });

    return { success: true, message: "Buyurtma muvaffaqiyatli o'chirildi" };
  }

  // ─── STATUS TRANSITIONS ────────────────────────────────────────

  async transition(
    tenantId: string,
    userId: string,
    id: string,
    action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'SEND_TO_PRODUCTION' | 'CANCEL',
    userRoles: string[],
    comment?: string,
  ) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');

    const oldStatus = order.status;
    let newStatus: SalesOrderStatus;

    switch (action) {
      case 'SUBMIT': {
        if (
          order.status !== SalesOrderStatus.DRAFT &&
          order.status !== SalesOrderStatus.NEW
        ) {
          throw new BadRequestException(
            "Faqat 'Qoralama' yoki 'Yangi buyurtma' statusidagi buyurtmani topshirish mumkin",
          );
        }
        newStatus =
          order.status === SalesOrderStatus.DRAFT
            ? SalesOrderStatus.NEW
            : SalesOrderStatus.PENDING_APPROVAL;
        break;
      }
      case 'APPROVE': {
        const salesSettings = await this.getSalesSettings(tenantId);
        if (
          !isManagerOrAbove(userRoles) &&
          !salesSettings.allowSellerApproveOrder
        ) {
          throw new ForbiddenException(
            'Tasdiqlash uchun menejer yoki admin roli talab qilinadi',
          );
        }
        if (
          order.status !== SalesOrderStatus.DRAFT &&
          order.status !== SalesOrderStatus.PENDING_APPROVAL &&
          order.status !== SalesOrderStatus.NEW
        ) {
          throw new BadRequestException(
            "Faqat 'Qoralama', 'Yangi' yoki 'Tasdiqlashda' statusidagi buyurtmani tasdiqlash mumkin",
          );
        }
        newStatus = SalesOrderStatus.APPROVED;
        break;
      }
      case 'REJECT': {
        if (!isManagerOrAbove(userRoles)) {
          throw new ForbiddenException(
            'Rad etish uchun menejer yoki admin roli talab qilinadi',
          );
        }
        if (order.status !== SalesOrderStatus.PENDING_APPROVAL) {
          throw new BadRequestException(
            "Faqat 'Tasdiqlashda' statusidagi buyurtmani rad etish mumkin",
          );
        }
        newStatus = SalesOrderStatus.NEW;
        break;
      }
      case 'SEND_TO_PRODUCTION': {
        if (!isManagerOrAbove(userRoles)) {
          throw new ForbiddenException(
            'Ishlab chiqarishga yuborish uchun menejer yoki admin roli talab qilinadi',
          );
        }
        if (order.status !== SalesOrderStatus.APPROVED) {
          throw new BadRequestException(
            "Faqat 'Tasdiqlangan' statusidagi zakazni ishlab chiqarishga yuborish mumkin",
          );
        }
        newStatus = SalesOrderStatus.SENT_TO_PRODUCTION;
        break;
      }
      case 'CANCEL': {
        await this._handleCancel(order, userId, tenantId, userRoles);
        return this.findOne(tenantId, id);
      }
      default:
        throw new BadRequestException("Noto'g'ri amal");
    }

    await this.prisma.$transaction(async (tx) => {
      let finalStatus: SalesOrderStatus = newStatus;

      // When APPROVED, auto-reserve available warehouse inventory
      if (newStatus === SalesOrderStatus.APPROVED) {
        const warehouseId = order.warehouseId;
        if (!warehouseId) {
          throw new BadRequestException(
            'Buyurtma uchun ombor tanlanishi shart',
          );
        }

        {
          const resResults =
            await this.stockReservationService.reserveStockForOrder(
              tenantId,
              id,
              warehouseId,
              order.items
                .filter((i) => Number(i.reservedQty) < Number(i.quantity))
                .map((i) => ({
                  orderItemId: i.id,
                  productId: i.productId,
                  quantity: Number(i.quantity) - Number(i.reservedQty),
                })),
              tx,
            );

          // If 100% fulfilled from stock reservation
          const freshItems = await tx.salesOrderItem.findMany({
            where: { order: { tenantId }, orderId: id },
          });
          const is100Fulfilled =
            resResults.every((r) => r.remainingGap === 0) &&
            freshItems.every(
              (item) => Number(item.reservedQty) >= Number(item.quantity),
            );
          if (is100Fulfilled) {
            // Update readyQty to match quantity for all items
            for (const item of order.items) {
              await tx.salesOrderItem.update({
                where: { order: { tenantId }, id: item.id },
                data: { readyQty: item.quantity },
              });
            }

            const gateSatisfied = this.isGateSatisfied(order);
            finalStatus = gateSatisfied
              ? SalesOrderStatus.READY_TO_SHIP
              : SalesOrderStatus.AWAITING_PAYMENT;
          }
        }
      }

      // When SEND_TO_PRODUCTION, create stubs only for unreserved quantities
      if (newStatus === SalesOrderStatus.SENT_TO_PRODUCTION) {
        const freshItems = await tx.salesOrderItem.findMany({
          where: { order: { tenantId }, orderId: id },
        });
        const itemsToProduce =
          freshItems && freshItems.length > 0 ? freshItems : order.items || [];
        for (const item of itemsToProduce) {
          const needed = Number(item.quantity) - Number(item.reservedQty || 0);
          if (needed > 0) {
            await tx.productionOrder.create({
              data: {
                tenantId,
                salesOrderId: id,
                salesOrderItemId: item.id,
                productId: item.productId,
                requiredQty: needed,
                readyQty: 0,
                status: ProductionOrderStatus.PENDING,
              },
            });
          }
        }
      }

      await tx.salesOrder.update({
        where: { tenantId, id },
        data: { status: finalStatus },
      });

      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: id,
        fromStatus: oldStatus,
        toStatus: finalStatus,
        userId,
        comment: comment ?? null,
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: id,
          action: 'UPDATE',
          oldValue: { status: oldStatus },
          newValue: { status: finalStatus, comment },
        },
      });
    });

    this.invalidateDashboard(tenantId);
    return this.findOne(tenantId, id);
  }

  async updateStatus(
    tenantId: string,
    userId: string,
    id: string,
    newStatus: string,
    userRoles: string[],
    warehouseId?: string,
    comment?: string,
  ) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');

    await assertTenantOwned(this.prisma, tenantId, { warehouse: warehouseId });

    // 1. If target status is SHIPPED -> execute 1-click dispatch
    if (newStatus === SalesOrderStatus.SHIPPED) {
      if (!isWarehouseOrAbove(userRoles)) {
        throw new ForbiddenException(
          'Jo‘natish uchun omborchi yoki admin roli talab qilinadi',
        );
      }
      return this.dispatch(tenantId, userId, id, {
        warehouseId: warehouseId || order.warehouseId || undefined,
      });
    }

    // 2. If target status is CANCELLED -> execute cancel flow
    if (newStatus === SalesOrderStatus.CANCELLED) {
      await this._handleCancel(order, userId, tenantId, userRoles, comment);
      return this.findOne(tenantId, id);
    }

    // 3. Role check for warehouse transitions
    const warehouseTransitions = [
      SalesOrderStatus.ACCEPTED,
      SalesOrderStatus.PROCESSING,
      SalesOrderStatus.READY_FOR_SHIPMENT,
      SalesOrderStatus.READY_TO_SHIP,
    ];
    if ((warehouseTransitions as string[]).includes(newStatus)) {
      if (!isWarehouseOrAbove(userRoles)) {
        throw new ForbiddenException(
          'Ombor statuslarini o‘zgartirish uchun omborchi yoki admin roli talab qilinadi',
        );
      }
    }

    // 4. Validate against canonical transition matrix (TZ §4.2 & §14)
    const rule = findTransitionRule(order.status, newStatus);
    if (!isAdmin(userRoles)) {
      if (!rule) {
        throw new BadRequestException(
          `"${order.status}" holatidan "${newStatus}" holatiga o‘tkazish mumkin emas`,
        );
      }
      if (rule.minRole === 'ADMIN') {
        throw new ForbiddenException(
          'Bu o‘tish faqat tizim administratori uchun ruxsat etilgan',
        );
      }
      if (rule.minRole === 'MANAGER' && !isManagerOrAbove(userRoles)) {
        throw new ForbiddenException(
          'Bu o‘tish uchun menejer yoki admin roli talab qilinadi',
        );
      }
      if (rule.minRole === 'WAREHOUSE' && !isWarehouseOrAbove(userRoles)) {
        throw new ForbiddenException(
          'Bu o‘tish uchun omborchi yoki admin roli talab qilinadi',
        );
      }
    }

    // Backward transitions always require a reason (TZ §4.2).
    if (rule?.requiresReason && (!comment || !comment.trim())) {
      throw new BadRequestException(
        'Orqaga qaytarish yoki bekor qilish uchun sabab (izoh) kiritish majburiy',
      );
    }

    // Optional auto-close on DELIVERED when fully paid (TZ §4.2).
    let effectiveNewStatus = newStatus as SalesOrderStatus;
    if (newStatus === SalesOrderStatus.DELIVERED) {
      const salesSettings = await this.getSalesSettings(tenantId);
      const pm = computeOrderPaymentMetrics({
        totalAmount: order.totalAmount,
        paidAmount: order.paidAmount,
        currency: order.currency,
      });
      if (
        salesSettings.autoCloseOnDeliveredAndPaid &&
        (pm.paymentStatus === 'PAID' || pm.paymentStatus === 'OVERPAID')
      ) {
        effectiveNewStatus = SalesOrderStatus.COMPLETED;
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.salesOrder.update({
        where: { tenantId, id },
        data: {
          status: effectiveNewStatus,
          ...(warehouseId ? { warehouseId } : {}),
        },
      });

      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: id,
        fromStatus: order.status,
        toStatus: effectiveNewStatus,
        userId,
        comment: comment ?? null,
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: id,
          action: 'UPDATE',
          oldValue: { status: order.status },
          newValue: { status: effectiveNewStatus, comment },
        },
      });
    });

    this.invalidateDashboard(tenantId);
    return this.findOne(tenantId, id);
  }

  private async _handleCancel(
    order: {
      id: string;
      status: SalesOrderStatus;
      items?: Array<{ id: string }>;
    },
    userId: string,
    tenantId: string,
    userRoles: string[],
    reason?: string,
  ) {
    const cancelableBySellerStatuses: SalesOrderStatus[] = [
      SalesOrderStatus.DRAFT,
      SalesOrderStatus.NEW,
      SalesOrderStatus.PENDING_APPROVAL,
    ];
    const cancelableByManagerStatuses: SalesOrderStatus[] = [
      ...cancelableBySellerStatuses,
      SalesOrderStatus.APPROVED,
      SalesOrderStatus.ACCEPTED,
      SalesOrderStatus.PROCESSING,
      SalesOrderStatus.READY_FOR_SHIPMENT,
      SalesOrderStatus.SENT_TO_PRODUCTION,
    ];
    const inProductionStatuses: SalesOrderStatus[] = [
      SalesOrderStatus.IN_PRODUCTION,
      SalesOrderStatus.PARTIALLY_READY,
      SalesOrderStatus.READY,
      SalesOrderStatus.AWAITING_PAYMENT,
      SalesOrderStatus.PAYMENT_CONFIRMED,
      SalesOrderStatus.READY_TO_SHIP,
      SalesOrderStatus.PARTIALLY_SHIPPED,
    ];

    let canCancel = false;
    let isInProduction = false;

    if (isAdmin(userRoles)) {
      canCancel = true;
      isInProduction = inProductionStatuses.includes(order.status);
    } else if (isManagerOrAbove(userRoles) || isWarehouseOrAbove(userRoles)) {
      canCancel = cancelableByManagerStatuses.includes(order.status);
    } else {
      canCancel = cancelableBySellerStatuses.includes(order.status);
    }

    if (!canCancel) {
      if (inProductionStatuses.includes(order.status)) {
        throw new ForbiddenException(
          'Jarayondagi buyurtmani faqat tizim administratori bekor qilishi mumkin',
        );
      }
      throw new BadRequestException(
        'Bu holatdagi buyurtmani bekor qilish mumkin emas',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // Release any stock reservations
      await this.stockReservationService.releaseOrderReservations(
        tenantId,
        order.id,
        tx,
      );

      // Cancel linked production orders if needed
      if (isInProduction) {
        await tx.productionOrder.updateMany({
          where: {
            tenantId,
            salesOrderId: order.id,
            status: {
              in: [
                ProductionOrderStatus.PENDING,
                ProductionOrderStatus.IN_PROGRESS,
              ],
            },
          },
          data: { status: ProductionOrderStatus.CANCELLED },
        });
      }

      await tx.salesOrder.update({
        where: { tenantId, id: order.id },
        data: {
          status: SalesOrderStatus.CANCELLED,
          ...(reason ? { cancelReason: reason } : {}),
        },
      });

      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: SalesOrderStatus.CANCELLED,
        userId,
        comment: reason ?? null,
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: order.id,
          action: 'UPDATE',
          oldValue: { status: order.status },
          newValue: { status: SalesOrderStatus.CANCELLED, reason },
        },
      });
    });

    this.invalidateDashboard(tenantId);
  }

  // ─── CANCEL WITH MANDATORY REASON & PAYMENT CHOICE (TZ §10) ──

  async cancelOrder(
    tenantId: string,
    userId: string,
    id: string,
    userRoles: string[],
    input: {
      reason: string;
      paymentAction?: 'KEEP_ADVANCE' | 'REFUND';
      refundCashAccountId?: string;
    },
  ) {
    if (!input.reason || !input.reason.trim()) {
      throw new BadRequestException('Buyurtmani bekor qilish sababi majburiy');
    }

    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: {
        items: true,
        payments: { where: { cancelledAt: null } },
      },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');

    if (
      order.status === SalesOrderStatus.SHIPPED ||
      order.status === SalesOrderStatus.DELIVERED ||
      order.status === SalesOrderStatus.COMPLETED ||
      order.status === SalesOrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Jo‘natilgan yoki yopilgan buyurtmani bekor qilib bo‘lmaydi. Mijozdan qaytarish bo‘limidan foydalaning.',
      );
    }

    const paidAmount = Number(order.paidAmount || 0);
    if (paidAmount > 0 && !input.paymentAction) {
      throw new BadRequestException(
        'Buyurtma bo‘yicha to‘lov olingan: avansni mijoz hisobida qoldirish (KEEP_ADVANCE) yoki qaytarish (REFUND) variantini tanlang',
      );
    }

    if (paidAmount > 0 && input.paymentAction === 'REFUND') {
      if (!input.refundCashAccountId) {
        throw new BadRequestException(
          'Pulni qaytarish uchun kassa yoki bank hisobini tanlang',
        );
      }
      const cashAccount = await this.prisma.cashAccount.findFirst({
        where: {
          id: input.refundCashAccountId,
          tenantId,
          isActive: true,
        },
      });
      if (!cashAccount) {
        throw new NotFoundException('Qaytarish kassasi/hisobi topilmadi');
      }
      if (cashAccount.currency !== order.currency) {
        throw new BadRequestException(
          `Qaytarish hisobi valyutasi buyurtma valyutasi (${order.currency}) bilan bir xil bo‘lishi kerak`,
        );
      }
      if (Number(cashAccount.balance) < paidAmount) {
        throw new BadRequestException(
          'Kassada pulni qaytarish uchun yetarli qoldiq mavjud emas',
        );
      }

      await this.prisma.$transaction(async (tx) => {
        await this.stockReservationService.releaseOrderReservations(
          tenantId,
          order.id,
          tx,
        );

        await tx.cashAccount.update({
          where: { tenantId, id: cashAccount.id },
          data: { balance: { decrement: paidAmount } },
        });

        const refundDocNumber = await nextDocumentNumber(
          tx,
          tenantId,
          'PAYMENT',
        );
        const refundTx = await tx.financeTransaction.create({
          data: {
            tenantId,
            direction: 'EXPENSE',
            accountId: cashAccount.id,
            counterpartyId: order.counterpartyId,
            settlementSide: CounterpartySettlementSide.CUSTOMER,
            amount: paidAmount,
            currency: order.currency,
            exchangeRate: Number(order.exchangeRate || 1),
            comment: `Buyurtma ${order.orderNumber} bekor qilingani sababli qaytarildi: ${input.reason.trim()}`,
            docNumber: refundDocNumber,
            sourceDocType: 'ORDER_REFUND',
            sourceDocId: order.id,
            createdById: userId,
          },
        });

        await this.settlementService.recordMovement(tx, {
          tenantId,
          counterpartyId: order.counterpartyId,
          currency: order.currency,
          side: CounterpartySettlementSide.CUSTOMER,
          amount: paidAmount,
          entryType: 'ORDER_REFUND',
          effectiveAt: new Date(),
          sourceDocType: 'FinanceTransaction',
          sourceDocId: refundTx.id,
          idempotencyKey: `FinanceTransaction:${refundTx.id}:SETTLEMENT`,
        });

        await tx.payment.updateMany({
          where: { tenantId, orderId: order.id, cancelledAt: null },
          data: { cancelledAt: new Date() },
        });

        await tx.salesOrder.update({
          where: { tenantId, id: order.id },
          data: {
            status: SalesOrderStatus.CANCELLED,
            cancelReason: input.reason.trim(),
            paidAmount: 0,
          },
        });

        await this.recordStatusHistory(tx, {
          tenantId,
          orderId: order.id,
          fromStatus: order.status,
          toStatus: SalesOrderStatus.CANCELLED,
          userId,
          comment: `${input.reason.trim()} (pul qaytarildi: ${refundDocNumber})`,
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            userId,
            entityType: 'SalesOrder',
            entityId: order.id,
            action: 'UPDATE',
            oldValue: { status: order.status, paidAmount },
            newValue: {
              status: SalesOrderStatus.CANCELLED,
              reason: input.reason.trim(),
              paymentAction: 'REFUND',
              refundTransactionId: refundTx.id,
            },
          },
        });
      });

      this.invalidateDashboard(tenantId);
      return this.findOne(tenantId, id);
    }

    // Standard cancel (or KEEP_ADVANCE: payments stay intact as customer advance)
    await this._handleCancel(
      order,
      userId,
      tenantId,
      userRoles,
      input.paymentAction === 'KEEP_ADVANCE'
        ? `${input.reason.trim()} (avans mijoz hisobida qoldirildi)`
        : input.reason.trim(),
    );

    return this.findOne(tenantId, id);
  }

  // ─── DUPLICATE ORDER (TZ §6.3 "..." menu) ────────────────────

  async duplicateOrder(
    tenantId: string,
    userId: string,
    userRoles: string[],
    id: string,
  ) {
    const source = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });
    if (!source) throw new NotFoundException('Buyurtma topilmadi');
    if (!source.warehouseId) {
      throw new BadRequestException('Buyurtma uchun ombor ko‘rsatilmagan');
    }

    return this.create(tenantId, userId, userRoles, {
      counterpartyId: source.counterpartyId,
      warehouseId: source.warehouseId,
      currency: source.currency,
      exchangeRate:
        source.currency === LEDGER_CURRENCY
          ? 1
          : Number(source.exchangeRate || 1),
      paymentCondition: source.paymentCondition,
      requiredPaymentPercent: source.requiredPaymentPercent
        ? Number(source.requiredPaymentPercent)
        : undefined,
      deliveryAddress: source.deliveryAddress ?? undefined,
      comment: source.comment ?? undefined,
      assignedSellerId: source.assignedSellerId ?? undefined,
      priceListId: source.priceListId ?? undefined,
      additionalChargeAmount: Number(source.additionalChargeAmount || 0),
      additionalChargeVatRate: Number(source.additionalChargeVatRate || 12),
      status: 'DRAFT',
      items: source.items.map((item) => ({
        productId: item.productId,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discount: Number(item.discount || 0),
        vatRate: Number(item.vatRate || 0),
      })),
    });
  }

  // ─── CONFIRM DELIVERY (SHIPPED → DELIVERED / COMPLETED) ──────

  async deliverOrder(
    tenantId: string,
    userId: string,
    id: string,
    userRoles: string[],
    comment?: string,
  ) {
    if (!isManagerOrAbove(userRoles)) {
      throw new ForbiddenException(
        'Yetkazilgan deb belgilash uchun menejer yoki admin roli talab qilinadi',
      );
    }
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');
    if (order.status !== SalesOrderStatus.SHIPPED) {
      throw new BadRequestException(
        "Faqat 'Jo‘natilgan' statusidagi buyurtmani yetkazilgan deb belgilash mumkin",
      );
    }

    const salesSettings = await this.getSalesSettings(tenantId);
    const pm = computeOrderPaymentMetrics({
      totalAmount: order.totalAmount,
      paidAmount: order.paidAmount,
      currency: order.currency,
    });
    const nextStatus =
      salesSettings.autoCloseOnDeliveredAndPaid &&
      (pm.paymentStatus === 'PAID' || pm.paymentStatus === 'OVERPAID')
        ? SalesOrderStatus.COMPLETED
        : SalesOrderStatus.DELIVERED;

    await this.prisma.$transaction(async (tx) => {
      await tx.salesOrder.update({
        where: { tenantId, id },
        data: { status: nextStatus },
      });
      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: id,
        fromStatus: SalesOrderStatus.SHIPPED,
        toStatus: nextStatus,
        userId,
        comment: comment ?? null,
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: id,
          action: 'UPDATE',
          oldValue: { status: SalesOrderStatus.SHIPPED },
          newValue: { status: nextStatus, comment },
        },
      });
    });

    this.invalidateDashboard(tenantId);
    return this.findOne(tenantId, id);
  }

  async completeOrder(
    tenantId: string,
    userId: string,
    id: string,
    userRoles: string[],
  ) {
    if (!isManagerOrAbove(userRoles)) {
      throw new ForbiddenException(
        'Yakunlash uchun menejer yoki admin roli talab qilinadi',
      );
    }
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');
    if (
      order.status !== SalesOrderStatus.SHIPPED &&
      order.status !== SalesOrderStatus.DELIVERED
    ) {
      throw new BadRequestException(
        "Faqat 'Jo'natildi' yoki 'Yetkazilgan' statusidagi buyurtmani yakunlash mumkin",
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.salesOrder.update({
        where: { tenantId, id },
        data: { status: SalesOrderStatus.COMPLETED },
      });
      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: id,
        fromStatus: order.status,
        toStatus: SalesOrderStatus.COMPLETED,
        userId,
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: id,
          action: 'UPDATE',
          oldValue: { status: order.status },
          newValue: { status: SalesOrderStatus.COMPLETED },
        },
      });
    });

    this.invalidateDashboard(tenantId);
    return this.findOne(tenantId, id);
  }

  // ─── PAYMENT INTEGRATION (SINGLE SOURCE OF TRUTH) ────────────

  /**
   * Recalculates a SalesOrder's paidAmount from ALL effective (non-cancelled)
   * payments linked to the order OR to sales invoices generated from it,
   * deduplicated by payment ID (TZ §5.1–§5.3).
   * Uses a row-level lock when executed inside a transaction to prevent races.
   */
  async recalculateOrderPayment(
    tenantId: string,
    orderId: string,
    externalTx?: Prisma.TransactionClient,
  ) {
    const run = async (tx: Prisma.TransactionClient) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id" FROM "sales_orders"
            WHERE "id" = ${orderId} AND "tenant_id" = ${tenantId}
            FOR UPDATE
          `,
        );
      }

      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId },
        include: {
          payments: {
            select: {
              id: true,
              amount: true,
              currency: true,
              exchangeRate: true,
              appliedAmount: true,
              cancelledAt: true,
            },
          },
          salesInvoices: {
            where: { status: { not: SalesDocStatus.CANCELLED } },
            select: {
              id: true,
              payments: {
                select: {
                  id: true,
                  amount: true,
                  currency: true,
                  exchangeRate: true,
                  appliedAmount: true,
                  cancelledAt: true,
                },
              },
            },
          },
        },
      });
      if (!order) return null;

      const orderPayments =
        Array.isArray(order.payments) && order.payments.length > 0
          ? order.payments
          : typeof tx.payment?.findMany === 'function'
            ? await tx.payment.findMany({
                where: { tenantId, orderId },
                select: {
                  id: true,
                  amount: true,
                  currency: true,
                  exchangeRate: true,
                  appliedAmount: true,
                  cancelledAt: true,
                },
              })
            : [];

      const invoicePayments = (order.salesInvoices ?? []).flatMap(
        (inv) => inv.payments ?? [],
      );

      let newPaidAmount: number;
      let skippedPayments: Array<{
        id: string;
        reason: 'CANCELLED' | 'MISSING_RATE';
      }> = [];

      if (orderPayments.length > 0 || invoicePayments.length > 0) {
        const effective = sumOrderEffectivePayments({
          orderCurrency: order.currency,
          orderExchangeRate: order.exchangeRate,
          orderPayments,
          invoicePayments,
        });
        newPaidAmount = effective.paidAmount;
        skippedPayments = effective.skippedPayments;
      } else if (typeof tx.payment?.aggregate === 'function') {
        const agg = await tx.payment.aggregate({
          where: { tenantId, orderId, cancelledAt: null },
          _sum: { amount: true },
        });
        newPaidAmount = Number(agg?._sum?.amount || 0);
      } else {
        newPaidAmount = 0;
      }

      const previousPaidAmount = Number(order.paidAmount || 0);
      const metrics = computeOrderPaymentMetrics({
        totalAmount: order.totalAmount,
        paidAmount: newPaidAmount,
        currency: order.currency,
      });

      const updatedOrder = { ...order, paidAmount: metrics.paidAmount };
      const gateSatisfied = this.isGateSatisfied(updatedOrder);

      const dispatchableStatuses: SalesOrderStatus[] = [
        SalesOrderStatus.READY,
        SalesOrderStatus.AWAITING_PAYMENT,
      ];
      const shouldAutoTransitionToReady =
        dispatchableStatuses.includes(order.status) && gateSatisfied;

      const shouldTransitionToAwaiting =
        (order.status === SalesOrderStatus.READY ||
          order.status === SalesOrderStatus.PAYMENT_CONFIRMED) &&
        !gateSatisfied &&
        order.paymentCondition !== PaymentCondition.CREDIT;

      if (shouldAutoTransitionToReady) {
        await tx.salesOrder.update({
          where: { tenantId, id: orderId },
          data: {
            paidAmount: metrics.paidAmount,
            status: SalesOrderStatus.PAYMENT_CONFIRMED,
          },
        });
        await tx.salesOrder.update({
          where: { tenantId, id: orderId },
          data: { status: SalesOrderStatus.READY_TO_SHIP },
        });
      } else if (shouldTransitionToAwaiting) {
        await tx.salesOrder.update({
          where: { tenantId, id: orderId },
          data: {
            paidAmount: metrics.paidAmount,
            status: SalesOrderStatus.AWAITING_PAYMENT,
          },
        });
      } else {
        await tx.salesOrder.update({
          where: { tenantId, id: orderId },
          data: { paidAmount: metrics.paidAmount },
        });
      }

      return {
        orderId,
        orderNumber: order.orderNumber,
        currency: order.currency,
        previousPaidAmount,
        paidAmount: metrics.paidAmount,
        paymentStatus: metrics.paymentStatus,
        changed: Math.abs(previousPaidAmount - metrics.paidAmount) > 0.009,
        skippedPayments,
      };
    };

    return externalTx ? run(externalTx) : this.prisma.$transaction(run);
  }

  async recalculateAllOrdersPayments(tenantId: string) {
    const orders = await this.prisma.salesOrder.findMany({
      where: { tenantId },
      select: { id: true, orderNumber: true },
      orderBy: { createdAt: 'asc' },
    });

    const fixed: Array<{
      orderId: string;
      orderNumber: string;
      currency: string;
      previousPaidAmount: number;
      paidAmount: number;
      paymentStatus: string;
    }> = [];
    const skipped: Array<{
      orderId: string;
      orderNumber: string;
      reason: string;
    }> = [];
    let unchanged = 0;

    for (const order of orders) {
      const res = await this.recalculateOrderPayment(tenantId, order.id);
      if (!res) continue;
      if (res.skippedPayments.some((p) => p.reason === 'MISSING_RATE')) {
        skipped.push({
          orderId: res.orderId,
          orderNumber: res.orderNumber,
          reason: 'MISSING_RATE',
        });
      }
      if (res.changed) {
        fixed.push({
          orderId: res.orderId,
          orderNumber: res.orderNumber,
          currency: res.currency,
          previousPaidAmount: res.previousPaidAmount,
          paidAmount: res.paidAmount,
          paymentStatus: res.paymentStatus,
        });
        await this.prisma.auditLog.create({
          data: {
            tenantId,
            entityType: 'SalesOrder',
            entityId: res.orderId,
            action: 'UPDATE',
            oldValue: { paidAmount: res.previousPaidAmount },
            newValue: {
              source: 'RECONCILE_PAYMENT',
              paidAmount: res.paidAmount,
              paymentStatus: res.paymentStatus,
            },
          },
        });
      } else {
        unchanged++;
      }
    }

    return {
      total: orders.length,
      fixedCount: fixed.length,
      unchangedCount: unchanged,
      skippedCount: skipped.length,
      fixed,
      skipped,
    };
  }

  async onPaymentRegistered(
    tenantId: string,
    _userId: string,
    orderId: string,
  ) {
    await this.recalculateOrderPayment(tenantId, orderId);
  }

  // ─── PRODUCTION: update readyQty ─────────────────────────────

  async updateProductionReadyQty(
    tenantId: string,
    userId: string,
    productionOrderId: string,
    readyQty: number,
  ) {
    const prodOrder = await this.prisma.productionOrder.findFirst({
      where: { id: productionOrderId, tenantId },
      include: { salesOrder: { include: { items: true } } },
    });
    if (!prodOrder)
      throw new NotFoundException("Ishlab chiqarish topshirig'i topilmadi");
    if (readyQty > Number(prodOrder.requiredQty)) {
      throw new BadRequestException(
        `Tayyor miqdor kerakli miqdordan (${prodOrder.requiredQty.toString()}) oshib ketishi mumkin emas`,
      );
    }

    const order = prodOrder.salesOrder;

    await this.prisma.$transaction(async (tx) => {
      await tx.productionOrder.update({
        where: { tenantId, id: productionOrderId },
        data: {
          readyQty,
          status:
            readyQty >= Number(prodOrder.requiredQty)
              ? ProductionOrderStatus.DONE
              : ProductionOrderStatus.IN_PROGRESS,
        },
      });

      if (prodOrder.salesOrderItemId) {
        // Line total ready = reserved from stock + manufactured ready
        const matchingItem = (order?.items || []).find(
          (i) => i.id === prodOrder.salesOrderItemId,
        );
        const reserved = Number(matchingItem?.reservedQty || 0);
        await tx.salesOrderItem.update({
          where: { order: { tenantId }, id: prodOrder.salesOrderItemId },
          data: { readyQty: reserved + readyQty },
        });
      }

      const allProdOrders = await tx.productionOrder.findMany({
        where: { salesOrderId: order.id, tenantId },
      });

      const totalRequired = allProdOrders.reduce(
        (sum, p) => sum + Number(p.requiredQty),
        0,
      );
      const totalReady = allProdOrders.reduce(
        (sum, p) => sum + Number(p.readyQty),
        0,
      );

      let newOrderStatus = order.status;
      if (totalReady >= totalRequired && totalRequired > 0) {
        newOrderStatus = SalesOrderStatus.READY;
      } else if (totalReady > 0) {
        newOrderStatus = SalesOrderStatus.PARTIALLY_READY;
      }

      if (newOrderStatus === SalesOrderStatus.READY) {
        const gateSatisfied = this.isGateSatisfied(order);
        if (gateSatisfied) {
          newOrderStatus = SalesOrderStatus.READY_TO_SHIP;
        } else {
          newOrderStatus = SalesOrderStatus.AWAITING_PAYMENT;
        }
      }

      if (newOrderStatus !== order.status) {
        await tx.salesOrder.update({
          where: { tenantId, id: order.id },
          data: { status: newOrderStatus },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            userId,
            entityType: 'SalesOrder',
            entityId: order.id,
            action: 'UPDATE',
            oldValue: { status: order.status },
            newValue: { status: newOrderStatus },
          },
        });
      }
    });

    return this.prisma.productionOrder.findFirst({
      where: { tenantId, id: productionOrderId },
      include: {
        salesOrder: true,
        product: true,
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  // ─── PRODUCTION: start production order ──────────────────────

  async startProductionOrder(
    tenantId: string,
    userId: string,
    productionOrderId: string,
  ) {
    const prodOrder = await this.prisma.productionOrder.findFirst({
      where: { id: productionOrderId, tenantId },
      include: { salesOrder: true },
    });
    if (!prodOrder)
      throw new NotFoundException("Ishlab chiqarish topshirig'i topilmadi");
    if (prodOrder.status !== ProductionOrderStatus.PENDING) {
      throw new BadRequestException(
        'Topshiriq allaqachon boshlangan yoki tugallangan',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.productionOrder.update({
        where: { tenantId, id: productionOrderId },
        data: { status: ProductionOrderStatus.IN_PROGRESS },
      });

      const order = prodOrder.salesOrder;
      if (order.status === SalesOrderStatus.SENT_TO_PRODUCTION) {
        await tx.salesOrder.update({
          where: { tenantId, id: order.id },
          data: { status: SalesOrderStatus.IN_PRODUCTION },
        });
      }
    });

    return this.prisma.productionOrder.findFirst({
      where: { tenantId, id: productionOrderId },
      include: { salesOrder: true, product: true },
    });
  }

  // ─── LIST PRODUCTION ORDERS ───────────────────────────────────

  async findProductionOrders(
    tenantId: string,
    filters: { salesOrderId?: string; status?: string },
  ) {
    const where: Prisma.ProductionOrderWhereInput = { tenantId };
    if (filters.salesOrderId) where.salesOrderId = filters.salesOrderId;
    if (filters.status) where.status = filters.status as ProductionOrderStatus;

    return this.prisma.productionOrder.findMany({
      where,
      include: {
        salesOrder: {
          include: { counterparty: { select: { id: true, name: true } } },
        },
        product: true,
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
        salesOrderItem: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── DISPATCH: MULTI-SHIPMENT & FIFO INVOICING ────────────────

  async dispatch(
    tenantId: string,
    userId: string,
    id: string,
    dto: DispatchSalesOrderDto,
  ) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId },
      include: {
        items: { include: { product: true } },
        counterparty: true,
      },
    });
    if (!order) throw new NotFoundException('Buyurtma topilmadi');
    await assertTenantOwned(this.prisma, tenantId, {
      warehouse: dto.warehouseId,
    });

    const allowedStatuses: SalesOrderStatus[] = [
      SalesOrderStatus.READY_TO_SHIP,
      SalesOrderStatus.READY_FOR_SHIPMENT,
      SalesOrderStatus.PROCESSING,
      SalesOrderStatus.ACCEPTED,
      SalesOrderStatus.APPROVED,
      SalesOrderStatus.PARTIALLY_SHIPPED,
    ];
    if (!allowedStatuses.includes(order.status)) {
      throw new BadRequestException(
        "Faqat 'Jo‘natishga tayyor', 'Yig‘ilmoqda', 'Qabul qilingan' yoki 'Qisman jo‘natilgan' statusidagi buyurtmani jo‘natish mumkin",
      );
    }

    if (!this.isGateSatisfied(order)) {
      throw new BadRequestException(
        "To'lov sharti bajarilmagan. Jo'natishga ruxsat yo'q",
      );
    }

    const warehouseId = dto.warehouseId || order.warehouseId;
    if (!warehouseId) {
      throw new BadRequestException('Chiqarish uchun ombor tanlanmagan');
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Determine dispatch quantities per line
      const dispatchPlan: {
        orderItem: (typeof order.items)[number];
        dispatchQty: number;
        unitPrice: number;
        discount: number;
        vatRate: number;
      }[] = [];

      if (dto.items && dto.items.length > 0) {
        for (const reqItem of dto.items) {
          const matchingItem = order.items.find(
            (i) => i.id === reqItem.orderItemId,
          );
          if (!matchingItem) {
            throw new BadRequestException(
              `Buyurtma qatori topilmadi (${reqItem.orderItemId})`,
            );
          }
          const totalQty = Number(matchingItem.quantity);
          const shippedQty = Number(matchingItem.shippedQty || 0);
          const unShippedQty = Math.max(0, totalQty - shippedQty);

          if (reqItem.quantity > unShippedQty) {
            throw new BadRequestException(
              `Chiqarilayotgan miqdor (${reqItem.quantity}) qolgan jo'natilmagan miqdordan (${unShippedQty}) oshib ketdi`,
            );
          }

          if (reqItem.quantity > 0) {
            dispatchPlan.push({
              orderItem: matchingItem,
              dispatchQty: reqItem.quantity,
              unitPrice: Number(matchingItem.unitPrice),
              discount: Number(matchingItem.discount || 0),
              vatRate: Number(matchingItem.vatRate || 0),
            });
          }
        }
      } else {
        // Full remaining dispatch
        for (const item of order.items) {
          const totalQty = Number(item.quantity);
          const shippedQty = Number(item.shippedQty || 0);
          const unShippedQty = Math.max(0, totalQty - shippedQty);
          if (unShippedQty > 0) {
            dispatchPlan.push({
              orderItem: item,
              dispatchQty: unShippedQty,
              unitPrice: Number(item.unitPrice),
              discount: Number(item.discount || 0),
              vatRate: Number(item.vatRate || 0),
            });
          }
        }
      }

      if (dispatchPlan.length === 0) {
        throw new BadRequestException(
          "Jo'natish uchun tovar miqdori tanlanmagan",
        );
      }

      // 2. Generate invoice number
      const invoiceNumber = await nextDocumentNumber(
        tx,
        tenantId,
        'SALES_INVOICE',
      );

      // 3. Prepare invoice items
      const lineInputs = dispatchPlan.map((dp) => ({
        quantity: dp.dispatchQty,
        unitPrice: dp.unitPrice,
        discountPercent: dp.discount,
        vatRate: dp.vatRate,
      }));
      const priorInvoices = await tx.salesInvoice.findMany({
        where: { tenantId, salesOrderId: id, status: SalesDocStatus.POSTED },
        select: { paidAmount: true, additionalChargeAmount: true },
      });
      const previousCharges = priorInvoices.reduce(
        (sum, priorInvoice) =>
          sum + Number(priorInvoice.additionalChargeAmount || 0),
        0,
      );
      const remainingCharge = Math.max(
        0,
        Number(order.additionalChargeAmount || 0) - previousCharges,
      );
      const remainingUnshippedNet = order.items.reduce((sum, item) => {
        const unshipped = Math.max(
          0,
          Number(item.quantity) - Number(item.shippedQty || 0),
        );
        return (
          sum +
          unshipped *
            Number(item.unitPrice) *
            (1 - Number(item.discount || 0) / 100)
        );
      }, 0);
      const dispatchNet = lineInputs.reduce((sum, item) => {
        return (
          sum +
          item.quantity * item.unitPrice * (1 - item.discountPercent / 100)
        );
      }, 0);
      const isFinalDispatch = order.items.every((item) => {
        const dispatched = dispatchPlan
          .filter((line) => line.orderItem.id === item.id)
          .reduce((sum, line) => sum + line.dispatchQty, 0);
        return (
          Number(item.shippedQty || 0) + dispatched >=
          Number(item.quantity) - 0.0005
        );
      });
      const invoiceAdditionalCharge =
        remainingCharge <= 0
          ? 0
          : isFinalDispatch || remainingUnshippedNet <= 0
            ? remainingCharge
            : Math.round(
                ((remainingCharge * dispatchNet) / remainingUnshippedNet +
                  Number.EPSILON) *
                  100,
              ) / 100;
      const additionalChargeVatRate = Number(
        order.additionalChargeVatRate ?? 12,
      );
      // Each shipment bills the order line's amounts at the new shipped
      // quantity minus those at the old one, so the shipments of a line add
      // up to the order line exactly (plan T3.7).
      const shippedSoFar = new Map<string, number>();
      const lineAmounts = dispatchPlan.map((dp, index) => {
        const already =
          shippedSoFar.get(dp.orderItem.id) ??
          Number(dp.orderItem.shippedQty || 0);
        shippedSoFar.set(dp.orderItem.id, already + dp.dispatchQty);
        const { quantity, ...line } = lineInputs[index];
        return calculateIncrementalLineAmounts(line, already, quantity);
      });
      const totals = sumSalesDocumentTotals(
        lineAmounts,
        invoiceAdditionalCharge,
        additionalChargeVatRate,
      );
      const invoiceItems = dispatchPlan.map((dp, index) => {
        const amounts = lineAmounts[index];
        return {
          productId: dp.orderItem.productId,
          quantity: dp.dispatchQty,
          unitPrice: dp.unitPrice,
          discount: dp.discount,
          vatRate: dp.vatRate,
          vatAmount: amounts.vatAmount,
          totalPrice: amounts.totalAmount,
          unitCogs: 0,
          lineCogs: 0,
          lineGrossProfit: 0,
          isBelowCost: false,
        };
      });
      const invoiceTotal = totals.totalAmount;
      const orderPaid = Number(order.paidAmount || 0);
      const previouslyAllocated = priorInvoices.reduce(
        (sum, priorInvoice) => sum + Number(priorInvoice.paidAmount),
        0,
      );
      const orderPaymentAllocation = Math.min(
        Math.max(0, orderPaid - previouslyAllocated),
        invoiceTotal,
      );

      // 4. Create the SalesInvoice
      const invoice = await tx.salesInvoice.create({
        data: {
          tenantId,
          warehouseId,
          counterpartyId: order.counterpartyId,
          salesOrderId: id,
          invoiceNumber,
          ...(dto.dispatchDate
            ? { invoiceDate: new Date(dto.dispatchDate) }
            : {}),
          currency: order.currency,
          exchangeRate: order.exchangeRate,
          comment: `Buyurtma ${order.orderNumber} bo'yicha chiqim`,
          status: SalesDocStatus.DRAFT,
          paymentStatus: SalesPaymentStatus.UNPAID,
          returnStatus: SalesReturnStatus.NONE,
          dispatchStatus: 'SHIPPED',
          dispatchedAt: new Date(),
          dispatchedById: userId,
          subtotalAmount: totals.subtotalAmount,
          discountAmount: totals.discountAmount,
          vatAmount: totals.vatAmount,
          additionalChargeAmount: totals.additionalChargeAmount,
          additionalChargeVatRate,
          additionalChargeVatAmount: totals.additionalChargeVatAmount,
          totalAmount: invoiceTotal,
          paidAmount: 0,
          totalCogs: 0,
          grossProfit: 0,
          createdById: userId,
          items: { create: invoiceItems },
        },
        include: {
          items: { include: { product: true } },
          counterparty: true,
        },
      });

      // Order prepayments remain linked to the order. Reallocate only the amount
      // assigned to this shipment onto the new invoice; the cash movement is not repeated.
      let remainingOrderPayment = orderPaymentAllocation;
      if (remainingOrderPayment > 0) {
        const orderPayments = await tx.payment.findMany({
          where: { tenantId, orderId: id, cancelledAt: null },
          orderBy: { paymentDate: 'asc' },
          select: { id: true },
        });
        const paymentIds = orderPayments.map((payment) => payment.id);
        const paymentTransactions =
          paymentIds.length > 0
            ? await tx.financeTransaction.findMany({
                where: {
                  tenantId,
                  sourceDocType: 'PAYMENT',
                  sourceDocId: { in: paymentIds },
                  counterpartyId: order.counterpartyId,
                  currency: order.currency,
                  settlementSide: CounterpartySettlementSide.CUSTOMER,
                  status: 'POSTED',
                  isDeleted: false,
                },
                orderBy: { transactionDate: 'asc' },
                select: { id: true, sourceDocId: true, amount: true },
              })
            : [];
        const transactionByPaymentId = new Map(
          paymentTransactions.map((transaction) => [
            transaction.sourceDocId,
            transaction,
          ]),
        );

        for (const payment of orderPayments) {
          if (remainingOrderPayment <= 0) break;
          const transaction = transactionByPaymentId.get(payment.id);
          if (!transaction) continue;
          const priorAllocations = await tx.settlementAllocation.findMany({
            where: { tenantId, financeTransactionId: transaction.id },
            select: { amount: true },
          });
          const remainingOnPayment =
            Number(transaction.amount) -
            priorAllocations.reduce(
              (sum, allocation) => sum + Number(allocation.amount),
              0,
            );
          const allocate = Math.min(remainingOrderPayment, remainingOnPayment);
          if (allocate <= 0) continue;
          await this.settlementAllocationService.recordAllocation(tx, {
            tenantId,
            counterpartyId: order.counterpartyId,
            financeTransactionId: transaction.id,
            targetType: SettlementAllocationTarget.SALES_INVOICE,
            targetId: invoice.id,
            amount: allocate,
            idempotencyKey: `FinanceTransaction:${transaction.id}:SalesInvoice:${invoice.id}:${allocate}`,
          });
          remainingOrderPayment -= allocate;
        }

        if (remainingOrderPayment > 0.01) {
          throw new BadRequestException(
            'Buyurtma to‘lovining bir qismi Finance tranzaksiyasiga bog‘lanmagan; jo‘natishdan oldin reconciliation kerak',
          );
        }
      }

      // 5. Deduct FIFO stock batches & consume reservations
      let totalCogs = 0;
      const ledgerRate =
        order.currency === LEDGER_CURRENCY ? 1 : Number(order.exchangeRate);
      if (!Number.isFinite(ledgerRate) || ledgerRate <= 0) {
        throw new BadRequestException(
          `Buyurtma uchun valyuta kursi noto'g'ri: ${order.currency}`,
        );
      }
      for (let idx = 0; idx < dispatchPlan.length; idx++) {
        const dp = dispatchPlan[idx];
        const invItem = invoice.items[idx];
        const qty = dp.dispatchQty;

        const stockLevel = await tx.stockLevel.findUnique({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId,
              productId: dp.orderItem.productId,
            },
          },
        });
        const availableQty = stockLevel ? Number(stockLevel.quantity) : 0;
        if (availableQty < qty) {
          throw new BadRequestException(
            `"${translatableText(dp.orderItem.product.name)}" uchun omborda yetarli qoldiq yo'q. Mavjud: ${availableQty}, chiqarilayotgan: ${qty}`,
          );
        }

        const allocation = await consumeFifoBatches(tx, {
          tenantId,
          warehouseId,
          productId: dp.orderItem.productId,
          quantity: qty,
          source: { salesInvoiceItemId: invItem.id },
        });
        const itemCogs = allocation.totalCost;

        const unitCogs = qty > 0 ? itemCogs / qty : 0;
        const lineTotal = Number(invItem.totalPrice);
        const lineVat = Number(invItem.vatAmount || 0);
        const lineGrossProfit = grossProfitInUzs(
          lineTotal - lineVat,
          order.currency,
          ledgerRate,
          itemCogs,
        );
        const discountedUnitPrice = dp.unitPrice * (1 - dp.discount / 100);
        totalCogs += itemCogs;

        await tx.salesInvoiceItem.update({
          where: { invoice: { tenantId }, id: invItem.id },
          data: {
            unitCogs,
            lineCogs: itemCogs,
            lineGrossProfit,
            isBelowCost: discountedUnitPrice * ledgerRate < unitCogs,
          },
        });

        await tx.stockLevel.update({
          where: {
            tenantId_warehouseId_productId: {
              tenantId,
              warehouseId,
              productId: dp.orderItem.productId,
            },
          },
          data: { quantity: { decrement: qty } },
        });

        // Update SalesOrderItem.shippedQty
        await tx.salesOrderItem.update({
          where: { order: { tenantId }, id: dp.orderItem.id },
          data: { shippedQty: { increment: qty } },
        });

        // Consume reservation
        await this.stockReservationService.consumeReservation(
          tenantId,
          id,
          warehouseId,
          dp.orderItem.productId,
          qty,
          tx,
        );
      }

      const grossProfit = grossProfitInUzs(
        Number(invoice.totalAmount) - Number(invoice.vatAmount || 0),
        order.currency,
        ledgerRate,
        totalCogs,
      );

      // 6. Post Invoice & increase customer debt
      await this.settlementService.recordMovement(tx, {
        tenantId,
        counterpartyId: order.counterpartyId,
        currency: order.currency,
        side: CounterpartySettlementSide.CUSTOMER,
        amount: Number(invoice.totalAmount),
        entryType: 'SALES_INVOICE_POSTED',
        effectiveAt: invoice.invoiceDate,
        sourceDocType: 'SalesInvoice',
        sourceDocId: invoice.id,
        idempotencyKey: `SalesInvoice:${invoice.id}:POSTED`,
      });

      const invoicePaymentStatus =
        orderPaymentAllocation >= invoiceTotal && invoiceTotal > 0
          ? SalesPaymentStatus.PAID
          : orderPaymentAllocation > 0
            ? SalesPaymentStatus.PARTIALLY_PAID
            : SalesPaymentStatus.UNPAID;

      const [revenueAcc, receivableAcc, vatAcc, cogsAcc, inventoryAcc] =
        await Promise.all([
          tx.account.findFirst({ where: { tenantId, code: '9010' } }),
          tx.account.findFirst({ where: { tenantId, code: '4010' } }),
          tx.account.findFirst({ where: { tenantId, code: '6410' } }),
          tx.account.findFirst({ where: { tenantId, code: '9110' } }),
          tx.account.findFirst({ where: { tenantId, code: '2910' } }),
        ]);
      if (revenueAcc && receivableAcc) {
        const netRevenueUzs =
          (Number(invoice.totalAmount) - Number(invoice.vatAmount || 0)) *
          ledgerRate;
        const vatAmountUzs = Number(invoice.vatAmount || 0) * ledgerRate;
        const lines = [
          {
            debitAccountId: receivableAcc.id,
            creditAccountId: revenueAcc.id,
            amount: netRevenueUzs,
            description: `Sotuv tushumi № ${invoiceNumber}`,
          },
        ];
        if (vatAmountUzs > 0) {
          if (!vatAcc)
            throw new BadRequestException('QQS hisob raqami (6410) topilmadi');
          lines.push({
            debitAccountId: receivableAcc.id,
            creditAccountId: vatAcc.id,
            amount: vatAmountUzs,
            description: `Chiquvchi QQS № ${invoiceNumber}`,
          });
        }
        if (totalCogs > 0 && cogsAcc && inventoryAcc) {
          lines.push({
            debitAccountId: cogsAcc.id,
            creditAccountId: inventoryAcc.id,
            amount: totalCogs,
            description: `Sotilgan tovar tannarxi (COGS) № ${invoiceNumber}`,
          });
        }
        await this.journalService.createJournalEntry(
          tenantId,
          {
            entryDate: invoice.invoiceDate,
            description: `Buyurtma ${order.orderNumber} bo'yicha sotuv`,
            sourceDocType: 'SalesInvoice',
            sourceDocId: invoice.id,
            lines: lines,
          },
          tx,
        );
      }

      await tx.salesInvoice.update({
        where: { tenantId, id: invoice.id },
        data: {
          status: SalesDocStatus.POSTED,
          totalCogs,
          grossProfit,
          paidAmount: orderPaymentAllocation,
          paymentStatus: invoicePaymentStatus,
          postedById: userId,
          postedAt: new Date(),
        },
      });

      // 7. Check if order is 100% shipped
      const refreshedItems = await tx.salesOrderItem.findMany({
        where: { order: { tenantId }, orderId: id },
      });
      const allFullyShipped = refreshedItems.every(
        (i) => Number(i.shippedQty) >= Number(i.quantity),
      );

      const nextStatus = allFullyShipped
        ? SalesOrderStatus.SHIPPED
        : SalesOrderStatus.PARTIALLY_SHIPPED;

      await tx.salesOrder.update({
        where: { tenantId, id },
        data: { status: nextStatus, warehouseId },
      });

      await this.recordStatusHistory(tx, {
        tenantId,
        orderId: id,
        fromStatus: order.status,
        toStatus: nextStatus,
        userId,
        comment: `Jo'natish hujjati: ${invoiceNumber}`,
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          entityType: 'SalesOrder',
          entityId: id,
          action: 'UPDATE',
          oldValue: { status: order.status },
          newValue: {
            status: nextStatus,
            invoiceId: invoice.id,
            invoiceNumber,
          },
        },
      });

      this.invalidateDashboard(tenantId);
      return {
        order: await tx.salesOrder.findFirst({ where: { tenantId, id } }),
        invoice,
      };
    });
  }

  // ─── COUNTERPARTY PROFILE ──────────────────────────────────────
}
