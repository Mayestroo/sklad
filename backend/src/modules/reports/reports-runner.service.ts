import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  InventoryDocStatus,
  InventoryDocType,
  ManufacturingStatus,
  PurchaseDocStatus,
  SalesDocStatus,
  TransactionDirection,
  TransactionStatus,
} from '@prisma/client';
import { LEDGER_CURRENCY } from '../../../../shared/constants/currency';
import {
  computeOrderPaymentMetrics,
  computeOrderShippingMetrics,
  computeDeliveryOverdue,
} from '../../../../shared/sales/order-status';
import type { TranslatableField } from '../../../../shared/types/i18n';
import type {
  ReportAttentionItem,
  ReportChart,
  ReportColumnDef,
  ReportCurrencyMode,
  ReportKpiCard,
  ReportResult,
  ReportRow,
  ReportRunParams,
  ReportSection,
} from '../../../../shared/types/reports';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import {
  aggregateDebtsByCurrency,
  aggregateMoneyByCurrency,
  aggregateProfitByCurrency,
  businessIsoDate,
  compareCurrencies,
  resolveCurrencyPeriod,
  roundMoney2,
} from '../../common/finance/currency-aggregates';
import { PrismaService } from '../../common/prisma';
import { readCompanySettings } from '../../common/utils/company-settings';
import { AccountingReportsService } from '../accounting/reports/accounting-reports.service';
import {
  getReportDefinition,
  type ReportDefinition,
} from './definitions/report-definitions';
import {
  buildExecutiveSummary,
  buildSingleLineSummary,
  computeChangePercent,
  formatIsoDateDot,
  type ReportLocale,
} from './reports-summary';

const DEFAULT_OVERDUE_DAYS = 30;
const MAX_ATTENTION_ITEMS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

function readLocalized(value: unknown, fallback = ''): TranslatableField {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const uz = typeof obj.uz === 'string' && obj.uz.trim() ? obj.uz.trim() : '';
    const ru = typeof obj.ru === 'string' && obj.ru.trim() ? obj.ru.trim() : '';
    if (uz || ru) {
      return { uz: uz || ru, ru: ru || uz };
    }
  }
  if (typeof value === 'string' && value.trim()) {
    return { uz: value.trim(), ru: value.trim() };
  }
  return { uz: fallback, ru: fallback };
}

function currencyMatches(currency: string, mode: ReportCurrencyMode): boolean {
  if (mode === 'ALL_SEPARATED') return true;
  return currency === mode;
}

function computeTotals(columns: ReportColumnDef[], rows: ReportRow[]) {
  const totalsByCurrency: Record<string, Record<string, number>> = {};
  const numericTotals: Record<string, number> = {};

  for (const col of columns) {
    if (!col.summable) continue;
    if (col.type === 'money' && col.currencyKey) {
      for (const row of rows) {
        const currency = String(row.cells[col.currencyKey] ?? '').trim();
        const val = Number(row.cells[col.key] ?? 0);
        if (!currency || !Number.isFinite(val)) continue;
        totalsByCurrency[currency] ??= {};
        totalsByCurrency[currency][col.key] = roundMoney2(
          (totalsByCurrency[currency][col.key] ?? 0) + val,
        );
      }
    } else if (col.type === 'number') {
      let sum = 0;
      for (const row of rows) {
        const val = Number(row.cells[col.key] ?? 0);
        if (Number.isFinite(val)) sum += val;
      }
      numericTotals[col.key] = roundMoney2(sum);
    }
  }

  return { totalsByCurrency, numericTotals };
}

