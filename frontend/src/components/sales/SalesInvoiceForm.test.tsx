import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

const auth = {
  token: 'tok',
  company: { id: 'tenant-1', settings: { sales: { defaultCurrency: 'USD', allowSellerPriceOverride: true } } },
  hasPermission: () => true,
};
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz'));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/context/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SalesInvoiceForm } from './SalesInvoiceForm';

describe('SalesInvoiceForm VAT columns visibility', () => {
  beforeEach(() => {
    window.localStorage.clear();
    apiFetch.mockReset();
    apiFetch.mockImplementation((url: string, opts?: { method?: string }) => {
      if (url === '/sales/counterparties') {
        return Promise.resolve([{ id: 'c1', name: 'Mijoz 1', type: 'CUSTOMER' }]);
      }
      if (url === '/tenants/warehouses') {
        return Promise.resolve([{ id: 'w1', name: { uz: 'Asosiy ombor' } }]);
      }
      if (url === '/inventory/products') {
        return Promise.resolve([
          {
            id: 'p1',
            name: { uz: '10*10*40 qora mama' },
            sku: 'PRD-1',
            salePrice: 0.71,
            salePriceCurrency: 'USD',
            costPrice: 0.5,
            costPriceCurrency: 'USD',
            costPriceExchangeRate: 12800,
            vatRate: 12,
            unitOfMeasure: 'piece',
            totalStock: 100,
          },
        ]);
      }
      if (url.startsWith('/inventory/products/stock-levels')) {
        return Promise.resolve([{ productId: 'p1', quantity: 100, reservedQuantity: 0 }]);
      }
      if (url === '/sales/invoices' && opts?.method === 'POST') {
        return Promise.resolve({
          id: 'inv-1',
          invoiceNumber: 'INV-1',
          status: 'DRAFT',
          paymentStatus: 'UNPAID',
          paidAmount: 0,
          currency: 'USD',
          exchangeRate: 12800,
          totalAmount: 0.71,
        });
      }
      return Promise.resolve([]);
    });
  });

  it('defaults VAT to 0 when QQS columns are hidden and resets to 0 when hidden again', async () => {
    renderPage(<SalesInvoiceForm mode="create" />);

    // Select customer
    const customerBtn = await screen.findByRole('combobox', { name: /Mijoz/i });
    fireEvent.click(customerBtn);
    fireEvent.click(await screen.findByText('Mijoz 1'));

    // Enter USD exchange rate so calculations and save work
    const rateInput = screen.getByLabelText(/Valyuta kursi/i);
    fireEvent.change(rateInput, { target: { value: '12800' } });

    // Select product (whose product card has vatRate: 12) while QQS columns are hidden
    const productSelect = screen.getByRole('combobox', { name: /Tovarni tanlang/i });
    fireEvent.click(productSelect);
    fireEvent.click(await screen.findByText(/10\*10\*40 qora mama/i));

    // VAT must be 0% and total must be 0,71 USD (not 0,80 USD)
    expect(screen.getByText(/QQS: 0%/i)).toBeTruthy();
    const row = screen.getByText(/QQS: 0%/i).closest('tr') as HTMLElement;
    expect(row.textContent).toMatch(/0,71\s*USD/);
    expect(row.textContent).not.toMatch(/0,80\s*USD/);

    // Toggle "Chegirma va QQS ustunlari" ON -> product's 12% VAT appears -> 0,80 USD
    const toggle = screen.getByLabelText(/Chegirma va QQS ustunlari/i) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
    await waitFor(() => expect(row.textContent).toMatch(/0,80\s*USD/));

    // Toggle "Chegirma va QQS ustunlari" OFF -> VAT automatically resets to 0% -> 0,71 USD
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    await waitFor(() => expect(screen.getByText(/QQS: 0%/i)).toBeTruthy());
    expect(row.textContent).toMatch(/0,71\s*USD/);

    // Save draft and verify payload sends vatRate: 0
    fireEvent.click(screen.getAllByRole('button', { name: /Qoralama saqlash/i })[0]);
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/sales/invoices',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const postCall = apiFetch.mock.calls.find(
      ([url, opts]) => url === '/sales/invoices' && (opts as { method?: string })?.method === 'POST',
    );
    const body = JSON.parse((postCall?.[1] as { body: string }).body);
    expect(body.items[0].vatRate).toBe(0);
  });
});
