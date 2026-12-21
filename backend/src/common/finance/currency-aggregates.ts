import {
  SalesDocStatus,
  TransactionDirection,
  TransactionStatus,
} from '@prisma/client';
import type { PrismaService } from '../prisma';
import {
  businessRangeEnd,
  businessRangeStart,
  startOfBusinessMonth,
} from '../utils/business-day';
import { LEDGER_CURRENCY } from '../../../../shared/constants/currency';
import type {
  DashboardCurrencyMetric,
  DashboardDebtsSummary,
  DashboardMoneySummary,
  DashboardProfitCurrencyRow,
  DashboardProfitSummary,
  DashboardSummaryAccount,
} from '../../../../shared/types/dashboard';

const BUSINESS_UTC_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CURRENCY_RANK: Readonly<Record<string, number>> = { UZS: 0, USD: 1 };

export const roundMoney2 = (value: number): number =>
  Math.round(value * 100) / 100;

/** Consistent display order required by TZ 3.4: UZS first, USD second, then alpha. */
export function compareCurrencies(a: string, b: string): number {
  const ra = CURRENCY_RANK[a] ?? 99;
  const rb = CURRENCY_RANK[b] ?? 99;
  return ra - rb || a.localeCompare(b);
}

/** Calendar date 'YYYY-MM-DD' in Asia/Tashkent (UTC+5). */
export function businessIsoDate(date: Date): string {
  const shifted = new Date(date.getTime() + BUSINESS_UTC_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface CurrencyPeriodBounds {
  fromIso: string;
  toIso: string;
  prevFromIso: string;
  prevToIso: string;
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
}

export function resolveCurrencyPeriod(
  fromParam?: string,
  toParam?: string,
): CurrencyPeriodBounds {
  const now = new Date();
  const defaultFromIso = businessIsoDate(startOfBusinessMonth(now));
  const defaultToIso = businessIsoDate(now);
  const rawFrom =
    fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)
      ? fromParam
      : defaultFromIso;
  const rawTo =
    toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : defaultToIso;
  const [fromIso, toIso] =
    rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];

  const from = businessRangeStart(fromIso);
  const to = businessRangeEnd(toIso);
  const spanDays = Math.max(
    1,
    Math.round(
      (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) /
        DAY_MS,
    ) + 1,
  );

  const prevToDate = new Date(Date.parse(`${fromIso}T00:00:00Z`) - DAY_MS);
  const prevFromDate = new Date(prevToDate.getTime() - (spanDays - 1) * DAY_MS);
  const prevFromIso = prevFromDate.toISOString().slice(0, 10);
  const prevToIso = prevToDate.toISOString().slice(0, 10);

  return {
    fromIso,
    toIso,
    prevFromIso,
    prevToIso,
    from,
    to,
    prevFrom: businessRangeStart(prevFromIso),
    prevTo: businessRangeEnd(prevToIso),
  };
}

/**
 * Shared money aggregate used by BOTH Bosh sahifa and Buxgalteriya
 * («Valyuta bo'yicha» view, TZ 3.1). Never sums across currencies.
 */
