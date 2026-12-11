'use client';

import { isSellable } from '@/lib/product-types';
import { useMemo } from 'react';
import { listOf, type ListResponse } from '@/lib/api';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { errorMessage, type SupportedCurrency } from '@/lib/utils';

export interface CounterpartyDropdownItem {
  id: string;
  name: string;
  phone?: string;
  balancesByCurrency?: Array<{
    currency: string;
    customerDebt: number;
    supplierDebt: number;
    netBalance: number;
  }>;
  type?: string;
  priceListId?: string | null;
  discountPercent?: number;
}

export interface ProductDropdownItem {
  id: string;
  name: string | Record<string, string>;
  sku: string;
  barcode?: string;
  salePrice: number;
  salePriceCurrency?: SupportedCurrency | null;
  costPrice: number;
  costPriceCurrency?: SupportedCurrency;
  costPriceExchangeRate?: number;
  vatRate?: number;
  unitOfMeasure?: string;
  currency?: string;
  type?: string | null;
  isSemiFinished?: boolean | null;
  stockQty?: number;
}

export interface UserDropdownItem {
  id: string;
  firstName: string;
  lastName: string;
}

export interface WarehouseDropdownItem {
  id: string;
  name: string | Record<string, string>;
}

export interface PriceListDropdownItem {
  id: string;
  name: string | Record<string, string>;
  currency?: string;
  isDefault?: boolean;
}

/** Options change rarely: a minute fresh, like the old hand-made cache. */
const DROPDOWN_QUERY = { staleTime: 60 * 1000 };

/**
 * Option lists of the sales documents (customers, sellable products, sellers,
 * warehouses, price lists), loaded and cached through React Query.
 */
export function useDocumentDropdowns() {
  const counterpartiesQuery = useApiQuery<ListResponse<CounterpartyDropdownItem>>('/sales/counterparties', DROPDOWN_QUERY);
  const productsQuery = useApiQuery<ListResponse<ProductDropdownItem>>('/inventory/products', DROPDOWN_QUERY);
  const sellersQuery = useApiQuery<ListResponse<UserDropdownItem>>('/users', DROPDOWN_QUERY);
  const warehousesQuery = useApiQuery<ListResponse<WarehouseDropdownItem>>('/tenants/warehouses', DROPDOWN_QUERY);
  const priceListsQuery = useApiQuery<ListResponse<PriceListDropdownItem>>('/sales/price-lists', DROPDOWN_QUERY);
  const invalidateApi = useInvalidateApi();

  const counterparties = useMemo(() => listOf(counterpartiesQuery.data ?? null), [counterpartiesQuery.data]);
  // TZ "Ishlab chiqarish" 4.6: a semi-finished product is sold only with a sale price.
  const products = useMemo(() => listOf(productsQuery.data ?? null).filter(isSellable), [productsQuery.data]);
  // The user list needs users:view; without it the seller picker is just empty.
  const sellers = useMemo(() => listOf(sellersQuery.data ?? null), [sellersQuery.data]);
  const warehouses = useMemo(() => listOf(warehousesQuery.data ?? null), [warehousesQuery.data]);
  const priceLists = useMemo(() => listOf(priceListsQuery.data ?? null), [priceListsQuery.data]);

  const required = [counterpartiesQuery, productsQuery, warehousesQuery, priceListsQuery];
  const failed = required.find((q) => q.isError);

  return {
    counterparties,
    products,
    sellers,
    warehouses,
    priceLists,
    isLoading: required.some((q) => q.isPending),
    error: failed ? errorMessage(failed.error) || 'Failed to load options' : null,
    refresh: () =>
      Promise.all(
        ['/sales/counterparties', '/inventory/products', '/users', '/tenants/warehouses', '/sales/price-lists'].map((prefix) => invalidateApi(prefix)),
      ),
  };
}
