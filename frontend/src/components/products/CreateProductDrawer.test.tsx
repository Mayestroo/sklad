import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth: { token: string; company: { id: string; settings: unknown }; hasPermission: () => boolean } = {
  token: 'tok',
  company: { id: 'tenant-1', settings: {} },
  hasPermission: () => true,
};
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/context/ConfirmContext', () => ({ useConfirm: () => async () => true }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { CreateProductDrawer } from './CreateProductDrawer';

/** The sale-price currency select's trigger (label → its field). */
function salePriceCurrencyTrigger(): HTMLElement {
  const label = screen.getByText('Sotish narxi valyutasi');
  const field = label.parentElement as HTMLElement;
  return field.querySelector('button') as HTMLElement;
}

describe('CreateProductDrawer sale-price currency (plan Task 1 Step 5)', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue([]);
  });

  it('starts a new product in the tenant sales default currency', async () => {
    auth.company = { id: 'tenant-1', settings: { sales: { defaultCurrency: 'USD' } } };
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(salePriceCurrencyTrigger().textContent).toContain('USD'));
  });

  it('leaves the currency blank, not USD, when the tenant has no sales default', async () => {
    auth.company = { id: 'tenant-1', settings: { accounting: { defaultCurrency: 'USD' } } };
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(salePriceCurrencyTrigger().textContent).toContain('Valyutani tanlang'));
    expect(salePriceCurrencyTrigger().textContent).not.toContain('USD');
  });

  it('leaves an unresolved legacy price blank when editing', async () => {
    auth.company = { id: 'tenant-1', settings: { sales: { defaultCurrency: 'UZS' } } };
    renderPage(
      <CreateProductDrawer
        isOpen
        onClose={vi.fn()}
        productToEdit={{ id: 'p1', name: 'Shampun', salePrice: 5000, salePriceCurrency: null }}
      />,
    );
    await waitFor(() => expect(salePriceCurrencyTrigger().textContent).toContain('Valyutani tanlang'));
  });
});

/** The cost-price currency select's trigger (label → its field). */
function costPriceCurrencyTrigger(): HTMLElement {
  const label = screen.getByText('Xarid tannarxi valyutasi');
  return (label.parentElement as HTMLElement).querySelector('button') as HTMLElement;
}

function costPriceInput(): HTMLInputElement {
  const label = screen.getByText('Xarid narxi (Tan narx)');
  return (label.parentElement as HTMLElement).querySelector('input') as HTMLInputElement;
}

function postedProductBodies(): Array<Record<string, unknown>> {
  return apiFetch.mock.calls
    .filter(([path, options]) => path === '/inventory/products' && (options as { method?: string })?.method === 'POST')
    .map(([, options]) => JSON.parse((options as { body: string }).body));
}

describe('CreateProductDrawer cost-price currency (F8, ADR 0022)', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockImplementation((path: string, options?: { method?: string }) =>
      Promise.resolve(options?.method === 'POST' ? { id: 'p-new', name: { uz: 'Shampun' } } : []),
    );
    auth.company = { id: 'tenant-1', settings: {} };
  });

  it('starts a new product with a blank cost-price currency, not UZS', async () => {
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} initialSkuOrBarcode="Shampun" />);
    await waitFor(() => expect(costPriceCurrencyTrigger().textContent).toContain('Valyutani tanlang'));
    expect(costPriceCurrencyTrigger().textContent).not.toContain('UZS');
  });

  it('refuses to save a nonzero cost price until a currency is chosen', async () => {
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} initialSkuOrBarcode="Shampun" />);
    fireEvent.change(costPriceInput(), { target: { value: '5000' } });
    fireEvent.click(screen.getByText('Tovarni saqlash'));
    await waitFor(() => expect(screen.getByText('Xarid tannarxi valyutasini tanlang')).toBeTruthy());
    expect(postedProductBodies()).toEqual([]);
  });

  it('saves the cost price in the chosen currency', async () => {
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} initialSkuOrBarcode="Shampun" />);
    fireEvent.change(costPriceInput(), { target: { value: '5000' } });
    fireEvent.click(costPriceCurrencyTrigger());
    fireEvent.click(await screen.findByRole('option', { name: 'UZS' }));
    fireEvent.click(screen.getByText('Tovarni saqlash'));
    await waitFor(() => expect(postedProductBodies()).toHaveLength(1));
    expect(postedProductBodies()[0]).toMatchObject({ costPrice: 5000, costPriceCurrency: 'UZS', costPriceExchangeRate: 1 });
  });
});

