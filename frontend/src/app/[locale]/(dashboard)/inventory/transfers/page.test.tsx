import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' } };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/context/ConfirmContext', () => ({ useConfirm: () => vi.fn() }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import StockTransfersPage from './page';

const transfers = [
  {
    id: 't1',
    transferNumber: 'TR-0001',
    transferDate: '2026-11-01',
    status: 'DRAFT',
    sourceWarehouse: { name: { uz: 'Asosiy ombor', ru: 'Главный склад' } },
    targetWarehouse: { name: { uz: 'Filial ombori', ru: 'Склад филиала' } },
    items: [],
  },
];

const column = (status: string, page = 1) => `/inventory/transfers?status=${status}&page=${page}&limit=50`;
const paged = <T,>(data: T[], total: number, page = 1) => ({ data, total, page, limit: 50 });

function respond(endpoint: string): unknown {
  if (endpoint === column('DRAFT')) return paged(transfers, 1);
  if (endpoint === column('IN_TRANSIT')) return paged([], 0);
  if (endpoint === column('RECEIVED')) return paged([{ ...transfers[0], id: 't2', transferNumber: 'TR-0002', status: 'RECEIVED' }], 120);
  if (endpoint === column('RECEIVED', 2)) return paged([{ ...transfers[0], id: 't3', transferNumber: 'TR-0003', status: 'RECEIVED' }], 120, 2);
  return [];
}
const calls = () => apiFetch.mock.calls.map((c) => c[0] as string);

describe('Stock transfers page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  it('loads transfers, warehouses and products once each', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<StockTransfersPage />);

    expect(await screen.findByText('TR-0001')).toBeTruthy();
    expect(calls().sort()).toEqual(
      ['/inventory/products', column('DRAFT'), column('IN_TRANSIT'), column('RECEIVED'), '/tenants/warehouses'].sort(),
    );
  });

  it('shows the error and reloads on retry', async () => {
    let fail = true;
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith('/inventory/transfers') && fail) throw new Error('Server error');
      return respond(endpoint);
    });
    renderPage(<StockTransfersPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('TR-0001')).toBeTruthy();
    await waitFor(() => expect(calls().filter((e) => e === column('DRAFT'))).toHaveLength(2));
  });

  it('pages each column on its own and counts it over the whole list', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<StockTransfersPage />);

    expect(await screen.findByText('TR-0002')).toBeTruthy();
    // The received column shows its total, not the 1 card on this page.
    expect(screen.getByText('120')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'pagerNext' }));

    expect(await screen.findByText('TR-0003')).toBeTruthy();
    expect(calls()).toContain(column('RECEIVED', 2));
    expect(screen.getByText('TR-0001')).toBeTruthy();
  });
});
