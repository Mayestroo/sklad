import { Injectable, Logger } from '@nestjs/common';
import {
  ManufacturingStatus,
  OpeningBalanceStatus,
  ProductType,
  PurchaseDocStatus,
  PurchasePaymentStatus,
  SalesDocStatus,
  SalesPaymentStatus,
} from '@prisma/client';
import { LEDGER_CURRENCY } from '../../../../shared/constants/currency';
import { PrismaService } from '../../common/prisma';
import { AccountingReportsService } from '../accounting/reports/accounting-reports.service';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import {
  businessIsoDate,
  compareCurrencies,
  resolveCurrencyPeriod,
  aggregateMoneyByCurrency,
  aggregateProfitByCurrency,
  aggregateDebtsByCurrency,
  roundMoney2 as round2,
  type CurrencyPeriodBounds as PeriodBounds,
} from '../../common/finance/currency-aggregates';
import { readCompanySettings } from '../../common/utils/company-settings';
import type { DashboardSettings } from '../../../../shared/types/dashboard';
import type {
  CurrencyAmount,
  DashboardAttentionItem,
  DashboardAttentionSummary,
  DashboardCurrencyMetric,
  DashboardDebtsSummary,
  DashboardDynamicsPoint,
  DashboardDynamicsSummary,
  DashboardMoneySummary,
  DashboardOnboardingSummary,
  DashboardProfitSummary,
  DashboardRecentActivityItem,
  DashboardSalesSummary,
  DashboardSummaryPermissions,
  DashboardSummaryResponse,
  DashboardWidgetResult,
} from '../../../../shared/types/dashboard';
import type { TopProductItem } from '../../../../shared/types/analytics';
import { convertAmountToUzs } from '../../common/utils/transaction-exchange-rate';
import { DashboardCacheService } from './dashboard-cache.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const OVERDUE_CUSTOMER_DAYS = 30;
const UPCOMING_SUPPLIER_LOOKAHEAD_DAYS = 30;
const MAX_ATTENTION_ROWS = 5;

interface WidgetAccess {
  money: boolean;
  sales: boolean;
  profit: boolean;
  debtsReceivable: boolean;
  debtsPayable: boolean;
  attention: boolean;
  attentionRules: {
    lowStock: boolean;
    overdueCustomer: boolean;
    upcomingSupplier: boolean;
    rawMaterialNoPrice: boolean;
    productionShortage: boolean;
    accountingMismatch: boolean;
  };
  dynamics: boolean;
  dynamicsIncludePurchases: boolean;
  recentActivity: boolean;
  onboarding: boolean;
  quickActions: DashboardSummaryPermissions['quickActions'];
}

@Injectable()
export class DashboardSummaryService {
  private readonly logger = new Logger(DashboardSummaryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingReports: AccountingReportsService,
    private readonly cache: DashboardCacheService,
  ) {}