function computePayloadHash(input: {
  reportCode: string;
  periodFrom: string;
  periodTo: string;
  currencyMode: string;
  rowCount: number;
  totalsByCurrency: Record<string, Record<string, number>>;
  numericTotals: Record<string, number>;
  kpis: ReportKpiCard[];
}): string {
  const canonical = JSON.stringify({
    reportCode: input.reportCode,
    periodFrom: input.periodFrom,
    periodTo: input.periodTo,
    currencyMode: input.currencyMode,
    rowCount: input.rowCount,
    totalsByCurrency: Object.keys(input.totalsByCurrency)
      .sort(compareCurrencies)
      .reduce<Record<string, Record<string, number>>>((acc, curr) => {
        const inner = input.totalsByCurrency[curr];
        acc[curr] = Object.keys(inner)
          .sort()
          .reduce<Record<string, number>>((iAcc, k) => {
            iAcc[k] = roundMoney2(inner[k]);
            return iAcc;
          }, {});
        return acc;
      }, {}),
    numericTotals: Object.keys(input.numericTotals)
      .sort()
      .reduce<Record<string, number>>((acc, k) => {
        acc[k] = roundMoney2(input.numericTotals[k]);
        return acc;
      }, {}),
    kpis: input.kpis.map((k) => ({
      key: k.key,
      values: [...k.values]
        .sort((a, b) => compareCurrencies(a.currency ?? '', b.currency ?? ''))
        .map((v) => ({ c: v.currency ?? '', v: roundMoney2(v.value) })),
    })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function isPrivilegedConfidentialRole(
  user?: Partial<AuthenticatedUser>,
): boolean {
  const roles = new Set(user?.roles ?? []);
  return (
    roles.has('super_admin') ||
    roles.has('company_admin') ||
    roles.has('manager') ||
    roles.has('accountant')
  );
}

@Injectable()
export class ReportsRunnerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingReports: AccountingReportsService,
  ) {}

  async run(
    tenantId: string,
    code: string,
    params: ReportRunParams,
    user: Partial<AuthenticatedUser>,
  ): Promise<ReportResult> {
    const def = getReportDefinition(code);
    if (!def) {
      throw new BadRequestException(
        `Noma'lum hisobot kodi: ${code} / Неизвестный код отчёта: ${code}`,
      );
    }

    const locale: ReportLocale = params.locale === 'ru' ? 'ru' : 'uz';
    const currencyMode: ReportCurrencyMode =
      params.currencyMode ?? 'ALL_SEPARATED';
    const period = resolveCurrencyPeriod(params.from, params.to);
    const asOf = new Date().toISOString();

    const company = await this.prisma.company.findFirst({
      where: { id: tenantId },
      select: { name: true, settings: true },
    });
    const companyName = readLocalized(company?.name, 'Company');
    const settings = readCompanySettings(company?.settings);
    const overdueDays =
      settings.dashboard?.overdueCustomerDays ?? DEFAULT_OVERDUE_DAYS;

    // Scope sales reports to own created documents for non-admin salespersons.
    const roles = new Set(user.roles ?? []);
    const isAdminOrAccountant = isPrivilegedConfidentialRole(user);
    const scopeOwnSales =
      !isAdminOrAccountant && roles.has('salesperson') && Boolean(user.id);
    const effectiveManagerId = scopeOwnSales ? user.id : params.managerId;

    const preparedBy =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      null;

    const executed = await this.executeReport(def, {
      tenantId,
      locale,
      currencyMode,
      period,
      params: { ...params, managerId: effectiveManagerId },
      overdueDays,
    });

    const { totalsByCurrency, numericTotals } = computeTotals(
      def.columns,
      executed.rows,
    );

    const summaryText =
      executed.summaryText ??
      buildSingleLineSummary({
        locale,
        rowCount: executed.rows.length,
        totalsByCurrency,
        primaryMoneyKey: def.primaryMoneyKey,
      });

    const payloadHash = computePayloadHash({
      reportCode: def.code,
      periodFrom: period.fromIso,
      periodTo: period.toIso,
      currencyMode,
      rowCount: executed.rows.length,
      totalsByCurrency,
      numericTotals,
      kpis: executed.kpis,
    });

    return {
      meta: {
        code: def.code,
        department: def.department,
        title: def.title,
        question: def.question,
        companyName,
        periodFrom: period.fromIso,
        periodTo: period.toIso,
        previousPeriodFrom: executed.hasPreviousData
          ? period.prevFromIso
          : null,
        previousPeriodTo: executed.hasPreviousData ? period.prevToIso : null,
        currencyMode,
        locale,
        asOf,
        timezone: 'Asia/Tashkent',
        preparedBy,
        isConfidential: def.isConfidential,
        requiresSignature: def.requiresSignature,
        showPoweredByFooter: settings.reports?.showPoweredByFooter ?? true,
        confidentialWatermark: settings.reports?.confidentialWatermark ?? false,
      },
      summaryText,
      kpis: executed.kpis,
      columns: def.columns,
      rows: executed.rows,
      totalsByCurrency,
      numericTotals,
      sections: executed.sections,
      attentionItems: executed.attentionItems,
      charts: executed.charts,
      rowCount: executed.rows.length,
      isEmpty: executed.rows.length === 0 && !executed.kpis.length,
      payloadHash,
    };
  }

  private async executeReport(
    def: ReportDefinition,
    ctx: {
      tenantId: string;
      locale: ReportLocale;
      currencyMode: ReportCurrencyMode;
      period: ReturnType<typeof resolveCurrencyPeriod>;
      params: ReportRunParams;
      overdueDays: number;
    },
  ): Promise<{
    rows: ReportRow[];
    kpis: ReportKpiCard[];
    summaryText?: string;
    sections?: ReportSection[];
    attentionItems?: ReportAttentionItem[];
    charts?: ReportChart[];
    hasPreviousData?: boolean;
  }> {
    switch (def.code) {
      case 'executive-monthly':
        return this.runExecutive(ctx, true);
      case 'executive-weekly':
        return this.runExecutive(ctx, false);
      case 'sales-journal':
        return this.runSalesJournal(ctx);
      case 'sales-by-customer':
        return this.runSalesByCustomer(ctx);
      case 'sales-by-product-profit':
        return this.runSalesByProductProfit(ctx);
      case 'sales-orders':
        return this.runSalesOrders(ctx);
      case 'purchases-journal':
        return this.runPurchasesJournal(ctx);
      case 'inventory-stock':
        return this.runInventoryStock(ctx);
      case 'inventory-low-stock':
        return this.runInventoryLowStock(ctx);
      case 'production-documents':
        return this.runProductionDocuments(ctx);
      case 'finance-statement':
        return this.runFinanceStatement(ctx);
      case 'accounting-pnl':
        return this.runAccountingPnl(ctx);
      case 'counterparties-reconciliation':
        return this.runCounterpartiesReconciliation(ctx);
      case 'counterparties-overdue':
        return this.runCounterpartiesOverdue(ctx);
      case 'purchases-by-supplier':
        return this.runPurchasesBySupplier(ctx);
      case 'inventory-movements':
        return this.runInventoryMovements(ctx);
      case 'production-material-usage':
        return this.runProductionMaterialUsage(ctx);
      case 'production-cost-breakdown':
        return this.runProductionCostBreakdown(ctx);
      case 'finance-cash-flow':
        return this.runFinanceCashFlow(ctx);
      case 'finance-conversions':
        return this.runFinanceConversions(ctx);
      case 'finance-expenses':
        return this.runFinanceExpenses(ctx);
      case 'accounting-balance':
        return this.runAccountingBalance(ctx);
      case 'accounting-osv':
        return this.runAccountingOsv(ctx);
      default:
        throw new BadRequestException(`Unsupported report code: ${def.code}`);
    }
  }

  private async runSalesJournal(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: SalesDocStatus.POSTED,
        invoiceDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.warehouseId
          ? { warehouseId: ctx.params.warehouseId }
          : {}),
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.params.managerId ? { createdById: ctx.params.managerId } : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { name: true } } },
      orderBy: { invoiceDate: 'desc' },
      take: ctx.params.limit ?? 100000,
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = invoices
      .filter((inv) => {
        if (!q) return true;
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.counterparty.name.toLowerCase().includes(q)
        );
      })
      .map((inv) => {
        const total = roundMoney2(Number(inv.totalAmount));
        const paid = roundMoney2(Number(inv.paidAmount));
        const debt = roundMoney2(Math.max(0, total - paid));
        return {
          id: inv.id,
          href: `/sales/${inv.id}`,
          cells: {
            date: businessIsoDate(inv.invoiceDate),
            docNumber: inv.invoiceNumber,
            counterparty: inv.counterparty.name,
            currency: inv.currency,
            totalAmount: total,
            paidAmount: paid,
            debtAmount: debt,
            status: inv.paymentStatus,
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runSalesOrders(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const orders = await this.prisma.salesOrder.findMany({
      where: {
        tenantId: ctx.tenantId,
        orderDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.warehouseId
          ? { warehouseId: ctx.params.warehouseId }
          : {}),
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.params.managerId
          ? { assignedSellerId: ctx.params.managerId }
          : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: {
        counterparty: { select: { name: true } },
        items: { select: { quantity: true, shippedQty: true } },
      },
      orderBy: { orderDate: 'desc' },
      take: ctx.params.limit ?? 100000,
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    let overdueCount = 0;
    let unpaidOrPartialCount = 0;
    const rows: ReportRow[] = orders
      .filter((ord) => {
        if (!q) return true;
        return (
          ord.orderNumber.toLowerCase().includes(q) ||
          ord.counterparty.name.toLowerCase().includes(q)
        );
      })
      .map((ord) => {
        const pm = computeOrderPaymentMetrics({
          totalAmount: ord.totalAmount,
          paidAmount: ord.paidAmount,
          currency: ord.currency,
        });
        const sm = computeOrderShippingMetrics(ord.items);
        const delivery = computeDeliveryOverdue(ord.deliveryDate, ord.status);
        if (delivery.isOverdue) overdueCount++;
        if (
          ord.status !== 'CANCELLED' &&
          (pm.paymentStatus === 'UNPAID' ||
            pm.paymentStatus === 'PARTIALLY_PAID')
        ) {
          unpaidOrPartialCount++;
        }
        return {
          id: ord.id,
          href: `/sales/orders/${ord.id}`,
          cells: {
            date: businessIsoDate(ord.orderDate),
            docNumber: ord.orderNumber,
            counterparty: ord.counterparty.name,
            status: ord.status,
            shippingStatus: sm.shippingStatus,
            paymentStatus: pm.paymentStatus,
            overdueDays: delivery.daysOverdue,
            currency: ord.currency,
            totalAmount: pm.totalAmount,
            paidAmount: pm.paidAmount,
            remainingAmount:
              ord.status === 'CANCELLED' ? 0 : pm.remainingAmount,
          },
        };
      });

    return {
      rows,
      kpis: [
        {
          key: 'ordersCount',
          label: { uz: 'Jami buyurtmalar', ru: 'Всего заказов' },
          values: [{ value: rows.length }],
        },
        {
          key: 'overdueOrders',
          label: { uz: 'Kechikkan', ru: 'Просроченные' },
          values: [{ value: overdueCount }],
        },
        {
          key: 'pendingPayments',
          label: { uz: 'To‘lov kutilmoqda', ru: 'Ожидают оплаты' },
          values: [{ value: unpaidOrPartialCount }],
        },
      ],
    };
  }

  private async runSalesByCustomer(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: SalesDocStatus.POSTED,
        invoiceDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.params.managerId ? { createdById: ctx.params.managerId } : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { id: true, name: true } } },
    });

    const agg = new Map<
      string,
      {
        counterpartyId: string;
        name: string;
        currency: string;
        docsCount: number;
        totalAmount: number;
        paidAmount: number;
      }
    >();

    for (const inv of invoices) {
      const key = `${inv.counterpartyId}::${inv.currency}`;
      const existing = agg.get(key) ?? {
        counterpartyId: inv.counterpartyId,
        name: inv.counterparty.name,
        currency: inv.currency,
        docsCount: 0,
        totalAmount: 0,
        paidAmount: 0,
      };
      existing.docsCount += 1;
      existing.totalAmount += Number(inv.totalAmount);
      existing.paidAmount += Number(inv.paidAmount);
      agg.set(key, existing);
    }

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = Array.from(agg.values())
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          compareCurrencies(a.currency, b.currency) ||
          b.totalAmount - a.totalAmount,
      )
      .map((r) => {
        const total = roundMoney2(r.totalAmount);
        const paid = roundMoney2(r.paidAmount);
        return {
          id: `${r.counterpartyId}-${r.currency}`,
          href: `/counterparties/${r.counterpartyId}`,
          cells: {
            counterparty: r.name,
            currency: r.currency,
            docsCount: r.docsCount,
            totalAmount: total,
            paidAmount: paid,
            debtAmount: roundMoney2(Math.max(0, total - paid)),
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runSalesByProductProfit(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const items = await this.prisma.salesInvoiceItem.findMany({
      where: {
        invoice: {
          tenantId: ctx.tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: ctx.period.from, lte: ctx.period.to },
          ...(ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : {}),
          ...(ctx.currencyMode !== 'ALL_SEPARATED'
            ? { currency: ctx.currencyMode }
            : {}),
        },
      },
      include: {
        product: { select: { id: true, name: true } },
        invoice: { select: { currency: true, exchangeRate: true } },
      },
    });

    const agg = new Map<
      string,
      {
        productId: string;
        name: string;
        currency: string;
        quantity: number;
        revenue: number;
        cogs: number;
      }
    >();

    for (const item of items) {
      const currency = item.invoice.currency;
      const key = `${item.productId}::${currency}`;
      const localized = readLocalized(item.product.name, item.productId);
      const entry = agg.get(key) ?? {
        productId: item.productId,
        name: localized[ctx.locale],
        currency,
        quantity: 0,
        revenue: 0,
        cogs: 0,
      };
      const netRevenue = Number(item.totalPrice) - Number(item.vatAmount || 0);
      const cogsUzs = Number(item.lineCogs || 0);
      const rate = Number(item.invoice.exchangeRate);
      const cogsInCurrency =
        currency === LEDGER_CURRENCY ? cogsUzs : rate > 0 ? cogsUzs / rate : 0;
      entry.quantity += Number(item.quantity);
      entry.revenue += netRevenue;
      entry.cogs += cogsInCurrency;
      agg.set(key, entry);
    }

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = Array.from(agg.values())
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          compareCurrencies(a.currency, b.currency) ||
          b.revenue - b.cogs - (a.revenue - a.cogs),
      )
      .map((r) => {
        const rev = roundMoney2(r.revenue);
        const cogs = roundMoney2(r.cogs);
        return {
          id: `${r.productId}-${r.currency}`,
          href: `/products/${r.productId}`,
          cells: {
            product: r.name,
            currency: r.currency,
            quantity: roundMoney2(r.quantity),
            revenue: rev,
            cogs,
            profit: roundMoney2(rev - cogs),
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runPurchasesJournal(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const receipts = await this.prisma.purchaseReceipt.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: PurchaseDocStatus.POSTED,
        docDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.warehouseId
          ? { warehouseId: ctx.params.warehouseId }
          : {}),
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { name: true } } },
      orderBy: { docDate: 'desc' },
      take: ctx.params.limit ?? 100000,
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = receipts
      .filter((rec) => {
        if (!q) return true;
        return (
          rec.docNumber.toLowerCase().includes(q) ||
          rec.counterparty.name.toLowerCase().includes(q)
        );
      })
      .map((rec) => {
        const total = roundMoney2(Number(rec.totalAmount));
        const paid = roundMoney2(Number(rec.paidAmount));
        return {
          id: rec.id,
          href: `/purchases/${rec.id}`,
          cells: {
            date: businessIsoDate(rec.docDate),
            docNumber: rec.docNumber,
            counterparty: rec.counterparty.name,
            currency: rec.currency,
            totalAmount: total,
            paidAmount: paid,
            debtAmount: roundMoney2(Math.max(0, total - paid)),
            status: rec.paymentStatus,
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runInventoryStock(ctx: {
    tenantId: string;
    locale: ReportLocale;
    params: ReportRunParams;
  }) {
    const [levels, batches] = await Promise.all([
      this.prisma.stockLevel.findMany({
        where: {
          tenantId: ctx.tenantId,
          quantity: { gt: 0 },
          ...(ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : {}),
        },
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              unitOfMeasure: true,
            },
          },
        },
      }),
      this.prisma.productBatch.findMany({
        where: {
          tenantId: ctx.tenantId,
          remainingQty: { gt: 0 },
          ...(ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : {}),
        },
        select: {
          productId: true,
          remainingQty: true,
          landedCost: true,
        },
      }),
    ]);

    const batchTotals = new Map<string, { qty: number; value: number }>();
    for (const b of batches) {
      const entry = batchTotals.get(b.productId) ?? { qty: 0, value: 0 };
      const qty = Number(b.remainingQty);
      entry.qty += qty;
      entry.value += qty * Number(b.landedCost);
      batchTotals.set(b.productId, entry);
    }

    const stockByProduct = new Map<
      string,
      { id: string; sku: string; name: string; unit: string; qty: number }
    >();
    for (const lv of levels) {
      const localized = readLocalized(lv.product.name, lv.product.sku);
      const existing = stockByProduct.get(lv.productId) ?? {
        id: lv.productId,
        sku: lv.product.sku,
        name: localized[ctx.locale],
        unit: String(lv.product.unitOfMeasure),
        qty: 0,
      };
      existing.qty += Number(lv.quantity);
      stockByProduct.set(lv.productId, existing);
    }

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = Array.from(stockByProduct.values())
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const bt = batchTotals.get(p.id);
        const value = roundMoney2(bt?.value ?? 0);
        const unitCost = bt && bt.qty > 0 ? roundMoney2(bt.value / bt.qty) : 0;
        return {
          id: p.id,
          href: `/products/${p.id}`,
          cells: {
            product: p.name,
            sku: p.sku,
            unit: p.unit,
            quantity: roundMoney2(p.qty),
            currency: LEDGER_CURRENCY,
            unitCost,
            value,
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runInventoryLowStock(ctx: {
    tenantId: string;
    locale: ReportLocale;
    params: ReportRunParams;
  }) {
    const products = await this.prisma.product.findMany({
      where: {
        tenantId: ctx.tenantId,
        isActive: true,
        minStockAlert: { gt: 0 },
      },
      include: {
        stockLevels: {
          where: ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : undefined,
          select: { quantity: true },
        },
      },
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = products
      .map((p) => {
        const qty = roundMoney2(
          p.stockLevels.reduce((s, lv) => s + Number(lv.quantity), 0),
        );
        const minAlert = roundMoney2(Number(p.minStockAlert));
        const name = readLocalized(p.name, p.sku)[ctx.locale];
        return {
          p,
          qty,
          minAlert,
          name,
          shortage: roundMoney2(minAlert - qty),
        };
      })
      .filter((x) => x.qty < x.minAlert)
      .filter(
        (x) =>
          !q ||
          x.name.toLowerCase().includes(q) ||
          x.p.sku.toLowerCase().includes(q),
      )
      .sort((a, b) => b.shortage - a.shortage)
      .map((x) => ({
        id: x.p.id,
        href: `/products/${x.p.id}`,
        cells: {
          product: x.name,
          sku: x.p.sku,
          unit: String(x.p.unitOfMeasure),
          quantity: x.qty,
          minAlert: x.minAlert,
          shortage: x.shortage,
        },
      }));

    return { rows, kpis: [] };
  }

  private async runProductionDocuments(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const docs = await this.prisma.productionDocument.findMany({
      where: {
        tenantId: ctx.tenantId,
        docDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.warehouseId
          ? { warehouseId: ctx.params.warehouseId }
          : {}),
      },
      include: { product: { select: { name: true, sku: true } } },
      orderBy: { docDate: 'desc' },
      take: ctx.params.limit ?? 100000,
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = docs
      .filter((d) => {
        if (!q) return true;
        const name = readLocalized(d.product.name, d.product.sku)[ctx.locale];
        return (
          d.docNumber.toLowerCase().includes(q) ||
          name.toLowerCase().includes(q)
        );
      })
      .map((d) => {
        const qty =
          d.status === ManufacturingStatus.COMPLETED && d.producedQuantity
            ? Number(d.producedQuantity)
            : Number(d.plannedQuantity);
        return {
          id: d.id,
          href: `/production/${d.id}`,
          cells: {
            date: businessIsoDate(d.docDate),
            docNumber: d.docNumber,
            product: readLocalized(d.product.name, d.product.sku)[ctx.locale],
            quantity: roundMoney2(qty),
            status: d.status,
            currency: LEDGER_CURRENCY,
            totalCost: roundMoney2(Number(d.totalCost)),
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runFinanceStatement(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const txs = await this.prisma.financeTransaction.findMany({
      where: {
        tenantId: ctx.tenantId,
        isDeleted: false,
        status: TransactionStatus.POSTED,
        transactionDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: {
        account: { select: { name: true, accountType: true } },
        counterparty: { select: { name: true } },
      },
      orderBy: { transactionDate: 'desc' },
      take: ctx.params.limit ?? 100000,
    });

    const q = ctx.params.search?.trim().toLowerCase() ?? '';
    const rows: ReportRow[] = txs
      .filter((t) => {
        if (!q) return true;
        return (
          (t.docNumber ?? '').toLowerCase().includes(q) ||
          (t.counterparty?.name ?? '').toLowerCase().includes(q) ||
          (t.comment ?? '').toLowerCase().includes(q)
        );
      })
      .map((t) => {
        const amt = roundMoney2(Number(t.amount));
        const inflow = t.direction === TransactionDirection.INCOME ? amt : 0;
        const outflow =
          t.direction === TransactionDirection.EXPENSE ||
          t.direction === TransactionDirection.TRANSFER
            ? amt
            : 0;
        return {
          id: t.id,
          href: `/finance`,
          cells: {
            date: businessIsoDate(t.transactionDate),
            account: readLocalized(t.account.name, t.account.accountType)[
              ctx.locale
            ],
            docNumber: t.docNumber ?? '-',
            counterparty: t.counterparty?.name || t.comment || '-',
            currency: t.currency,
            inflow,
            outflow,
          },
        };
      });

    return { rows, kpis: [] };
  }

  private async runAccountingPnl(ctx: {
    tenantId: string;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const profit = await aggregateProfitByCurrency(
      this.prisma,
      ctx.tenantId,
      ctx.period,
    );

    const rows: ReportRow[] = profit.byCurrency
      .filter((r) => currencyMatches(r.currency, ctx.currencyMode))
      .map((r) => ({
        id: r.currency,
        cells: {
          currency: r.currency,
          revenue: r.revenue,
          cogs: r.cogs,
          expenses: r.operatingExpense,
          profit: r.netProfit,
        },
      }));

    return { rows, kpis: [] };
  }

  private async runCounterpartiesReconciliation(ctx: {
    tenantId: string;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const entries = await this.prisma.counterpartySettlementEntry.findMany({
      where: {
        tenantId: ctx.tenantId,
        effectiveAt: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { name: true } } },
      orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }],
      take: ctx.params.limit ?? 100000,
    });

    const runningByKey = new Map<string, number>();
    const rows: ReportRow[] = entries.map((e) => {
      const amount = Number(e.amount);
      const isReceivableSide = e.side === 'CUSTOMER';
      const debit = isReceivableSide && amount > 0 ? roundMoney2(amount) : 0;
      const credit =
        !isReceivableSide && amount > 0
          ? roundMoney2(amount)
          : isReceivableSide && amount < 0
            ? roundMoney2(Math.abs(amount))
            : 0;
      const runKey = `${e.counterpartyId}::${e.currency}`;
      const nextBalance = roundMoney2(
        (runningByKey.get(runKey) ?? 0) + (isReceivableSide ? amount : -amount),
      );
      runningByKey.set(runKey, nextBalance);

      return {
        id: e.id,
        href: `/counterparties/${e.counterpartyId}`,
        cells: {
          date: businessIsoDate(e.effectiveAt),
          counterparty: e.counterparty.name,
          docType: e.sourceDocType,
          currency: e.currency,
          debit,
          credit,
          balance: nextBalance,
        },
      };
    });

    return { rows, kpis: [] };
  }

  private async runCounterpartiesOverdue(ctx: {
    tenantId: string;
    currencyMode: ReportCurrencyMode;
    params: ReportRunParams;
    overdueDays: number;
  }) {
    const cutoff = new Date(Date.now() - ctx.overdueDays * DAY_MS);
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: SalesDocStatus.POSTED,
        invoiceDate: { lte: cutoff },
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.params.managerId ? { createdById: ctx.params.managerId } : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { name: true } } },
      orderBy: { invoiceDate: 'asc' },
    });

    const nowMs = Date.now();
    const rows: ReportRow[] = invoices
      .map((inv) => {
        const debt = roundMoney2(
          Number(inv.totalAmount) - Number(inv.paidAmount),
        );
        const overdueDays = Math.max(
          0,
          Math.floor((nowMs - inv.invoiceDate.getTime()) / DAY_MS) -
            ctx.overdueDays,
        );
        return { inv, debt, overdueDays };
      })
      .filter((x) => x.debt > 0)
      .map((x) => ({
        id: x.inv.id,
        href: `/sales/${x.inv.id}`,
        cells: {
          counterparty: x.inv.counterparty.name,
          docNumber: x.inv.invoiceNumber,
          date: businessIsoDate(x.inv.invoiceDate),
          currency: x.inv.currency,
          overdueAmount: x.debt,
          overdueDays: x.overdueDays,
        },
      }));

    return { rows, kpis: [] };
  }

  private async runPurchasesBySupplier(ctx: {
    tenantId: string;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const receipts = await this.prisma.purchaseReceipt.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: PurchaseDocStatus.POSTED,
        docDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.counterpartyId
          ? { counterpartyId: ctx.params.counterpartyId }
          : {}),
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { counterparty: { select: { id: true, name: true } } },
    });
    const agg = new Map<
      string,
      {
        id: string;
        name: string;
        currency: string;
        docsCount: number;
        totalAmount: number;
        paidAmount: number;
      }
    >();
    for (const r of receipts) {
      const key = `${r.counterpartyId}::${r.currency}`;
      const e = agg.get(key) ?? {
        id: r.counterpartyId,
        name: r.counterparty.name,
        currency: r.currency,
        docsCount: 0,
        totalAmount: 0,
        paidAmount: 0,
      };
      e.docsCount += 1;
      e.totalAmount += Number(r.totalAmount);
      e.paidAmount += Number(r.paidAmount);
      agg.set(key, e);
    }
    const rows: ReportRow[] = Array.from(agg.values())
      .sort(
        (a, b) =>
          compareCurrencies(a.currency, b.currency) ||
          b.totalAmount - a.totalAmount,
      )
      .map((e) => {
        const total = roundMoney2(e.totalAmount);
        const paid = roundMoney2(e.paidAmount);
        return {
          id: `${e.id}-${e.currency}`,
          href: `/counterparties/${e.id}`,
          cells: {
            counterparty: e.name,
            currency: e.currency,
            docsCount: e.docsCount,
            totalAmount: total,
            paidAmount: paid,
            debtAmount: roundMoney2(Math.max(0, total - paid)),
          },
        };
      });
    return { rows, kpis: [] };
  }

  private async runInventoryMovements(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const items = await this.prisma.inventoryDocumentItem.findMany({
      where: {
        document: {
          tenantId: ctx.tenantId,
          docStatus: InventoryDocStatus.POSTED,
          docDate: { gte: ctx.period.from, lte: ctx.period.to },
          ...(ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : {}),
        },
      },
      include: {
        document: { select: { docType: true } },
        product: { select: { id: true, sku: true, name: true } },
      },
    });
    const map = new Map<
      string,
      {
        id: string;
        sku: string;
        name: string;
        inbound: number;
        outbound: number;
      }
    >();
    for (const it of items) {
      const e = map.get(it.productId) ?? {
        id: it.productId,
        sku: it.product.sku,
        name: readLocalized(it.product.name, it.product.sku)[ctx.locale],
        inbound: 0,
        outbound: 0,
      };
      const qty = Number(it.quantity);
      if (it.document.docType === InventoryDocType.INBOUND) e.inbound += qty;
      else if (it.document.docType === InventoryDocType.OUTBOUND)
        e.outbound += qty;
      map.set(it.productId, e);
    }
    const rows: ReportRow[] = Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({
        id: e.id,
        href: `/products/${e.id}`,
        cells: {
          product: e.name,
          sku: e.sku,
          inbound: roundMoney2(e.inbound),
          outbound: roundMoney2(e.outbound),
          netChange: roundMoney2(e.inbound - e.outbound),
        },
      }));
    return { rows, kpis: [] };
  }

  private async runProductionMaterialUsage(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const lines = await this.prisma.productionMaterialLine.findMany({
      where: {
        productionDocument: {
          tenantId: ctx.tenantId,
          docDate: { gte: ctx.period.from, lte: ctx.period.to },
          ...(ctx.params.warehouseId
            ? { warehouseId: ctx.params.warehouseId }
            : {}),
        },
      },
      include: { product: { select: { id: true, sku: true, name: true } } },
    });
    const map = new Map<
      string,
      { id: string; name: string; planned: number; actual: number }
    >();
    for (const l of lines) {
      const e = map.get(l.productId) ?? {
        id: l.productId,
        name: readLocalized(l.product.name, l.product.sku)[ctx.locale],
        planned: 0,
        actual: 0,
      };
      e.planned += Number(l.plannedQuantity);
      e.actual += Number(l.actualQuantity ?? l.plannedQuantity);
      map.set(l.productId, e);
    }
    const rows: ReportRow[] = Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({
        id: e.id,
        href: `/products/${e.id}`,
        cells: {
          material: e.name,
          plannedQty: roundMoney2(e.planned),
          actualQty: roundMoney2(e.actual),
          diffPct: computeChangePercent(e.actual, e.planned),
        },
      }));
    return { rows, kpis: [] };
  }

  private async runProductionCostBreakdown(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
    params: ReportRunParams;
  }) {
    const docs = await this.prisma.productionDocument.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: ManufacturingStatus.COMPLETED,
        docDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.params.warehouseId
          ? { warehouseId: ctx.params.warehouseId }
          : {}),
      },
      include: { product: { select: { name: true, sku: true } } },
      orderBy: { docDate: 'desc' },
    });
    const rows: ReportRow[] = docs.map((d) => ({
      id: d.id,
      href: `/production/${d.id}`,
      cells: {
        docNumber: d.docNumber,
        product: readLocalized(d.product.name, d.product.sku)[ctx.locale],
        quantity: roundMoney2(Number(d.producedQuantity ?? d.plannedQuantity)),
        currency: LEDGER_CURRENCY,
        materialCost: roundMoney2(Number(d.actualMaterialCost)),
        extraCost: roundMoney2(Number(d.extraCost)),
        totalCost: roundMoney2(Number(d.totalCost)),
        unitCost: roundMoney2(Number(d.unitCost)),
      },
    }));
    return { rows, kpis: [] };
  }

  private async runFinanceCashFlow(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const txs = await this.prisma.financeTransaction.findMany({
      where: {
        tenantId: ctx.tenantId,
        isDeleted: false,
        status: TransactionStatus.POSTED,
        direction: {
          in: [TransactionDirection.INCOME, TransactionDirection.EXPENSE],
        },
        transactionDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { transactionType: { select: { name: true } } },
    });
    const map = new Map<
      string,
      { category: string; currency: string; inflow: number; outflow: number }
    >();
    for (const tx of txs) {
      const cat = tx.transactionType
        ? readLocalized(tx.transactionType.name, '')[ctx.locale]
        : tx.direction === TransactionDirection.INCOME
          ? ctx.locale === 'ru'
            ? 'Прочие поступления'
            : 'Boshqa kirimlar'
          : ctx.locale === 'ru'
            ? 'Прочие расходы'
            : 'Boshqa xarajatlar';
      const key = `${cat}::${tx.currency}`;
      const e = map.get(key) ?? {
        category: cat,
        currency: tx.currency,
        inflow: 0,
        outflow: 0,
      };
      if (tx.direction === TransactionDirection.INCOME)
        e.inflow += Number(tx.amount);
      else e.outflow += Number(tx.amount);
      map.set(key, e);
    }
    const rows: ReportRow[] = Array.from(map.values())
      .sort(
        (a, b) =>
          compareCurrencies(a.currency, b.currency) ||
          a.category.localeCompare(b.category),
      )
      .map((e) => ({
        id: `${e.category}-${e.currency}`,
        cells: {
          category: e.category,
          currency: e.currency,
          inflow: roundMoney2(e.inflow),
          outflow: roundMoney2(e.outflow),
          net: roundMoney2(e.inflow - e.outflow),
        },
      }));
    return { rows, kpis: [] };
  }

  private async runFinanceConversions(ctx: {
    tenantId: string;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const list = await this.prisma.currencyExchange.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: TransactionStatus.POSTED,
        reversedOfId: null,
        date: { gte: ctx.period.from, lte: ctx.period.to },
      },
      include: {
        fromAccount: { select: { currency: true } },
        toAccount: { select: { currency: true } },
      },
      orderBy: { date: 'desc' },
    });
    const rows: ReportRow[] = list.map((x) => ({
      id: x.id,
      href: '/finance',
      cells: {
        date: businessIsoDate(x.date),
        docNumber: x.docNumber,
        direction: `${x.fromAccount.currency} → ${x.toAccount.currency}`,
        fromAmount: roundMoney2(Number(x.fromAmount)),
        toAmount: roundMoney2(Number(x.toAmount)),
        rate: Number(x.rate),
        feeAmount: roundMoney2(Number(x.feeAmount ?? 0)),
      },
    }));
    return { rows, kpis: [] };
  }

  private async runFinanceExpenses(ctx: {
    tenantId: string;
    locale: ReportLocale;
    currencyMode: ReportCurrencyMode;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const txs = await this.prisma.financeTransaction.findMany({
      where: {
        tenantId: ctx.tenantId,
        isDeleted: false,
        status: TransactionStatus.POSTED,
        direction: TransactionDirection.EXPENSE,
        transactionDate: { gte: ctx.period.from, lte: ctx.period.to },
        ...(ctx.currencyMode !== 'ALL_SEPARATED'
          ? { currency: ctx.currencyMode }
          : {}),
      },
      include: { transactionType: { select: { name: true } } },
    });
    const map = new Map<
      string,
      { category: string; currency: string; count: number; amount: number }
    >();
    for (const tx of txs) {
      const cat = tx.transactionType
        ? readLocalized(tx.transactionType.name, '')[ctx.locale]
        : ctx.locale === 'ru'
          ? 'Прочие расходы'
          : 'Boshqa xarajatlar';
      const key = `${cat}::${tx.currency}`;
      const e = map.get(key) ?? {
        category: cat,
        currency: tx.currency,
        count: 0,
        amount: 0,
      };
      e.count += 1;
      e.amount += Number(tx.amount);
      map.set(key, e);
    }
    const rows: ReportRow[] = Array.from(map.values())
      .sort(
        (a, b) =>
          compareCurrencies(a.currency, b.currency) || b.amount - a.amount,
      )
      .map((e) => ({
        id: `${e.category}-${e.currency}`,
        cells: {
          category: e.category,
          currency: e.currency,
          count: e.count,
          amount: roundMoney2(e.amount),
        },
      }));
    return { rows, kpis: [] };
  }

  private async runAccountingBalance(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const bal = await this.accountingReports.balanceReport(
      ctx.tenantId,
      ctx.period.toIso,
    );
    const rows: ReportRow[] = [];
    const pushSection = (
      sectionLabel: string,
      items: typeof bal.assets,
      prefix: string,
    ) => {
      items.forEach((item, idx) => {
        rows.push({
          id: `${prefix}-${idx}`,
          cells: {
            section: sectionLabel,
            item: item.name[ctx.locale],
            currency: bal.currency,
            amount: item.amount,
          },
        });
      });
    };
    pushSection(
      ctx.locale === 'ru' ? 'Активы' : 'Aktivlar (mol-mulk)',
      bal.assets,
      'asset',
    );
    pushSection(
      ctx.locale === 'ru' ? 'Обязательства' : 'Majburiyatlar (qarzlar)',
      bal.liabilities,
      'liab',
    );
    pushSection(
      ctx.locale === 'ru' ? 'Капитал' : 'Sof kapital',
      bal.equity,
      'eq',
    );
    return { rows, kpis: [] };
  }

  private async runAccountingOsv(ctx: {
    tenantId: string;
    locale: ReportLocale;
    period: ReturnType<typeof resolveCurrencyPeriod>;
  }) {
    const tb = await this.accountingReports.getTrialBalance(
      ctx.tenantId,
      ctx.period.fromIso,
      ctx.period.toIso,
    );
    const rows: ReportRow[] = tb.items
      .filter(
        (i) =>
          i.openingBalance !== 0 ||
          i.debitTurnover !== 0 ||
          i.creditTurnover !== 0 ||
          i.closingBalance !== 0,
      )
      .map((i) => ({
        id: i.accountId,
        href: `/accounting/journal?account=${encodeURIComponent(i.accountCode)}`,
        cells: {
          code: i.accountCode,
          name: i.accountAlias?.[ctx.locale] ?? i.accountName[ctx.locale],
          currency: tb.currency,
          opening: i.openingBalance,
          debit: i.debitTurnover,
          credit: i.creditTurnover,
          closing: i.closingBalance,
        },
      }));
    return { rows, kpis: [] };
  }

  private async runExecutive(
    ctx: {
      tenantId: string;
      locale: ReportLocale;
      currencyMode: ReportCurrencyMode;
      period: ReturnType<typeof resolveCurrencyPeriod>;
      params: ReportRunParams;
      overdueDays: number;
    },
    includeFullSections: boolean,
  ) {
    const [
      money,
      profit,
      debts,
      salesRows,
      prevSalesRows,
      overdueResult,
      lowStockResult,
      stockResult,
      purchaseRows,
      financeRows,
    ] = await Promise.all([
      aggregateMoneyByCurrency(this.prisma, ctx.tenantId, ctx.period),
      includeFullSections
        ? aggregateProfitByCurrency(this.prisma, ctx.tenantId, ctx.period)
        : Promise.resolve({ byCurrency: [] }),
      aggregateDebtsByCurrency(this.prisma, ctx.tenantId, true, true),
      this.prisma.salesInvoice.groupBy({
        by: ['currency'],
        where: {
          tenantId: ctx.tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: ctx.period.from, lte: ctx.period.to },
          ...(ctx.currencyMode !== 'ALL_SEPARATED'
            ? { currency: ctx.currencyMode }
            : {}),
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.salesInvoice.groupBy({
        by: ['currency'],
        where: {
          tenantId: ctx.tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: ctx.period.prevFrom, lte: ctx.period.prevTo },
          ...(ctx.currencyMode !== 'ALL_SEPARATED'
            ? { currency: ctx.currencyMode }
            : {}),
        },
        _sum: { totalAmount: true },
      }),
      this.runCounterpartiesOverdue(ctx),
      this.runInventoryLowStock(ctx),
      includeFullSections
        ? this.runInventoryStock(ctx)
        : Promise.resolve({ rows: [], kpis: [] }),
      includeFullSections
        ? this.runPurchasesJournal(ctx)
        : Promise.resolve({ rows: [], kpis: [] }),
      includeFullSections
        ? this.runFinanceStatement(ctx)
        : Promise.resolve({ rows: [], kpis: [] }),
    ]);

    const prevSalesMap = new Map(
      prevSalesRows.map((r) => [
        r.currency,
        roundMoney2(Number(r._sum.totalAmount ?? 0)),
      ]),
    );
    const curSalesMap = new Map(
      salesRows.map((r) => [
        r.currency,
        roundMoney2(Number(r._sum.totalAmount ?? 0)),
      ]),
    );
    const salesCurrencies = Array.from(
      new Set([...curSalesMap.keys(), ...prevSalesMap.keys()]),
    )
      .filter((c) => currencyMatches(c, ctx.currencyMode))
      .sort(compareCurrencies);

    const hasPreviousData = prevSalesRows.some(
      (r) => Number(r._sum.totalAmount ?? 0) !== 0,
    );

    const kpis: ReportKpiCard[] = [];
    const cashEntries = money.totalsByCurrency
      .filter((t) => currencyMatches(t.currency, ctx.currencyMode))
      .sort((a, b) => compareCurrencies(a.currency, b.currency))
      .map((t) => ({
        currency: t.currency,
        value: roundMoney2(t.amount),
        previousValue: null,
        changePercent: null,
      }));
    if (cashEntries.length > 0) {
      kpis.push({
        key: 'cash',
        label: { uz: 'Pul (kassa va bank)', ru: 'Деньги (касса и банк)' },
        values: cashEntries,
      });
    }

    if (salesCurrencies.length > 0) {
      kpis.push({
        key: 'sales',
        label: { uz: 'Sotuv', ru: 'Продажи' },
        values: salesCurrencies.map((currency) => {
          const val = curSalesMap.get(currency) ?? 0;
          const prev = prevSalesMap.get(currency) ?? null;
          return {
            currency,
            value: val,
            previousValue: prev && prev !== 0 ? prev : null,
            changePercent: computeChangePercent(val, prev),
          };
        }),
      });
    }

    if (includeFullSections && profit.byCurrency.length > 0) {
      kpis.push({
        key: 'profit',
        label: { uz: 'Foyda', ru: 'Прибыль' },
        values: profit.byCurrency
          .filter((p) => currencyMatches(p.currency, ctx.currencyMode))
          .map((p) => ({
            currency: p.currency,
            value: p.netProfit,
            previousValue: p.prevNetProfit !== 0 ? p.prevNetProfit : null,
            changePercent: computeChangePercent(
              p.netProfit,
              p.prevNetProfit !== 0 ? p.prevNetProfit : null,
            ),
          })),
      });
    }

    const recValues = debts.receivable.byCurrency
      .filter((d) => currencyMatches(d.currency, ctx.currencyMode))
      .map((d) => ({ currency: d.currency, value: d.amount }));
    if (recValues.length > 0) {
      kpis.push({
        key: 'receivables',
        label: { uz: 'Menga qarz (mijozlar)', ru: 'Нам должны (клиенты)' },
        values: recValues,
      });
    }

    const payValues = debts.payable.byCurrency
      .filter((d) => currencyMatches(d.currency, ctx.currencyMode))
      .map((d) => ({ currency: d.currency, value: d.amount }));
    if (payValues.length > 0) {
      kpis.push({
        key: 'payables',
        label: {
          uz: 'Men qarzman (yetkazib beruvchilar)',
          ru: 'Мы должны (поставщики)',
        },
        values: payValues,
      });
    }

    if (includeFullSections) {
      const stockTotal = roundMoney2(
        stockResult.rows.reduce(
          (sum, r) => sum + Number(r.cells.value ?? 0),
          0,
        ),
      );
      if (
        stockTotal > 0 &&
        currencyMatches(LEDGER_CURRENCY, ctx.currencyMode)
      ) {
        kpis.push({
          key: 'inventory',
          label: { uz: 'Ombordagi mol', ru: 'Товары на складе' },
          values: [{ currency: LEDGER_CURRENCY, value: stockTotal }],
        });
      }
    }

    // Overdue sums per currency for plain summary
    const overdueTotals = new Map<string, number>();
    for (const r of overdueResult.rows) {
      const curr = String(r.cells.currency ?? '');
      const amt = Number(r.cells.overdueAmount ?? 0);
      if (curr && amt > 0) {
        overdueTotals.set(
          curr,
          roundMoney2((overdueTotals.get(curr) ?? 0) + amt),
        );
      }
    }

    const periodLabel = `${formatIsoDateDot(ctx.period.fromIso)} – ${formatIsoDateDot(ctx.period.toIso)}`;
    const summaryText = buildExecutiveSummary({
      locale: ctx.locale,
      periodLabel,
      kpis,
      overdueReceivables: Array.from(overdueTotals.entries()).map(
        ([currency, value]) => ({ currency, value }),
      ),
    });

    // Flattened KPI table as primary rows (exact mirror for Excel/CSV/table view)
    const rows: ReportRow[] = [];
    for (const kpi of kpis) {
      for (const v of kpi.values) {
        rows.push({
          id: `${kpi.key}-${v.currency ?? 'base'}`,
          cells: {
            metric: kpi.label[ctx.locale],
            currency: v.currency ?? '',
            value: v.value,
            previous: v.previousValue ?? null,
            changePct: v.changePercent ?? null,
          },
        });
      }
    }

    // Attention items (max 5, TZ §6.1)
    const attentionItems: ReportAttentionItem[] = [];
    for (const r of overdueResult.rows.slice(0, 3)) {
      attentionItems.push({
        key: `overdue-${r.id}`,
        severity: 'danger',
        title: {
          uz: `Muddati o‘tgan qarz: ${String(r.cells.counterparty)}`,
          ru: `Просроченный долг: ${String(r.cells.counterparty)}`,
        },
        detail: {
          uz: `${String(r.cells.overdueAmount)} ${String(r.cells.currency)} (${String(r.cells.overdueDays)} kun)`,
          ru: `${String(r.cells.overdueAmount)} ${String(r.cells.currency)} (${String(r.cells.overdueDays)} дн.)`,
        },
        href: r.href,
      });
    }
    for (const r of lowStockResult.rows.slice(
      0,
      MAX_ATTENTION_ITEMS - attentionItems.length,
    )) {
      attentionItems.push({
        key: `low-${r.id}`,
        severity: 'warning',
        title: {
          uz: `Kam qoldiq: ${String(r.cells.product)}`,
          ru: `Низкий остаток: ${String(r.cells.product)}`,
        },
        detail: {
          uz: `Qoldiq: ${String(r.cells.quantity)} / Min: ${String(r.cells.minAlert)}`,
          ru: `Остаток: ${String(r.cells.quantity)} / Мин: ${String(r.cells.minAlert)}`,
        },
        href: r.href,
      });
    }

    const sections: ReportSection[] = [];
    const charts: ReportChart[] = [];

    if (includeFullSections) {
      const salesJournal = await this.runSalesJournal(ctx);
      sections.push({
        key: 'sales',
        title: { uz: 'Sotuv tafsiloti', ru: 'Детализация продаж' },
        columns: getReportDefinition('sales-journal')!.columns,
        rows: salesJournal.rows.slice(0, 200),
      });
      sections.push({
        key: 'purchases',
        title: { uz: 'Xarid tafsiloti', ru: 'Детализация закупок' },
        columns: getReportDefinition('purchases-journal')!.columns,
        rows: purchaseRows.rows.slice(0, 200),
      });
      sections.push({
        key: 'finance',
        title: { uz: 'Pul harakati', ru: 'Движение денег' },
        columns: getReportDefinition('finance-statement')!.columns,
        rows: financeRows.rows.slice(0, 200),
      });
      sections.push({
        key: 'inventory',
        title: { uz: 'Ombor qoldig‘i', ru: 'Остатки на складе' },
        columns: getReportDefinition('inventory-stock')!.columns,
        rows: stockResult.rows.slice(0, 200),
      });

      // Simple daily sales chart per currency
      const dayBuckets = new Map<string, Record<string, number>>();
      for (const r of salesJournal.rows) {
        const day = String(r.cells.date ?? '');
        const curr = String(r.cells.currency ?? '');
        const amt = Number(r.cells.totalAmount ?? 0);
        if (!day || !curr) continue;
        const bucket = dayBuckets.get(day) ?? {};
        bucket[curr] = roundMoney2((bucket[curr] ?? 0) + amt);
        dayBuckets.set(day, bucket);
      }
      if (dayBuckets.size > 0) {
        charts.push({
          key: 'sales-trend',
          title: { uz: 'Sotuv dinamikasi', ru: 'Динамика продаж' },
          kind: 'bar',
          points: Array.from(dayBuckets.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([label, values]) => ({ label, values })),
        });
      }
    }

    return {
      rows,
      kpis,
      summaryText,
      sections: sections.length > 0 ? sections : undefined,
      attentionItems: attentionItems.slice(0, MAX_ATTENTION_ITEMS),
      charts: charts.length > 0 ? charts : undefined,
      hasPreviousData,
    };
  }
}
