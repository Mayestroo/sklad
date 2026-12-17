import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
  listOf: <T,>(res: T[] | { items: T[] }) => (Array.isArray(res) ? res : res.items),
}));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/purchases',
}));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/purchases/CreateReturnModal', () => ({ CreateReturnModal: () => null }));
vi.mock('@/components/purchases/PayPurchaseModal', () => ({ PayPurchaseModal: () => null }));

import PurchasesPage from './page';

const receipt = (docNumber: string) => ({
  id: docNumber,
  docNumber,
  docDate: '2026-11-01',
  status: 'DRAFT',
  currency: 'UZS',
  totalAmount: 1000,
  paidAmount: 0,
  counterparty: { name: 'Javox-BRO LLC' },
  warehouse: { name: { uz: 'Asosiy ombor', ru: 'Главный склад' } },
  items: [],
});

/** The API's server-paged answer (`?page&limit`). */
const paged = <T,>(data: T[], total: number, page = 1, limit = 50) => ({ data, total, page, limit });

function respond(endpoint: string): unknown {
  if (endpoint === '/purchases/receipts?search=PR-9&page=1&limit=50') return paged([receipt('PR-0009')], 1);
  if (endpoint === '/purchases/receipts?status=DRAFT&page=1&limit=1') return paged([receipt('PR-0001')], 4, 1);
  if (endpoint === '/purchases/receipts?page=2&limit=50') return paged([receipt('PAGE-2')], 51, 2);
  if (endpoint.startsWith('/purchases/receipts')) return paged([receipt('PR-0001')], 51);
  if (endpoint === '/purchases/summary') return { monthlyPurchasesTotal: 0, monthlyPurchasesCount: 0 };
  return [];
}
const receiptCalls = () =>
  apiFetch.mock.calls.map((c) => c[0] as string).filter((e) => e.startsWith('/purchases/receipts'));

describe('Purchases page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    // Filters live in the URL and localStorage: each test starts from a clean view.
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
  });

  it('loads the receipts once; the search applies by itself once typing pauses', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<PurchasesPage />);

    expect(await screen.findByText('PR-0001')).toBeTruthy();
    expect(receiptCalls().filter((e) => !e.includes('status=DRAFT'))).toEqual(['/purchases/receipts?page=1&limit=50']);
    expect(apiFetch.mock.calls.map((c) => c[0]).sort()).toEqual([
      '/purchases/receipts?page=1&limit=50',
      '/purchases/receipts?status=DRAFT&page=1&limit=1',
      '/purchases/summary',
      '/sales/counterparties',
      '/tenants/warehouses',
    ]);

    fireEvent.change(screen.getByPlaceholderText('searchPh'), { target: { value: 'PR-9' } });
    expect(await screen.findByText('PR-0009', {}, { timeout: 2000 })).toBeTruthy();
    expect(receiptCalls().filter((e) => !e.includes('status=DRAFT'))).toEqual(['/purchases/receipts?page=1&limit=50', '/purchases/receipts?search=PR-9&page=1&limit=50']);
  });

  it('shows the error and reloads on retry', async () => {
    let fail = true;
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith('/purchases/receipts') && fail) throw new Error('Server error');
      return respond(endpoint);
    });
    renderPage(<PurchasesPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('PR-0001')).toBeTruthy();
    await waitFor(() => expect(receiptCalls().filter((e) => e === '/purchases/receipts?page=1&limit=50')).toHaveLength(2));
  });

  it('pages on the server: shows the total, opens the next page and the draft count from the total', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<PurchasesPage />);

    expect(await screen.findByText('PR-0001')).toBeTruthy();
    expect(screen.getByText('pagerRange')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'pagerNext' }));

    expect(await screen.findByText('PAGE-2')).toBeTruthy();
    expect(receiptCalls()).toContain('/purchases/receipts?page=2&limit=50');
  });

  it('still renders rows and draft count when the API returns a plain array', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith('/purchases/receipts?status=DRAFT')) return [receipt('PR-D1'), receipt('PR-D2')];
      if (endpoint.startsWith('/purchases/receipts')) return [receipt('PR-ARRAY-1')];
      if (endpoint === '/purchases/summary') return { monthlyPurchasesTotal: 0, monthlyPurchasesCount: 0 };
      return [];
    });
    renderPage(<PurchasesPage />);

    expect(await screen.findByText('PR-ARRAY-1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });
});