  resolveAccess(user?: Partial<AuthenticatedUser>): WidgetAccess {
    const roles = new Set(user?.roles ?? []);
    const isAdmin = roles.has('super_admin') || roles.has('company_admin');
    const perms = new Set(user?.permissions ?? []);
    const has = (slug: string) => isAdmin || perms.has(slug);

    const canFinanceView = has('finance:view');
    const canFinanceCreate = has('finance:create');
    const canSalesView = has('sales:view');
    const canSalesCreate = has('sales:create');
    const canInventoryView = has('inventory:view');
    const canInventoryCreate = has('inventory:create');
    const canProductionView = has('production:view');
    const canAccountingView = has('accounting:view');
    const canAnalyticsView = has('analytics:view');

    const money = canFinanceView || canAccountingView || canAnalyticsView;
    const sales = canSalesView || canAnalyticsView || canAccountingView;
    const profit = canAnalyticsView || canAccountingView;
    const debtsReceivable =
      canSalesView || canFinanceView || canAccountingView || canAnalyticsView;
    const debtsPayable =
      canInventoryView ||
      canFinanceView ||
      canAccountingView ||
      canAnalyticsView;

    const attentionRules = {
      lowStock: canInventoryView,
      overdueCustomer: canSalesView || canFinanceView || canAccountingView,
      upcomingSupplier: canInventoryView || canFinanceView || canAccountingView,
      rawMaterialNoPrice: canProductionView || canInventoryView,
      productionShortage: canProductionView,
      accountingMismatch: canAccountingView,
    };
    const attention = Object.values(attentionRules).some(Boolean);
    const dynamics =
      canSalesView || canInventoryView || canAnalyticsView || canAccountingView;
    const dynamicsIncludePurchases =
      canInventoryView || canAnalyticsView || canAccountingView;
    const recentActivity =
      canAccountingView || canFinanceView || canAnalyticsView;
    const onboarding =
      isAdmin || canAccountingView || canSalesCreate || canInventoryCreate;

    return {
      money,
      sales,
      profit,
      debtsReceivable,
      debtsPayable,
      attention,
      attentionRules,
      dynamics,
      dynamicsIncludePurchases,
      recentActivity,
      onboarding,
      quickActions: {
        newSale: canSalesCreate,
        newReceipt: canInventoryCreate,
        moneyInOut: canFinanceCreate,
        newExpense: canFinanceCreate,
        currencyExchange: canFinanceCreate,
        transfer: canFinanceCreate,
      },
    };
  }

  private resolvePeriod(fromParam?: string, toParam?: string): PeriodBounds {
    return resolveCurrencyPeriod(fromParam, toParam);
  }