export async function aggregateMoneyByCurrency(
  prisma: PrismaService,
  tenantId: string,
  period: Pick<CurrencyPeriodBounds, 'from' | 'to'>,
): Promise<DashboardMoneySummary> {
  const [accounts, txs] = await Promise.all([
    prisma.cashAccount.findMany({
      where: { tenantId, isActive: true },
      select: {
        id: true,
        accountType: true,
        name: true,
        currency: true,
        balance: true,
      },
    }),
    prisma.financeTransaction.findMany({
      where: {
        tenantId,
        isDeleted: false,
        status: TransactionStatus.POSTED,
        transactionDate: { gte: period.from, lte: period.to },
      },
      select: {
        direction: true,
        amount: true,
        currency: true,
        accountId: true,
        transferToId: true,
        transferToAmount: true,
      },
    }),
  ]);

  const flows = new Map<string, { in: number; out: number }>();
  const flowOf = (id: string) => {
    let f = flows.get(id);
    if (!f) {
      f = { in: 0, out: 0 };
      flows.set(id, f);
    }
    return f;
  };

  const currTotals = new Map<
    string,
    { amount: number; periodIn: number; periodOut: number }
  >();
  const totalOf = (currency: string) => {
    let t = currTotals.get(currency);
    if (!t) {
      t = { amount: 0, periodIn: 0, periodOut: 0 };
      currTotals.set(currency, t);
    }
    return t;
  };

  for (const tx of txs) {
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (tx.direction === TransactionDirection.INCOME) {
      flowOf(tx.accountId).in += amount;
      totalOf(tx.currency).periodIn += amount;
    } else if (tx.direction === TransactionDirection.EXPENSE) {
      flowOf(tx.accountId).out += amount;
      totalOf(tx.currency).periodOut += amount;
    } else if (tx.direction === TransactionDirection.TRANSFER) {
      flowOf(tx.accountId).out += amount;
      if (tx.transferToId && tx.transferToAmount != null) {
        const toAmt = Number(tx.transferToAmount);
        if (Number.isFinite(toAmt) && toAmt > 0) {
          flowOf(tx.transferToId).in += toAmt;
        }
      }
    }
  }

  const mapped: DashboardSummaryAccount[] = accounts.map((acc) => {
    const balance = roundMoney2(Number(acc.balance));
    const f = flows.get(acc.id) ?? { in: 0, out: 0 };
    totalOf(acc.currency).amount += balance;
    return {
      accountId: acc.id,
      accountType: acc.accountType,
      type: acc.accountType === 'BANK' ? 'bank' : 'cash',
      name: acc.name as { uz: string; ru: string },
      currency: acc.currency,
      balance,
      periodIn: roundMoney2(f.in),
      periodOut: roundMoney2(f.out),
    };
  });

  mapped.sort(
    (a, b) =>
      compareCurrencies(a.currency, b.currency) ||
      Math.abs(b.balance) - Math.abs(a.balance) ||
      a.accountId.localeCompare(b.accountId),
  );

  const totalsByCurrency = Array.from(currTotals.entries())
    .filter(([, t]) => t.amount !== 0 || t.periodIn !== 0 || t.periodOut !== 0)
    .sort(([a], [b]) => compareCurrencies(a, b))
    .map(([currency, t]) => ({
      currency,
      amount: roundMoney2(t.amount),
      periodIn: roundMoney2(t.periodIn),
      periodOut: roundMoney2(t.periodOut),
    }));

  if (totalsByCurrency.length === 0 && mapped.length > 0) {
    const seen = new Set<string>();
    for (const acc of mapped) {
      if (seen.has(acc.currency)) continue;
      seen.add(acc.currency);
      totalsByCurrency.push({
        currency: acc.currency,
        amount: 0,
        periodIn: 0,
        periodOut: 0,
      });
    }
    totalsByCurrency.sort((a, b) => compareCurrencies(a.currency, b.currency));
  }

  const emptyAccountCount = mapped.filter(
    (acc) => acc.balance === 0 && acc.periodIn === 0 && acc.periodOut === 0,
  ).length;

  return { accounts: mapped, totalsByCurrency, emptyAccountCount };
}

async function aggregateProfitRange(
  prisma: PrismaService,
  tenantId: string,
  from: Date,
  to: Date,
) {
  const [invoices, returns, expenses] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: {
        tenantId,
        status: SalesDocStatus.POSTED,
        invoiceDate: { gte: from, lte: to },
      },
      select: {
        currency: true,
        exchangeRate: true,
        totalAmount: true,
        vatAmount: true,
        totalCogs: true,
      },
    }),
    prisma.salesReturn.findMany({
      where: {
        tenantId,
        status: SalesDocStatus.POSTED,
        returnDate: { gte: from, lte: to },
      },
      select: {
        currency: true,
        totalAmount: true,
        totalCogs: true,
        invoice: { select: { exchangeRate: true } },
        items: { select: { vatAmount: true } },
      },
    }),
    prisma.financeTransaction.findMany({
      where: {
        tenantId,
        isDeleted: false,
        status: TransactionStatus.POSTED,
        direction: TransactionDirection.EXPENSE,
        settlementSide: null,
        sourceDocType: null,
        transactionDate: { gte: from, lte: to },
      },
      select: { currency: true, amount: true },
    }),
  ]);

  const map = new Map<
    string,
    {
      revenue: number;
      cogs: number;
      operatingExpense: number;
      costFxConverted: boolean;
    }
  >();
  const rowOf = (currency: string) => {
    let r = map.get(currency);
    if (!r) {
      r = {
        revenue: 0,
        cogs: 0,
        operatingExpense: 0,
        costFxConverted: false,
      };
      map.set(currency, r);
    }
    return r;
  };

  for (const inv of invoices) {
    const r = rowOf(inv.currency);
    const netRev = Number(inv.totalAmount) - Number(inv.vatAmount || 0);
    const cogsUzs = Number(inv.totalCogs || 0);
    r.revenue += netRev;
    if (inv.currency === LEDGER_CURRENCY) {
      r.cogs += cogsUzs;
    } else {
      const rate = Number(inv.exchangeRate);
      if (rate > 0 && cogsUzs !== 0) {
        r.cogs += cogsUzs / rate;
        r.costFxConverted = true;
      }
    }
  }

  for (const ret of returns) {
    const r = rowOf(ret.currency);
    const vat = ret.items.reduce((s, it) => s + Number(it.vatAmount || 0), 0);
    const netRev = Number(ret.totalAmount) - vat;
    const cogsUzs = Number(ret.totalCogs || 0);
    r.revenue -= netRev;
    if (ret.currency === LEDGER_CURRENCY) {
      r.cogs -= cogsUzs;
    } else {
      const rate = Number(ret.invoice?.exchangeRate);
      if (rate > 0 && cogsUzs !== 0) {
        r.cogs -= cogsUzs / rate;
        r.costFxConverted = true;
      }
    }
  }

  for (const tx of expenses) {
    rowOf(tx.currency).operatingExpense += Number(tx.amount);
  }

  return map;
}

