import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/inventory/documents',
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
const confirm = vi.fn().mockResolvedValue(true);
vi.mock('@/context/ConfirmContext', () => ({ useConfirm: () => confirm }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import InventoryDocumentsPage from './page';

const documents = [
  {
    id: 'd1',
    docNumber: 'INV-0001',
    docType: 'INBOUND',
    docStatus: 'POSTED',
    totalAmount: 1000,
    createdAt: '2026-11-01',
    warehouse: { name: { uz: 'Asosiy ombor', ru: 'Главный склад' } },
    items: [],
  },
];

const FIRST_PAGE = '/inventory/documents?page=1&limit=50';

function respond(endpoint: string): unknown {
  if (endpoint === FIRST_PAGE) return { data: documents, total: 1, page: 1, limit: 50 };
  if (endpoint === '/inventory/documents?type=OUTBOUND&page=1&limit=50') return { data: [], total: 0, page: 1, limit: 50 };
  if (endpoint === '/inventory/documents/counts') return { INBOUND: 120, OUTBOUND: 7, STOCKTAKING: 2, TRANSFER: 0 };
  return [];
}
const calls = () => apiFetch.mock.calls.map((c) => c[0] as string);

describe('Inventory documents page', () => {
  beforeEach(() => {
    // Filters live in the URL and localStorage: each test starts from a clean view.
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    apiFetch.mockReset();
  });

  it('loads documents, products and warehouses once each', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<InventoryDocumentsPage />);

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    expect(calls().sort()).toEqual([
      '/inventory/documents/counts',
      FIRST_PAGE,
      '/inventory/products',
      '/tenants/warehouses',
    ].sort());
  });

  it('shows the error and reloads on retry', async () => {
    let fail = true;
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint === FIRST_PAGE && fail) throw new Error('Server error');
      return respond(endpoint);
    });
    renderPage(<InventoryDocumentsPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    await waitFor(() => expect(calls().filter((e) => e === FIRST_PAGE)).toHaveLength(2));
  });

  it('filters by type on the server and counts each type over the whole list', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<InventoryDocumentsPage />);

    expect(await screen.findByText('INV-0001')).toBeTruthy();
    // Counts come from /counts (120 inbound), not from the one row on this page.
    expect(screen.getAllByText(/120/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('radio', { name: /outTitle/ }));

    await waitFor(() => expect(calls()).toContain('/inventory/documents?type=OUTBOUND&page=1&limit=50'));
    await waitFor(() => expect(screen.queryByText('INV-0001')).toBeNull());
  });
});