  private async runWidget<T>(
    name: string,
    fn: () => Promise<T>,
  ): Promise<DashboardWidgetResult<T>> {
    try {
      const data = await fn();
      return { status: 'ok', data };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Dashboard widget "${name}" failed: ${message}`);
      return { status: 'error', error: message };
    }
  }

  async getSettings(tenantId: string): Promise<DashboardSettings> {
    const company = await this.prisma.company
      ?.findUnique({ where: { id: tenantId }, select: { settings: true } })
      .catch(() => null);
    const d = readCompanySettings(company?.settings).dashboard;
    return {
      overdueCustomerDays:
        typeof d?.overdueCustomerDays === 'number' && d.overdueCustomerDays > 0
          ? Math.round(d.overdueCustomerDays)
          : OVERDUE_CUSTOMER_DAYS,
      upcomingSupplierDays:
        typeof d?.upcomingSupplierDays === 'number' &&
        d.upcomingSupplierDays > 0
          ? Math.round(d.upcomingSupplierDays)
          : 3,
      showUzsEquivalentTooltip: d?.showUzsEquivalentTooltip ?? true,
    };
  }

  async updateSettings(
    tenantId: string,
    patch: Partial<DashboardSettings>,
  ): Promise<DashboardSettings> {
    const company = await this.prisma.company.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const current = (company?.settings as Record<string, unknown> | null) ?? {};
    const prevDash =
      (current.dashboard as Record<string, unknown> | undefined) ?? {};
    const nextDash = {
      ...prevDash,
      ...(patch.overdueCustomerDays !== undefined
        ? {
            overdueCustomerDays: Math.max(
              1,
              Math.min(365, Math.round(patch.overdueCustomerDays)),
            ),
          }
        : {}),
      ...(patch.upcomingSupplierDays !== undefined
        ? {
            upcomingSupplierDays: Math.max(
              1,
              Math.min(90, Math.round(patch.upcomingSupplierDays)),
            ),
          }
        : {}),
      ...(patch.showUzsEquivalentTooltip !== undefined
        ? { showUzsEquivalentTooltip: Boolean(patch.showUzsEquivalentTooltip) }
        : {}),
    };
    await this.prisma.company.update({
      where: { id: tenantId },
      data: { settings: { ...current, dashboard: nextDash } },
    });
    this.cache.invalidate(tenantId);
    return this.getSettings(tenantId);
  }

  async getSummary(
    tenantId: string,
    user: Partial<AuthenticatedUser> | undefined,
    params: { from?: string; to?: string; fresh?: boolean },
  ): Promise<DashboardSummaryResponse> {
    const period = this.resolvePeriod(params.from, params.to);
    const access = this.resolveAccess(user);
    const permSignature = JSON.stringify(access);
    const cacheKey = `${tenantId}|${period.fromIso}|${period.toIso}|${permSignature}`;

    if (!params.fresh) {
      const cached = this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const settings = await this.getSettings(tenantId);

    const [
      money,
      sales,
      profit,
      debts,
      attention,
      dynamics,
      topProducts,
      recentActivity,
      onboarding,
      latestRateDoc,
    ] = await Promise.all([
      access.money
        ? this.runWidget('money', () => this.buildMoney(tenantId, period))
        : Promise.resolve(null),
      access.sales
        ? this.runWidget('sales', () => this.buildSales(tenantId, period))
        : Promise.resolve(null),
      access.profit
        ? this.runWidget('profit', () => this.buildProfit(tenantId, period))
        : Promise.resolve(null),
      access.debtsReceivable || access.debtsPayable
        ? this.runWidget('debts', () =>
            this.buildDebts(
              tenantId,
              access.debtsReceivable,
              access.debtsPayable,
            ),
          )
        : Promise.resolve(null),
      access.attention
        ? this.runWidget('attention', () =>
            this.buildAttention(tenantId, access.attentionRules, settings),
          )
        : Promise.resolve(null),
      access.dynamics
        ? this.runWidget('dynamics', () =>
            this.buildDynamics(
              tenantId,
              period,
              access.dynamicsIncludePurchases,
            ),
          )
        : Promise.resolve(null),
      access.sales
        ? this.runWidget('topProducts', () =>
            this.buildTopProducts(tenantId, period),
          )
        : Promise.resolve(null),
      access.recentActivity
        ? this.runWidget('recentActivity', () =>
            this.buildRecentActivity(tenantId),
          )
        : Promise.resolve(null),
      access.onboarding
        ? this.runWidget('onboarding', () => this.buildOnboarding(tenantId))
        : Promise.resolve(null),
      this.prisma.exchangeRate
        ?.findFirst({
          where: {
            OR: [{ tenantId }, { tenantId: null }],
            currency: { not: LEDGER_CURRENCY },
          },
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          select: { date: true, rate: true },
        })
        .catch(() => null) ?? Promise.resolve(null),
    ]);

    const response: DashboardSummaryResponse = {
      generatedAt: new Date().toISOString(),
      rateDate: latestRateDoc?.date
        ? businessIsoDate(latestRateDoc.date)
        : null,
      latestUsdRate: latestRateDoc?.rate ? Number(latestRateDoc.rate) : null,
      showUzsEquivalentTooltip: settings.showUzsEquivalentTooltip,
      period: {
        from: period.fromIso,
        to: period.toIso,
        prevFrom: period.prevFromIso,
        prevTo: period.prevToIso,
      },
      widgets: {
        money,
        sales,
        profit,
        debts,
        attention,
        dynamics,
        topProducts,
        recentActivity,
        onboarding,
      },
      permissions: { quickActions: access.quickActions },
    };

    const allOk = Object.values(response.widgets).every(
      (w) => w === null || w.status === 'ok',
    );
    if (allOk) {
      this.cache.set(cacheKey, tenantId, response);
    }

    return response;
  }

  // ─── Widget 1: Money («Pul» + «Pul qayerda», shared aggregate) ───

  private async buildMoney(
    tenantId: string,
    period: PeriodBounds,
  ): Promise<DashboardMoneySummary> {
    return aggregateMoneyByCurrency(this.prisma, tenantId, period);
  }

  // ─── Widget 2: Sales («Sotuv») ───────────────────────────────────

  private async buildSales(
    tenantId: string,
    period: PeriodBounds,
  ): Promise<DashboardSalesSummary> {
    const [curInv, prevInv, curRet, prevRet] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: period.from, lte: period.to },
        },
        select: { currency: true, totalAmount: true },
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: period.prevFrom, lte: period.prevTo },
        },
        select: { currency: true, totalAmount: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          returnDate: { gte: period.from, lte: period.to },
        },
        select: { currency: true, totalAmount: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          returnDate: { gte: period.prevFrom, lte: period.prevTo },
        },
        select: { currency: true, totalAmount: true },
      }),
    ]);

    const map = new Map<
      string,
      { amount: number; docCount: number; prevAmount: number }
    >();
    const entry = (currency: string) => {
      let e = map.get(currency);
      if (!e) {
        e = { amount: 0, docCount: 0, prevAmount: 0 };
        map.set(currency, e);
      }
      return e;
    };

    for (const inv of curInv) {
      const e = entry(inv.currency);
      e.amount += Number(inv.totalAmount);
      e.docCount += 1;
    }
    for (const ret of curRet) {
      entry(ret.currency).amount -= Number(ret.totalAmount);
    }
    for (const inv of prevInv) {
      entry(inv.currency).prevAmount += Number(inv.totalAmount);
    }
    for (const ret of prevRet) {
      entry(ret.currency).prevAmount -= Number(ret.totalAmount);
    }

    const byCurrency: DashboardCurrencyMetric[] = Array.from(map.entries())
      .filter(([, e]) => e.amount !== 0 || e.docCount > 0 || e.prevAmount !== 0)
      .sort(([a], [b]) => compareCurrencies(a, b))
      .map(([currency, e]) => ({
        currency,
        amount: round2(e.amount),
        docCount: e.docCount,
        prevAmount: round2(e.prevAmount),
      }));

    return { byCurrency, totalDocCount: curInv.length };
  }

  // ─── Widget 3: Profit («Foyda», shared aggregate) ────────────────

  private async buildProfit(
    tenantId: string,
    period: PeriodBounds,
  ): Promise<DashboardProfitSummary> {
    return aggregateProfitByCurrency(this.prisma, tenantId, period);
  }

  // ─── Widget 4: Debts («Qarzlar», shared aggregate) ───────────────

  private async buildDebts(
    tenantId: string,
    includeReceivable: boolean,
    includePayable: boolean,
  ): Promise<DashboardDebtsSummary> {
    return aggregateDebtsByCurrency(
      this.prisma,
      tenantId,
      includeReceivable,
      includePayable,
    );
  }

  // ─── Widget 5: Attention («E'tibor talab qiladi», 6 TZ rules) ────

  private async buildAttention(
    tenantId: string,
    rules: WidgetAccess['attentionRules'],
    settings: DashboardSettings,
  ): Promise<DashboardAttentionSummary> {
    const now = new Date();
    const overdueCutoff = new Date(
      now.getTime() - settings.overdueCustomerDays * DAY_MS,
    );
    const upcomingSupplierCutoff = new Date(
      now.getTime() -
        Math.max(
          1,
          UPCOMING_SUPPLIER_LOOKAHEAD_DAYS - settings.upcomingSupplierDays,
        ) *
          DAY_MS,
    );

    const items: DashboardAttentionItem[] = [];

    const tasks: Array<Promise<void>> = [];

    if (rules.lowStock) {
      tasks.push(
        this.prisma.product
          .findMany({
            where: {
              tenantId,
              isActive: true,
              type: { not: ProductType.SERVICE },
              minStockAlert: { gt: 0 },
            },
            select: {
              id: true,
              minStockAlert: true,
              stockLevels: { select: { quantity: true } },
            },
          })
          .then((products) => {
            const count = products.filter((p) => {
              const qty = p.stockLevels.reduce(
                (s, sl) => s + Number(sl.quantity),
                0,
              );
              return qty < Number(p.minStockAlert);
            }).length;
            if (count > 0) {
              items.push({
                id: 'low_stock',
                rule: 'low_stock',
                severity: 'warning',
                count,
                href: '/products?stock=low',
              });
            }
          }),
      );
    }

    if (rules.overdueCustomer) {
      tasks.push(
        this.prisma.salesInvoice
          .findMany({
            where: {
              tenantId,
              status: SalesDocStatus.POSTED,
              paymentStatus: { not: SalesPaymentStatus.PAID },
              invoiceDate: { lt: overdueCutoff },
            },
            select: {
              counterpartyId: true,
              currency: true,
              totalAmount: true,
              paidAmount: true,
            },
          })
          .then((rows) => {
            const byCurr = new Map<string, number>();
            const customers = new Set<string>();
            for (const row of rows) {
              const remaining =
                Number(row.totalAmount) - Number(row.paidAmount || 0);
              if (remaining <= 0.01) continue;
              customers.add(row.counterpartyId);
              byCurr.set(
                row.currency,
                (byCurr.get(row.currency) ?? 0) + remaining,
              );
            }
            if (customers.size > 0) {
              items.push({
                id: 'overdue_customer',
                rule: 'overdue_customer',
                severity: 'error',
                count: customers.size,
                amountsByCurrency: this.toCurrencyAmounts(byCurr),
                href: '/counterparties',
              });
            }
          }),
      );
    }

    if (rules.upcomingSupplier) {
      tasks.push(
        this.prisma.purchaseReceipt
          .findMany({
            where: {
              tenantId,
              status: PurchaseDocStatus.POSTED,
              paymentStatus: { not: PurchasePaymentStatus.PAID },
              docDate: { lte: upcomingSupplierCutoff },
            },
            select: {
              id: true,
              currency: true,
              totalAmount: true,
              paidAmount: true,
            },
          })
          .then((rows) => {
            const byCurr = new Map<string, number>();
            let count = 0;
            for (const row of rows) {
              const remaining =
                Number(row.totalAmount) - Number(row.paidAmount || 0);
              if (remaining <= 0.01) continue;
              count += 1;
              byCurr.set(
                row.currency,
                (byCurr.get(row.currency) ?? 0) + remaining,
              );
            }
            if (count > 0) {
              items.push({
                id: 'upcoming_supplier',
                rule: 'upcoming_supplier',
                severity: 'warning',
                count,
                amountsByCurrency: this.toCurrencyAmounts(byCurr),
                href: '/purchases?paymentStatus=UNPAID',
              });
            }
          }),
      );
    }

    if (rules.rawMaterialNoPrice) {
      tasks.push(
        this.prisma.product
          .count({
            where: {
              tenantId,
              isActive: true,
              type: ProductType.RAW_MATERIAL,
              costPrice: { lte: 0 },
            },
          })
          .then((count) => {
            if (count > 0) {
              items.push({
                id: 'raw_material_no_price',
                rule: 'raw_material_no_price',
                severity: 'warning',
                count,
                href: '/products?type=RAW_MATERIAL',
              });
            }
          }),
      );
    }

    if (rules.productionShortage) {
      tasks.push(
        this.prisma.productionDocument
          .findMany({
            where: {
              tenantId,
              status: {
                in: [
                  ManufacturingStatus.DRAFT,
                  ManufacturingStatus.PLANNED,
                  ManufacturingStatus.IN_PROGRESS,
                ],
              },
            },
            select: {
              id: true,
              warehouseId: true,
              materials: {
                select: { productId: true, plannedQuantity: true },
              },
            },
            take: 50,
          })
          .then(async (docs) => {
            if (docs.length === 0) return;
            const productIds = Array.from(
              new Set(docs.flatMap((d) => d.materials.map((m) => m.productId))),
            );
            if (productIds.length === 0) return;
            const levels = await this.prisma.stockLevel.findMany({
              where: { tenantId, productId: { in: productIds } },
              select: { warehouseId: true, productId: true, quantity: true },
            });
            const stockMap = new Map<string, number>();
            for (const l of levels) {
              stockMap.set(
                `${l.warehouseId}:${l.productId}`,
                Number(l.quantity),
              );
            }
            const shortageCount = docs.filter((doc) =>
              doc.materials.some((mat) => {
                const avail =
                  stockMap.get(`${doc.warehouseId}:${mat.productId}`) ?? 0;
                return avail < Number(mat.plannedQuantity);
              }),
            ).length;
            if (shortageCount > 0) {
              items.push({
                id: 'production_shortage',
                rule: 'production_shortage',
                severity: 'error',
                count: shortageCount,
                href: '/production',
              });
            }
          }),
      );
    }

    if (rules.accountingMismatch) {
      tasks.push(
        this.accountingReports.getHealth(tenantId).then((health) => {
          if (!health.ok && health.issues.length > 0) {
            items.push({
              id: 'accounting_mismatch',
              rule: 'accounting_mismatch',
              severity: 'error',
              count: health.issues.length,
              href: '/accounting',
            });
          }
        }),
      );
    }

    await Promise.all(tasks);

    // Red (error) first, then yellow (warning)
    items.sort((a, b) => {
      const rank = (s: DashboardAttentionItem['severity']) =>
        s === 'error' ? 0 : 1;
      return rank(a.severity) - rank(b.severity);
    });

    return {
      items: items.slice(0, MAX_ATTENTION_ROWS),
      totalCount: items.length,
    };
  }

  private toCurrencyAmounts(m: Map<string, number>): CurrencyAmount[] {
    return Array.from(m.entries())
      .filter(([, amt]) => amt > 0)
      .sort(([a], [b]) => compareCurrencies(a, b))
      .map(([currency, amount]) => ({ currency, amount: round2(amount) }));
  }

  // ─── Widget 6: Daily Sales & Purchases Dynamics ──────────────────

  private async buildDynamics(
    tenantId: string,
    period: PeriodBounds,
    includePurchases: boolean,
  ): Promise<DashboardDynamicsSummary> {
    const [invoices, returns, receipts] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: period.from, lte: period.to },
        },
        select: { invoiceDate: true, currency: true, totalAmount: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          tenantId,
          status: SalesDocStatus.POSTED,
          returnDate: { gte: period.from, lte: period.to },
        },
        select: { returnDate: true, currency: true, totalAmount: true },
      }),
      includePurchases
        ? this.prisma.purchaseReceipt.findMany({
            where: {
              tenantId,
              status: PurchaseDocStatus.POSTED,
              docDate: { gte: period.from, lte: period.to },
            },
            select: { docDate: true, currency: true, totalAmount: true },
          })
        : Promise.resolve([]),
    ]);

    const byCurr = new Map<
      string,
      Map<string, { sales: number; purchases: number }>
    >();
    const pointOf = (currency: string, date: Date) => {
      let dayMap = byCurr.get(currency);
      if (!dayMap) {
        dayMap = new Map();
        byCurr.set(currency, dayMap);
      }
      const key = businessIsoDate(date);
      let p = dayMap.get(key);
      if (!p) {
        p = { sales: 0, purchases: 0 };
        dayMap.set(key, p);
      }
      return p;
    };

    for (const inv of invoices) {
      pointOf(inv.currency, inv.invoiceDate).sales += Number(inv.totalAmount);
    }
    for (const ret of returns) {
      pointOf(ret.currency, ret.returnDate).sales -= Number(ret.totalAmount);
    }
    for (const rec of receipts) {
      pointOf(rec.currency, rec.docDate).purchases += Number(rec.totalAmount);
    }

    const byCurrency = Array.from(byCurr.entries())
      .sort(([a], [b]) => compareCurrencies(a, b))
      .map(([currency, dayMap]) => {
        const points: DashboardDynamicsPoint[] = Array.from(dayMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, v]) => ({
            date,
            sales: round2(v.sales),
            purchases: round2(v.purchases),
          }));
        const totalSales = round2(points.reduce((s, p) => s + p.sales, 0));
        const totalPurchases = round2(
          points.reduce((s, p) => s + p.purchases, 0),
        );
        return { currency, points, totalSales, totalPurchases };
      });

    return { byCurrency, includePurchases };
  }

  // ─── Widget 7: Recent Activity (last 5 Journal entries) ────────────

  private async buildRecentActivity(
    tenantId: string,
  ): Promise<DashboardRecentActivityItem[]> {
    const entries = await this.prisma.journalEntry.findMany({
      where: { tenantId },
      include: {
        lines: {
          select: { amount: true, currency: true, amountOrig: true },
        },
      },
      orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
      take: 5,
    });

    return entries.map((entry) => {
      const currencies = new Set(entry.lines.map((l) => l.currency));
      const singleCurrency =
        currencies.size === 1 ? [...currencies][0] : LEDGER_CURRENCY;
      const amount = round2(
        entry.lines.reduce(
          (sum, line) =>
            sum +
            Number(
              singleCurrency === LEDGER_CURRENCY
                ? line.amount
                : line.amountOrig,
            ),
          0,
        ),
      );
      return {
        id: entry.id,
        entryNumber: entry.entryNumber,
        entryDate: entry.entryDate.toISOString(),
        description: entry.description,
        sourceDocType: entry.sourceDocType,
        sourceDocId: entry.sourceDocId,
        amount,
        currency: singleCurrency,
        href: '/accounting/journal',
      };
    });
  }

  // ─── Widget 8: Top Products (native currencies, ranked by UZS eq.) ─

  private async buildTopProducts(
    tenantId: string,
    period: PeriodBounds,
    limit = 5,
  ): Promise<TopProductItem[]> {
    const items = await this.prisma.salesInvoiceItem.findMany({
      where: {
        invoice: {
          tenantId,
          status: SalesDocStatus.POSTED,
          invoiceDate: { gte: period.from, lte: period.to },
        },
      },
      select: {
        quantity: true,
        totalPrice: true,
        invoice: { select: { currency: true, exchangeRate: true } },
        product: {
          select: { id: true, name: true, sku: true, unitOfMeasure: true },
        },
      },
    });

    const byProduct = new Map<
      string,
      {
        productId: string;
        productName: { uz: string; ru: string };
        sku: string;
        unitOfMeasure: string;
        totalQuantity: number;
        totalRevenueUzs: number;
        revenueByCurrency: Map<string, number>;
      }
    >();

    for (const item of items) {
      const p = item.product;
      if (!p) continue;
      let row = byProduct.get(p.id);
      if (!row) {
        row = {
          productId: p.id,
          productName: p.name as { uz: string; ru: string },
          sku: p.sku,
          unitOfMeasure: p.unitOfMeasure,
          totalQuantity: 0,
          totalRevenueUzs: 0,
          revenueByCurrency: new Map(),
        };
        byProduct.set(p.id, row);
      }
      const lineAmount = Number(item.totalPrice);
      const currency = item.invoice.currency;
      row.totalQuantity += Number(item.quantity);
      row.totalRevenueUzs += convertAmountToUzs(
        lineAmount,
        currency,
        Number(item.invoice.exchangeRate),
      );
      row.revenueByCurrency.set(
        currency,
        (row.revenueByCurrency.get(currency) ?? 0) + lineAmount,
      );
    }

    return Array.from(byProduct.values())
      .sort(
        (a, b) =>
          b.totalRevenueUzs - a.totalRevenueUzs ||
          b.totalQuantity - a.totalQuantity,
      )
      .slice(0, limit)
      .map((row) => ({
        productId: row.productId,
        productName: row.productName,
        sku: row.sku,
        unitOfMeasure: row.unitOfMeasure,
        totalQuantity: Math.round(row.totalQuantity * 1000) / 1000,
        currency: LEDGER_CURRENCY,
        totalRevenue: round2(row.totalRevenueUzs),
        revenueByCurrency: Array.from(row.revenueByCurrency.entries())
          .sort(([a], [b]) => compareCurrencies(a, b))
          .map(([currency, amount]) => ({ currency, amount: round2(amount) })),
      }));
  }

  // ─── Widget 9: Onboarding Checklist (TZ 8.5) ─────────────────────

  private async buildOnboarding(
    tenantId: string,
  ): Promise<DashboardOnboardingSummary> {
    const [openingCount, productCount, saleCount] = await Promise.all([
      this.prisma.openingBalanceDocument.count({
        where: { tenantId, status: OpeningBalanceStatus.POSTED },
      }),
      this.prisma.product.count({ where: { tenantId, isActive: true } }),
      this.prisma.salesInvoice.count({
        where: { tenantId, status: SalesDocStatus.POSTED },
      }),
    ]);

    const steps = {
      openingBalances: openingCount > 0,
      products: productCount > 0,
      firstSale: saleCount > 0,
    };
    const show = !(steps.openingBalances && steps.products && steps.firstSale);
    return { show, steps };
  }
}
