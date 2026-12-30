import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = {
  token: 'tok',
  company: { id: 'tenant-1', name: { uz: 'Test', ru: 'Test' } },
  hasRole: () => false,
  hasPermission: () => true,
};
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz'));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/sales/orders',
}));
vi.mock('@/context/ConfirmContext', () => ({ useConfirm: () => async () => true }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/sales/SalesOrderForm', () => ({
  ORDER_STATUS_LABELS: { NEW: { uz: 'Yangi', ru: 'Новый', variant: 'info' } },
}));
vi.mock('@/components/sales/PaySalesOrderModal', () => ({ PaySalesOrderModal: () => null }));
vi.mock('@/components/sales/PartialDispatchModal', () => ({ PartialDispatchModal: () => null }));
vi.mock('@/components/sales/CancelOrderModal', () => ({ CancelOrderModal: () => null }));
vi.mock('@/components/sales/OrderPickListModal', () => ({ OrderPickListModal: () => null }));
vi.mock('@/components/sales/OrderDeliveryNoteModal', () => ({ OrderDeliveryNoteModal: () => null }));

import SalesOrdersPage from './page';

const order = {
  id: 'o1',
  orderNumber: 'Z-2026-0007',
  status: 'NEW',
  paymentStatus: 'UNPAID',
  currency: 'UZS',
  totalAmount: 8000,
  paidAmount: 0,
  orderDate: '2026-10-15T00:00:00.000Z',
  counterparty: { id: 'cp1', name: 'Mijoz' },
  items: [],
};

function respond(failOrders: boolean) {
  apiFetch.mockImplementation((endpoint: string) => {
    if (endpoint.startsWith('/sales/orders/stats')) return Promise.resolve({});
    if (endpoint.startsWith('/sales/orders')) {
      return failOrders
        ? Promise.reject(new Error('Gateway timeout'))
        : Promise.resolve({ data: [order], total: 1 });
    }
    return Promise.resolve([]);
  });
}

const ordersCalls = () =>
  apiFetch.mock.calls.filter(
    ([endpoint]) => String(endpoint).startsWith('/sales/orders?'),
  );

describe('Sales orders page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    // Filters live in the URL and localStorage: each test starts from a clean view.
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
  });

  it('loads the orders once with a stable query (no refetch loop)', async () => {
    respond(false);
    renderPage(<SalesOrdersPage />);

    expect(await screen.findByText('Z-2026-0007')).toBeTruthy();
    // give any accidental effect loop a chance to fire
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ordersCalls()).toHaveLength(1);
    expect(ordersCalls()[0][0]).toMatch(/^[/]sales[/]orders[?]take=[0-9]+$/);
    expect(ordersCalls()[0][1]).toEqual(
      expect.objectContaining({ token: 'tok', tenantId: 'tenant-1' }),
    );
  });

  it('shows the error and reloads on retry', async () => {
    respond(true);
    renderPage(<SalesOrdersPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Gateway timeout');

    respond(false);
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('Z-2026-0007')).toBeTruthy();
    await waitFor(() => expect(ordersCalls()).toHaveLength(2));
  });

  it('Scenario A: renders "To‘langan" (never "To‘lanmagan") when 20 USD is paid on 20 USD even if paymentStatus is omitted', async () => {
    apiFetch.mockImplementation((endpoint: string) => {
      if (endpoint.startsWith('/sales/orders/stats')) return Promise.resolve({});
      if (endpoint.startsWith('/sales/orders')) {
        return Promise.resolve({
          data: [
            {
              id: 'z-1',
              orderNumber: 'Z-2026-0001',
              status: 'NEW',
              // Deliberately omitted to prove badge cannot contradict paid/total
              currency: 'USD',
              totalAmount: 20,
              paidAmount: 20,
              createdAt: '2026-12-28T00:00:00.000Z',
              counterparty: { id: 'cp-1', name: 'abdufattoh' },
              items: [{ id: 'i1', quantity: 2, shippedQty: 0 }],
            },
          ],
          total: 1,
        });
      }
      return Promise.resolve([]);
    });

    renderPage(<SalesOrdersPage />);

    expect(await screen.findByText('Z-2026-0001')).toBeTruthy();
    expect(screen.getAllByText('To‘langan').length).toBeGreaterThan(0);
    expect(screen.queryByText('To‘lanmagan')).toBeNull();
  });

  it('Scenario B & D: renders partial payment remaining balance and overpaid advance', async () => {
    apiFetch.mockImplementation((endpoint: string) => {
      if (endpoint.startsWith('/sales/orders/stats')) return Promise.resolve({});
      if (endpoint.startsWith('/sales/orders')) {
        return Promise.resolve({
          data: [
            {
              id: 'z-2',
              orderNumber: 'Z-2026-0002',
              status: 'NEW',
              currency: 'USD',
              totalAmount: 20,
              paidAmount: 12,
              createdAt: '2026-12-28T00:00:00.000Z',
              counterparty: { id: 'cp-1', name: 'Ali' },
              items: [{ id: 'i1', quantity: 20, shippedQty: 12 }],
            },
            {
              id: 'z-3',
              orderNumber: 'Z-2026-0003',
              status: 'NEW',
              currency: 'USD',
              totalAmount: 20,
              paidAmount: 25,
              createdAt: '2026-12-28T00:00:00.000Z',
              counterparty: { id: 'cp-2', name: 'Vali' },
              items: [{ id: 'i2', quantity: 2, shippedQty: 0 }],
            },
          ],
          total: 2,
        });
      }
      return Promise.resolve([]);
    });

    renderPage(<SalesOrdersPage />);

    expect(await screen.findByText('Z-2026-0002')).toBeTruthy();
    expect(screen.getAllByText('Qisman to‘langan').length).toBeGreaterThan(0);
    expect(screen.getByText(/Qoldiq: 8,00/)).toBeTruthy();
    expect(screen.getAllByText('Ortiqcha to‘langan').length).toBeGreaterThan(0);
    expect(screen.getByText(/\+5,00/)).toBeTruthy();
    expect(screen.getByText('12 / 20 dona')).toBeTruthy();
  });

  it('Scenario L: displays exact overdue days on late orders', async () => {
    apiFetch.mockImplementation((endpoint: string) => {
      if (endpoint.startsWith('/sales/orders/stats')) {
        return Promise.resolve({ overdueCount: 1 });
      }
      if (endpoint.startsWith('/sales/orders')) {
        return Promise.resolve({
          data: [
            {
              id: 'z-4',
              orderNumber: 'Z-2026-0004',
              status: 'NEW',
              currency: 'UZS',
              totalAmount: 100000,
              paidAmount: 0,
              deliveryDate: '2026-12-26T00:00:00.000Z',
              isOverdue: true,
              daysOverdue: 3,
              daysUntilDue: null,
              createdAt: '2026-12-20T00:00:00.000Z',
              counterparty: { id: 'cp-3', name: 'Sardor' },
              items: [{ id: 'i3', quantity: 1, shippedQty: 0 }],
            },
          ],
          total: 1,
        });
      }
      return Promise.resolve([]);
    });

    renderPage(<SalesOrdersPage />);

    expect(await screen.findByText('3 kun kechikdi')).toBeTruthy();
  });
});