/**
 * Shared profit aggregate used by BOTH Bosh sahifa and Buxgalteriya
 * («Valyuta bo'yicha» view, TZ 3.1 & 3.4).
 */
export async function aggregateProfitByCurrency(
  prisma: PrismaService,
  tenantId: string,
  period: CurrencyPeriodBounds,
): Promise<DashboardProfitSummary> {
  const [cur, prev] = await Promise.all([
    aggregateProfitRange(prisma, tenantId, period.from, period.to),
    aggregateProfitRange(prisma, tenantId, period.prevFrom, period.prevTo),
  ]);

  const currencies = new Set<string>([...cur.keys(), ...prev.keys()]);
  const byCurrency: DashboardProfitCurrencyRow[] = Array.from(currencies)
    .sort(compareCurrencies)
    .map((currency) => {
      const c = cur.get(currency) ?? {
        revenue: 0,
        cogs: 0,
        operatingExpense: 0,
        costFxConverted: false,
      };
      const p = prev.get(currency) ?? {
        revenue: 0,
        cogs: 0,
        operatingExpense: 0,
        costFxConverted: false,
      };
      const grossProfit = roundMoney2(c.revenue - c.cogs);
      const netProfit = roundMoney2(grossProfit - c.operatingExpense);
      const prevNetProfit = roundMoney2(
        p.revenue - p.cogs - p.operatingExpense,
      );
      return {
        currency,
        revenue: roundMoney2(c.revenue),
        cogs: roundMoney2(c.cogs),
        grossProfit,
        operatingExpense: roundMoney2(c.operatingExpense),
        netProfit,
        prevNetProfit,
        costFxConverted: c.costFxConverted,
      };
    })
    .filter(
      (row) =>
        row.revenue !== 0 ||
        row.cogs !== 0 ||
        row.operatingExpense !== 0 ||
        row.prevNetProfit !== 0,
    );

  return { byCurrency };
}

/**
 * Shared debts aggregate used by BOTH Bosh sahifa and Buxgalteriya
 * («Valyuta bo'yicha» view, TZ 3.1 & 3.4). Never nets customer & supplier debts.
 */
export async function aggregateDebtsByCurrency(
  prisma: PrismaService,
  tenantId: string,
  includeReceivable: boolean,
  includePayable: boolean,
): Promise<DashboardDebtsSummary> {
  const balances = await prisma.counterpartyBalance.findMany({
    where: { tenantId },
    select: {
      counterpartyId: true,
      currency: true,
      customerDebt: true,
      supplierDebt: true,
    },
  });

  const recMap = new Map<string, number>();
  const payMap = new Map<string, number>();
  const recIds = new Set<string>();
  const payIds = new Set<string>();

  for (const b of balances) {
    const cust = Number(b.customerDebt);
    const supp = Number(b.supplierDebt);
    if (includeReceivable && cust > 0) {
      recMap.set(b.currency, (recMap.get(b.currency) ?? 0) + cust);
      recIds.add(b.counterpartyId);
    }
    if (includePayable && supp > 0) {
      payMap.set(b.currency, (payMap.get(b.currency) ?? 0) + supp);
      payIds.add(b.counterpartyId);
    }
  }

  const toRows = (m: Map<string, number>): DashboardCurrencyMetric[] =>
    Array.from(m.entries())
      .filter(([, amt]) => amt > 0)
      .sort(([a], [b]) => compareCurrencies(a, b))
      .map(([currency, amount]) => ({
        currency,
        amount: roundMoney2(amount),
        docCount: 0,
        prevAmount: 0,
      }));

  return {
    receivable: {
      byCurrency: toRows(recMap),
      count: recIds.size,
      allowed: includeReceivable,
    },
    payable: {
      byCurrency: toRows(payMap),
      count: payIds.size,
      allowed: includePayable,
    },
  };
}
