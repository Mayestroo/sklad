import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';
import type { DashboardSummaryResponse } from '@shared/types';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href, className, 'aria-label': ariaLabel }: { children: React.ReactNode; href: string; className?: string; 'aria-label'?: string }) => (
    <a href={href} className={className} aria-label={ariaLabel}>{children}</a>
  ),
  usePathname: () => '/',
}));

import DashboardPage from './page';

function makeSummary(overrides: Partial<DashboardSummaryResponse> = {}): DashboardSummaryResponse {
  return {
    generatedAt: '2026-12-17T05:43:00.000Z',
    rateDate: '2026-12-17',
    period: { from: '2026-12-01', to: '2026-12-17', prevFrom: '2026-11-14', prevTo: '2026-11-30' },
    widgets: {
      money: {
        status: 'ok',
        data: {
          accounts: [
            {
              accountId: 'acc-1',
              accountType: 'UZS_CASH',
              type: 'cash',
              name: { uz: 'Asosiy kassa', ru: 'Основная касса' },
              currency: 'UZS',
              balance: 8_000_000,
              periodIn: 2_000_000,
              periodOut: 500_000,
            },
            {
              accountId: 'acc-2',
              accountType: 'USD_CASH',
              type: 'cash',
              name: { uz: 'Dollar kassa', ru: 'Долларовая касса' },
              currency: 'USD',
              balance: 20_633.2,
              periodIn: 0,
              periodOut: 0,
            },
            {
              accountId: 'acc-3',
              accountType: 'BANK',
              type: 'bank',
              name: { uz: 'Zaxira bank', ru: 'Резервный банк' },
              currency: 'UZS',
              balance: 0,
              periodIn: 0,
              periodOut: 0,
            },
          ],
          totalsByCurrency: [
            { currency: 'UZS', amount: 8_000_000, periodIn: 2_000_000, periodOut: 500_000 },
            { currency: 'USD', amount: 20_633.2, periodIn: 0, periodOut: 0 },
          ],
          emptyAccountCount: 1,
        },
      },
      sales: {
        status: 'ok',
        data: {
          byCurrency: [
            { currency: 'UZS', amount: 10_000_000, docCount: 3, prevAmount: 8_000_000 },
            { currency: 'USD', amount: 1_000, docCount: 1, prevAmount: 1_200 },
          ],
          totalDocCount: 4,
        },
      },
      profit: {
        status: 'ok',
        data: {
          byCurrency: [
            {
              currency: 'USD',
              revenue: 1_000,
              cogs: 500,
              grossProfit: 500,
              operatingExpense: 0,
              netProfit: 500,
              prevNetProfit: 400,
              costFxConverted: true,
            },
          ],
        },
      },
      debts: {
        status: 'ok',
        data: {
          receivable: { byCurrency: [{ currency: 'UZS', amount: 4_000_000, docCount: 0, prevAmount: 0 }], count: 2, allowed: true },
          payable: { byCurrency: [{ currency: 'USD', amount: 5_000, docCount: 0, prevAmount: 0 }], count: 1, allowed: true },
        },
      },
      attention: {
        status: 'ok',
        data: {
          items: [
            { id: 'overdue_customer', rule: 'overdue_customer', severity: 'error', count: 3, amountsByCurrency: [{ currency: 'UZS', amount: 12_000_000 }], href: '/counterparties' },
          ],
          totalCount: 1,
        },
      },
      dynamics: {
        status: 'ok',
        data: {
          byCurrency: [
            { currency: 'UZS', points: [{ date: '2026-12-01', sales: 1_000_000, purchases: 500_000 }], totalSales: 1_000_000, totalPurchases: 500_000 },
          ],
          includePurchases: true,
        },
      },
      recentActivity: {
        status: 'ok',
        data: [
          {
            id: 'je-1',
            entryNumber: 'JE-001',
            entryDate: '2026-12-17T05:00:00.000Z',
            description: 'Mijozdan to‘lov qabul qilindi',
            sourceDocType: 'FinanceTransaction',
            sourceDocId: 'tx-1',
            amount: 2_000_000,
            currency: 'UZS',
            href: '/accounting/journal',
          },
        ],
      },
      onboarding: {
        status: 'ok',
        data: { show: false, steps: { openingBalances: true, products: true, firstSale: true } },
      },
    },
    permissions: {
      quickActions: {
        newSale: true,
        newReceipt: true,
        moneyInOut: true,
        newExpense: true,
        currencyExchange: true,
        transfer: true,
      },
    },
    ...overrides,
  };
}

