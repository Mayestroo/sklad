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
  usePathname: () => '/sales',
}));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/sales/PaySalesInvoiceModal', () => ({ PaySalesInvoiceModal: () => null }));
vi.mock('@/components/sales/CreateSalesReturnModal', () => ({ CreateSalesReturnModal: () => null }));

import SalesPage from './page';

const invoice = (invoiceNumber: string) => ({
  id: invoiceNumber,
  invoiceNumber,
  invoiceDate: '2026-11-01',
  status: 'DRAFT',
  paymentStatus: 'UNPAID',
  currency: 'UZS',
  totalAmount: 1000,
  paidAmount: 0,
  counterparty: { name: 'Mijoz MChJ' },
  warehouse: { name: { uz: 'Asosiy ombor', ru: 'Главный склад' } },
  items: [],
});

/** The API's server-paged answer (`?page&limit`). */
const paged = <T,>(data: T[], total: number, page = 1, limit = 50) => ({ data, total, page, limit });

function respond(endpoint: string): unknown {
  if (endpoint === '/sales/invoices?search=INV-9&page=1&limit=50') return paged([invoice('INV-0009')], 1);
  if (endpoint === '/sales/invoices?status=DRAFT&page=1&limit=1') return paged([invoice('INV-0001')], 4, 1);
  if (endpoint === '/sales/invoices?page=2&limit=50') return paged([invoice('PAGE-2')], 51, 2);
  if (endpoint.startsWith('/sales/invoices')) return paged([invoice('INV-0001')], 51);
  if (endpoint === '/sales/summary') return { monthlySalesTotal: 0 };
  return [];
}
const invoiceCalls = () =>
  apiFetch.mock.calls.map((c) => c[0] as string).filter((e) => e.startsWith('/sales/invoices'));

describe('Sales invoices page', () => {
  beforeEach(() => {
    // Filters live in the URL and localStorage: each test starts from a clean view.
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    apiFetch.mockReset();
  });

  it('loads the invoices once; the search applies by itself once typing pauses', async () => {
    window.localStorage.clear();
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<SalesPage />);

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    expect(apiFetch.mock.calls.map((c) => c[0]).sort()).toEqual([
      '/sales/counterparties',
      '/sales/invoices?page=1&limit=50',
      '/sales/invoices?status=DRAFT&page=1&limit=1',
      '/sales/summary',
      '/tenants/warehouses',
    ]);

    fireEvent.change(screen.getByPlaceholderText('searchPh'), { target: { value: 'INV-9' } });
    expect(await screen.findByText('INV-0009', {}, { timeout: 2000 })).toBeTruthy();
    expect(invoiceCalls().filter((e) => !e.includes('status=DRAFT'))).toEqual(['/sales/invoices?page=1&limit=50', '/sales/invoices?search=INV-9&page=1&limit=50']);
  });

  it('shows the error and reloads on retry', async () => {
    let fail = true;
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith('/sales/invoices') && fail) throw new Error('Server error');
      return respond(endpoint);
    });
    renderPage(<SalesPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    await waitFor(() => expect(invoiceCalls().filter((e) => e === '/sales/invoices?page=1&limit=50')).toHaveLength(2));
  });

  it('pages on the server: shows the total, opens the next page and the draft count from the total', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<SalesPage />);

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    expect(screen.getByText('pagerRange')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'pagerNext' }));

    expect(await screen.findByText('PAGE-2')).toBeTruthy();
    expect(invoiceCalls()).toContain('/sales/invoices?page=2&limit=50');
  });

  it('still renders rows and draft count when the API returns a plain array', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith('/sales/invoices?status=DRAFT')) return [invoice('INV-D1'), invoice('INV-D2')];
      if (endpoint.startsWith('/sales/invoices')) return [invoice('INV-ARRAY-1')];
      if (endpoint === '/sales/summary') return { monthlySalesTotal: 0 };
      return [];
    });
    renderPage(<SalesPage />);

    expect(await screen.findByText('INV-ARRAY-1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });
});
