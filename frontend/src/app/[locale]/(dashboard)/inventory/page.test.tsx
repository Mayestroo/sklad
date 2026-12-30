import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/inventory',
}));
vi.mock('@/components/products/CreateProductDrawer', () => ({ CreateProductDrawer: () => null }));

import InventoryPage from './page';

const product = (name: string) => ({
  id: name,
  name: { uz: name, ru: name },
  sku: `SKU-${name}`,
  unit: 'piece',
  costPrice: 100,
  costPriceCurrency: 'UZS',
  salePrice: 150,
  currency: 'UZS',
  totalStock: 5,
  stockLevels: [],
  isLowStock: false,
});

function respond(endpoint: string): unknown {
  if (endpoint.startsWith('/inventory/products?search=un')) return [product('Un 1-nav')];
  if (endpoint.startsWith('/inventory/products?')) return [product('Shakar')];
  return [];
}
const calls = () => apiFetch.mock.calls.map((c) => c[0] as string);

describe('Inventory page', () => {
  beforeEach(() => {
    // Filters live in the URL and localStorage: each test starts from a clean view.
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    apiFetch.mockReset();
    window.localStorage.clear();
  });

  it('loads products, categories, warehouses and alerts once; the search applies once typing pauses', async () => {
    apiFetch.mockImplementation(async (endpoint: string) => respond(endpoint));
    renderPage(<InventoryPage />);

    expect(await screen.findByText('Shakar')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(4);
    expect(calls().sort()).toEqual([
      '/inventory/categories',
      '/inventory/products/low-stock',
      '/inventory/products?',
      '/tenants/warehouses',
    ]);

    const searchBox = screen.getByPlaceholderText('searchPh');
    fireEvent.change(searchBox, { target: { value: 'un' } });
    expect(apiFetch).toHaveBeenCalledTimes(4);

    expect(await screen.findByText('Un 1-nav', {}, { timeout: 2000 })).toBeTruthy();
    expect(calls()).toContain('/inventory/products?search=un');
    expect(apiFetch).toHaveBeenCalledTimes(5);
  });

  it('shows the error and reloads on retry', async () => {
    let fail = true;
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/tenants/warehouses' && fail) throw new Error('Server error');
      return respond(endpoint);
    });
    renderPage(<InventoryPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('Shakar')).toBeTruthy();
    await waitFor(() => expect(calls().filter((e) => e === '/tenants/warehouses')).toHaveLength(2));
  });

  it('collapses columns when there are many warehouses and opens the breakdown drawer', async () => {
    const manyWarehouses = Array.from({ length: 6 }, (_, i) => ({
      id: `w${i + 1}`,
      name: { uz: `Ombor ${i + 1}`, ru: `Склад ${i + 1}` },
    }));
    const item = {
      ...product('LED chiroq'),
      totalStock: 15,
      unitOfMeasure: 'piece',
      stockLevels: [
        { warehouseId: 'w1', quantity: 10 },
        { warehouseId: 'w3', quantity: 3 },
        { warehouseId: 'w6', quantity: 2 },
      ],
    };
    apiFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/tenants/warehouses') return manyWarehouses;
      if (endpoint.startsWith('/inventory/products?')) return [item];
      return [];
    });

    renderPage(<InventoryPage />);
    expect(await screen.findByText('LED chiroq')).toBeTruthy();
    // Should NOT render 6 separate warehouse header columns.
    expect(screen.queryByRole('columnheader', { name: 'Ombor 6' })).toBeNull();
    // Compact column summarizes top warehouses and opens drawer showing all 6.
    expect(screen.getByRole('columnheader', { name: 'byWarehouseCol' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ombor 1: 10/ }));

    expect(await screen.findByText('Ombor 6')).toBeTruthy();
    expect(screen.getByText('Ombor 4')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('drawerSearchPh'), { target: { value: 'Ombor 6' } });
    expect(screen.queryByText('Ombor 4')).toBeNull();
    expect(screen.getByText('Ombor 6')).toBeTruthy();
  });
});