describe("CreateProductDrawer finished product (TZ Ishlab chiqarish 3.2, 3.3)", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue([]);
  });

  it("quick create from a recipe: type locked, name from the search, no purchase price or quantity", async () => {
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} initialType="FINISHED_PRODUCT" lockType initialSkuOrBarcode="Osh" />);
    expect(screen.getByRole("radio", { name: /Tayyor mahsulot/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("radio", { name: /^Tovar/ })).toBeNull();
    expect((screen.getByDisplayValue("Osh") as HTMLInputElement).value).toBe("Osh");
    expect(screen.queryByLabelText("Xarid narxi")).toBeNull();
    expect(screen.queryByText("Xarid tannarxi valyutasi")).toBeNull();
    expect(screen.queryByLabelText("Soni *")).toBeNull();
    expect(screen.getByText("Retseptura va ishlab chiqarishdan avtomatik hisoblanadi")).toBeTruthy();
    expect(screen.getByText("Tannarx hisoblangandan keyin qo‘yiladi (avval retseptura yarating yoki ishlab chiqarishni yakunlang)")).toBeTruthy();
    expect(screen.queryByText("Sotish narxi valyutasi")).toBeNull();
    expect((screen.getByLabelText("Sotish narxi") as HTMLInputElement).readOnly).toBe(true);

    fireEvent.click(screen.getByText("Yarim tayyor mahsulot"));
    fireEvent.click(screen.getByText("Mahsulotni saqlash"));
    await waitFor(() => expect(postedProductBodies()).toHaveLength(1));
    const body = postedProductBodies()[0];
    expect(body).toMatchObject({ type: "FINISHED_PRODUCT", isSemiFinished: true });
    expect(body.costPrice).toBeUndefined();
    expect(body.salePrice).toBeUndefined();
  });

  it("unlocks sale price once a finished product has calculated cost", async () => {
    renderPage(
      <CreateProductDrawer
        isOpen
        onClose={vi.fn()}
        productToEdit={{
          id: "fp-1",
          name: "LED chiroq",
          type: "FINISHED_PRODUCT",
          costPrice: 12000,
          costSource: "RECIPE_ESTIMATE",
          salePrice: 0,
          salePriceCurrency: "UZS",
        }}
      />,
    );
    expect(screen.getByText("Sotish narxi valyutasi")).toBeTruthy();
    expect((screen.getByLabelText("Sotish narxi") as HTMLInputElement).readOnly).toBe(false);
  });

  it("displays finished product cost in its real USD currency and warns on currency mismatch", async () => {
    renderPage(
      <CreateProductDrawer
        isOpen
        onClose={vi.fn()}
        productToEdit={{
          id: "fp-usd",
          name: "LED chiroq",
          type: "FINISHED_PRODUCT",
          costPrice: 9.5,
          costPriceCurrency: "USD",
          costSource: "PRODUCTION_ACTUAL",
          salePrice: 20,
          salePriceCurrency: "UZS",
        }}
      />,
    );
    expect((screen.getByLabelText("Tannarx") as HTMLInputElement).value).toMatch(/9[,.]50\sUSD/);
    expect(screen.getByText(/tannarx USD da, sotish narxi UZS da/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "USD ga o‘tkazish" }));
    expect(await screen.findByText(/Foyda: \+10[,.]50\sUSD/)).toBeTruthy();
  });

  it("warns about a product with the same name and shows its SKU", async () => {
    apiFetch.mockImplementation(async (url: string) =>
      String(url).startsWith("/inventory/products/name-check")
        ? [{ id: "x", name: { uz: "Osh" }, sku: "FIN-ABC123", type: "FINISHED_PRODUCT" }]
        : [],
    );
    renderPage(<CreateProductDrawer isOpen onClose={vi.fn()} initialType="FINISHED_PRODUCT" lockType initialSkuOrBarcode="Osh" />);
    expect(await screen.findByText(/FIN-ABC123/)).toBeTruthy();
  });
});
