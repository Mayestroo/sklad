import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import type { CounterpartyType } from '@shared/types';
vi.mock('@/components/counterparties/CreateCounterpartyDrawer', () => ({
  CreateCounterpartyDrawer: ({
    isOpen,
    onSuccess,
  }: {
    isOpen: boolean;
    onSuccess?: (c: { id: string; name: string; type: CounterpartyType }) => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label="create-counterparty-mock">
        <button
          type="button"
          onClick={() => onSuccess?.({ id: 'cp-new', name: 'Yangi Mijoz', type: 'CUSTOMER' })}
        >
          save-mock-cp
        </button>
      </div>
    ) : null,
}));

import FinancePage from './page';

describe('FinancePage transaction drawer counterparty quick-add', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    apiFetch.mockReset();
    apiFetch.mockImplementation((url: string) => {
      if (url === '/finance/dashboard') {
        return Promise.resolve({
          balances: {
            dollarKassa: 0,
            naqdKassa: 0,
            hisobRaqam: 0,
            accountCurrencies: { dollarKassa: 'USD', naqdKassa: 'UZS', hisobRaqam: 'UZS' },
          },
          today: { byAccount: [] },
          month: { byAccount: [] },
          debts: {
            receivablesByCurrency: [],
            customerAdvancesByCurrency: [],
            payablesByCurrency: [],
            supplierAdvancesByCurrency: [],
          },
        });
      }
      if (url.startsWith('/finance/transactions')) return Promise.resolve({ data: [], total: 0, page: 1, limit: 25 });
      if (url === '/finance/accounts') {
        return Promise.resolve([{ id: 'acc-1', name: { uz: 'Dollar kassa', ru: 'Долларовая касса' }, currency: 'USD', type: 'USD_CASH', balance: 0 }]);
      }
      if (url === '/finance/transaction-types') return Promise.resolve([]);
      if (url === '/sales/counterparties') return Promise.resolve([]);
      return Promise.resolve([]);
    });
  });

  it('offers + Kontragent qo‘shish inside Kirim qo‘shish and selects the created counterparty', async () => {
    renderPage(<FinancePage />);

    const openIncomeBtn = await screen.findByRole('button', { name: /Kirim qo‘shish/i });
    fireEvent.click(openIncomeBtn);

    const cpSelect = await screen.findByRole('combobox', { name: /Kontragent/i });
    fireEvent.click(cpSelect);

    const createBtn = await screen.findByRole('button', { name: /Kontragent qo‘shish/i });
    fireEvent.click(createBtn);

    const saveMockBtn = await screen.findByRole('button', { name: 'save-mock-cp' });
    fireEvent.click(saveMockBtn);

    expect(await screen.findByRole('combobox', { name: /Kontragent/i })).toBeTruthy();
    expect(screen.getByText('Yangi Mijoz')).toBeTruthy();
  });

  it('shows Savat top-level tab, loads deleted transactions, and allows restoring', async () => {
    apiFetch.mockImplementation((url: string, opts?: { method?: string }) => {
      if (url === '/finance/dashboard') {
        return Promise.resolve({
          balances: {
            dollarKassa: 0,
            naqdKassa: 0,
            hisobRaqam: 0,
            accountCurrencies: { dollarKassa: 'USD', naqdKassa: 'UZS', hisobRaqam: 'UZS' },
          },
          today: { byAccount: [] },
          month: { byAccount: [] },
          debts: {
            receivablesByCurrency: [],
            customerAdvancesByCurrency: [],
            payablesByCurrency: [],
            supplierAdvancesByCurrency: [],
          },
        });
      }
      if (url.startsWith('/finance/transactions/deleted')) {
        return Promise.resolve({
          data: [
            {
              id: 'tx-del-1',
              type: 'INCOME',
              amount: 1000,
              currency: 'USD',
              exchangeRate: 12000,
              accountId: 'acc-1',
              account: { id: 'acc-1', name: { uz: 'Dollar kassa', ru: 'Долларовая касса' }, currency: 'USD' },
              counterparty: null,
              transactionType: null,
              comment: 'Sinov kirim',
              transactionDate: '2026-12-18T10:00:00.000Z',
              deletedAt: '2026-12-18T11:00:00.000Z',
            },
          ],
          total: 1,
          page: 1,
          limit: 25,
        });
      }
      if (url === '/finance/transactions/tx-del-1/restore' && opts?.method === 'POST') {
        return Promise.resolve({ ok: true });
      }
      if (url.startsWith('/finance/transactions')) return Promise.resolve({ data: [], total: 0, page: 1, limit: 25 });
      if (url === '/finance/accounts') {
        return Promise.resolve([{ id: 'acc-1', name: { uz: 'Dollar kassa', ru: 'Долларовая касса' }, currency: 'USD', type: 'USD_CASH', balance: 0 }]);
      }
      if (url === '/finance/transaction-types') return Promise.resolve([]);
      if (url === '/sales/counterparties') return Promise.resolve([]);
      return Promise.resolve([]);
    });

    renderPage(<FinancePage />);

    const savatTab = await screen.findByRole('button', { name: 'Savat' });
    fireEvent.click(savatTab);

    const restoreBtn = await screen.findByRole('button', { name: /Jurnalga qaytarish/i });
    expect(screen.getByText('Sinov kirim')).toBeTruthy();

    fireEvent.click(restoreBtn);

    expect(apiFetch).toHaveBeenCalledWith(
      '/finance/transactions/tx-del-1/restore',
      expect.objectContaining({ method: 'POST', token: 'tok' }),
    );
  });
});