const summaryCalls = () => apiFetch.mock.calls.filter(([u]) => String(u).startsWith('/dashboard/summary?'));

describe('Dashboard page (TZ v1.2)', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    window.localStorage.clear();
  });

  it('fetches unified /dashboard/summary once and renders all 4 KPI cards with segregated currencies', async () => {
    apiFetch.mockResolvedValue(makeSummary());
    renderPage(<DashboardPage />);

    expect(await screen.findByText('Mijozdan to‘lov qabul qilindi')).toBeTruthy();
    expect(summaryCalls()).toHaveLength(1);
    expect(summaryCalls()[0][1]).toEqual(expect.objectContaining({ token: 'tok', tenantId: 'tenant-1' }));

    // FX badge on converted profit row (mockNextIntl returns raw key for rd.dash)
    expect(screen.getByText('fxConverted')).toBeTruthy();
    // Collapsible empty account button
    expect(screen.queryByText('Zaxira bank')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /emptyAccountsToggle/ }));
    expect(screen.getByText('Zaxira bank')).toBeTruthy();
  });

  it('keeps existing data while switching period and sends fresh=1 on manual refresh', async () => {
    let finishSecond: (v: unknown) => void = () => {};
    apiFetch.mockImplementation(() => {
      if (summaryCalls().length === 1) return Promise.resolve(makeSummary());
      return new Promise((resolve) => { finishSecond = resolve; });
    });

    renderPage(<DashboardPage />);
    await screen.findByText('Mijozdan to‘lov qabul qilindi');

    fireEvent.click(screen.getByRole('combobox', { name: 'period' }));
    fireEvent.click(await screen.findByRole('option', { name: /Bugun/ }));
    await waitFor(() => expect(summaryCalls()).toHaveLength(2));
    expect(screen.getByText('Mijozdan to‘lov qabul qilindi')).toBeTruthy();

    finishSecond(makeSummary({
      widgets: {
        ...makeSummary().widgets,
        recentActivity: {
          status: 'ok',
          data: [{
            id: 'je-2',
            entryNumber: 'JE-002',
            entryDate: '2026-12-17T06:00:00.000Z',
            description: 'Yangi savdo hujjati',
            sourceDocType: 'SalesInvoice',
            sourceDocId: 'si-1',
            amount: 500_000,
            currency: 'UZS',
            href: '/accounting/journal',
          }],
        },
      },
    }));
    expect(await screen.findByText('Yangi savdo hujjati')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Yangilash/ }));
    await waitFor(() => expect(summaryCalls()).toHaveLength(3));
    expect(String(summaryCalls()[2][0])).toContain('fresh=');
  });

  it('isolates a single failing widget while keeping the rest rendered', async () => {
    const partial = makeSummary();
    partial.widgets.sales = { status: 'error', error: 'Boom' };
    apiFetch.mockResolvedValue(partial);

    renderPage(<DashboardPage />);
    expect(await screen.findByText('Mijozdan to‘lov qabul qilindi')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('widgetError');
  });

  it('renders onboarding checklist when empty and hides unauthorized widgets', async () => {
    const empty = makeSummary();
    empty.widgets.profit = null;
    empty.widgets.onboarding = {
      status: 'ok',
      data: { show: true, steps: { openingBalances: false, products: true, firstSale: false } },
    };
    apiFetch.mockResolvedValue(empty);

    renderPage(<DashboardPage />);
    expect(await screen.findByText('onboardingTitle')).toBeTruthy();
    expect(screen.getByText('onboardingStep1')).toBeTruthy();
    expect(screen.queryByText('profitCard')).toBeNull();
  });
});
