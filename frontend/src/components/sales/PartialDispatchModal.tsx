'use client';

import { quantityWithUnit } from '@/lib/units';
import { QuantityInput } from '@/components/ui/QuantityInput';
import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { apiFetch, listOf, type ListResponse } from '@/lib/api';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import type { Warehouse } from '@shared/types';
import type { SalesOrderDetail, StockAvailability } from './order-form/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, SelectOption } from '@/components/ui/Select';
import { errorMessage } from '@/lib/utils';
import { Truck, AlertCircle, Warehouse as WarehouseIcon } from 'lucide-react';
import { useSyncOnChange } from '@/lib/useSyncOnChange';

interface PartialDispatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: SalesOrderDetail | null;
  onSuccess: () => void;
}

export function PartialDispatchModal({
  isOpen,
  onClose,
  order,
  onSuccess,
}: PartialDispatchModalProps) {
  const tx = useTranslations('screens.PartialDispatchModal');
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [dispatchDate, setDispatchDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [dispatchQuantities, setDispatchQuantities] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const invalidateApi = useInvalidateApi();
  const [error, setError] = useState('');

  // 1. Fetch warehouses
  useEffect(() => {
    if (!isOpen || !token || !company) return;

    apiFetch<ListResponse<Warehouse>>('/tenants/warehouses', {
      token: token || undefined,
      tenantId: company.id,
      locale,
    })
      .then((res) => {
        const list = listOf(res);
        setWarehouses(list);
        if (order?.warehouseId) {
          setSelectedWarehouseId(order.warehouseId);
        } else if (list.length > 0) {
          setSelectedWarehouseId(list[0].id);
        }
      })
      .catch((err) => console.error('Failed to load warehouses:', err));
  }, [isOpen, token, company, order, locale]);

  // 2. Initialize default dispatch quantities from remaining un-shipped
  useSyncOnChange([isOpen, order], () => {
    if (!isOpen || !order) return;

    const initialMap: Record<string, number> = {};
    (order.items || []).forEach((item) => {
      const qty = Number(item.quantity);
      const shipped = Number(item.shippedQty || 0);
      const remaining = Math.max(0, qty - shipped);
      initialMap[item.id] = remaining;
    });

    setDispatchQuantities(initialMap);
    setError('');
  });

  // 3. Live stock of the chosen warehouse. staleTime 0: every opening and
  // every warehouse change reloads it, as before (stock moves all the time).
  const stockQuery = useApiQuery<ListResponse<{ productId: string; quantity?: number | string | null; reservedQuantity?: number | string | null }>>(
    isOpen && selectedWarehouseId ? `/inventory/products/stock-levels?warehouseId=${selectedWarehouseId}` : null,
    { staleTime: 0 },
  );
  const loadingStock = stockQuery.isFetching;
  const stockMap = useMemo(() => {
    const map: Record<string, StockAvailability> = {};
    if (!stockQuery.data) return map;
    listOf(stockQuery.data).forEach((sl) => {
      const physical = Number(sl.quantity || 0);
      const reserved = Number(sl.reservedQuantity || 0);
      map[sl.productId] = {
        physical,
        reserved,
        free: Math.max(0, physical - reserved),
      };
    });
    return map;
  }, [stockQuery.data]);

  if (!order) return null;

  const warehouseOptions: SelectOption[] = warehouses.map((w) => {
    const name = typeof w.name === 'object' ? w.name[locale] || w.name.uz || w.name.ru : w.name;
    return { value: w.id, label: name };
  });

  const handleQtyChange = (itemId: string, val: number, maxQty: number) => {
    const cleanVal = Math.max(0, Math.min(maxQty, isNaN(val) ? 0 : val));
    setDispatchQuantities((prev) => ({
      ...prev,
      [itemId]: cleanVal,
    }));
  };

  const totalDispatchCount = Object.values(dispatchQuantities).reduce((a, b) => a + b, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWarehouseId) {
      setError(tx('chiqimQilishUchunOmborniTanlang'));
      return;
    }

    if (totalDispatchCount <= 0) {
      setError(
        tx('kamidaBittaTovarUchunChiqarilayotgan'),
      );
      return;
    }

    // Check against live stock
    for (const item of order.items || []) {
      const dispatchQty = dispatchQuantities[item.id] || 0;
      if (dispatchQty > 0) {
        const stock = stockMap[item.productId];
        const physical = Number(stock?.physical || 0);
        if (physical < dispatchQty) {
          const prodName =
            typeof item.product?.name === 'object'
              ? item.product.name[locale] || item.product.name.uz
              : item.product?.name;
          setError(
            tx('uchunOmbordaYetarliQoldiqYoq', { prodName: String(prodName), physical: String(physical), dispatchQty: String(dispatchQty) }),
          );
          return;
        }
      }
    }

    setSubmitting(true);
    setError('');

    try {
      const itemsPayload = Object.entries(dispatchQuantities)
        .filter(([, qty]) => qty > 0)
        .map(([orderItemId, quantity]) => ({
          orderItemId,
          quantity,
        }));

      await apiFetch(`/sales/orders/${order.id}/dispatch`, {
        method: 'POST',
        token: token || undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          warehouseId: selectedWarehouseId,
          ...(dispatchDate ? { dispatchDate: new Date(dispatchDate).toISOString() } : {}),
          items: itemsPayload,
        }),
      });

      void invalidateApi('/inventory');
      onSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      setError(
        errorMessage(err) ||
          (tx('ombordanChiqimQilishdaXatolikYuz')),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal icon={<Truck size={20} />}
      isOpen={isOpen}
      onClose={onClose}
      title={
        tx('ombordanChiqimQilishBuyurtma', { orderNumber: String(order.orderNumber) })
      }
      footer={
        <>
          <Button data-dialog-cancel variant="secondary" onClick={onClose} disabled={submitting}>
            {tx('bekorQilish')}
          </Button>
          <Button variant="primary" type="submit" form="partial-dispatch-modal-form" disabled={submitting || totalDispatchCount <= 0}>
            <Truck size={16} style={{ marginRight: '6px' }} />
            {tx('chiqimQilishDona', { totalDispatchCount: String(totalDispatchCount) })}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('partial-dispatch-modal-form') as HTMLFormElement | null)?.requestSubmit()}
    >
      <form id="partial-dispatch-modal-form"
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
      >
        <div
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-bg-subtle)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-text-secondary)',
            fontSize: 'var(--text-xs)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
          }}
        >
          <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {locale === 'ru'
              ? 'Будет создан документ продажи, товар спишется со склада (FIFO), а долг клиента отразится за вычетом предоплат.'
              : 'Sotuv hujjati yaratiladi, ombordan chiqim bo‘ladi (FIFO) va mijoz qarzi oldindan to‘lovlar hisobga olingan holda yoziladi.'}
          </span>
        </div>

        {error && (
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-error-700)',
              fontSize: 'var(--text-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Warehouse & Date */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: 'var(--text-sm)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <WarehouseIcon size={16} color="var(--color-primary)" />
              {tx('chiqimQilinadiganOmbor')}
            </label>
            <Select
              options={warehouseOptions}
              value={selectedWarehouseId}
              onChange={(val) => setSelectedWarehouseId(val)}
              placeholder={tx('omborniTanlang')}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="dispatch-date-input" style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>
              {locale === 'ru' ? 'Дата отгрузки' : 'Jo‘natish sanasi'}
            </label>
            <input
              id="dispatch-date-input"
              type="date"
              value={dispatchDate}
              onChange={(e) => setDispatchDate(e.target.value)}
              style={{
                height: 38,
                padding: '0 10px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-primary)',
                color: 'var(--color-text-primary)',
                fontSize: 'var(--text-sm)',
              }}
            />
          </div>
        </div>

        {/* Shortage warning with "ship available" option (TZ §7) */}
        {!loadingStock && (order.items || []).some((item) => {
          const qty = dispatchQuantities[item.id] || 0;
          const physical = Number(stockMap[item.productId]?.physical || 0);
          return qty > 0 && physical < qty;
        }) && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 'var(--space-2)',
              flexWrap: 'wrap',
              fontSize: 'var(--text-xs)',
            }}
          >
            <span>
              {locale === 'ru'
                ? 'На складе недостаточно товара для полной отгрузки.'
                : 'Omborda to‘liq jo‘natish uchun qoldiq yetarli emas.'}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                const clamped: Record<string, number> = {};
                for (const item of order.items || []) {
                  const unshipped = Math.max(0, Number(item.quantity) - Number(item.shippedQty || 0));
                  const physical = Math.max(0, Number(stockMap[item.productId]?.physical || 0));
                  clamped[item.id] = Math.min(unshipped, physical);
                }
                setDispatchQuantities(clamped);
                setError('');
              }}
            >
              {locale === 'ru' ? 'Отгрузить доступное' : 'Yetgancha jo‘natish'}
            </Button>
          </div>
        )}

        {stockQuery.isError && (
          <LoadError error={stockQuery.error} onRetry={() => void stockQuery.refetch()} retrying={stockQuery.isFetching} />
        )}

        {/* Items Table */}
        <div
          style={{
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
          }}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: 'var(--text-xs)',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: 'var(--color-bg-subtle)', textAlign: 'left' }}>
                <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border)' }}>
                  {tx('tovar')}
                </th>
                <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border)', textAlign: 'center' }}>
                  {tx('buyurtma')}
                </th>
                <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border)', textAlign: 'center' }}>
                  {tx('jonatildi')}
                </th>
                <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border)', textAlign: 'center' }}>
                  {tx('qoldiq')}
                </th>
                <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border)', textAlign: 'right', width: '130px' }}>
                  {tx('chiqarishMiqdori')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(order.items || []).map((item) => {
                const prodName =
                  typeof item.product?.name === 'object'
                    ? item.product.name[locale] || item.product.name.uz
                    : item.product?.name || '—';
                const totalQty = Number(item.quantity);
                const shippedQty = Number(item.shippedQty || 0);
                const unShipped = Math.max(0, totalQty - shippedQty);
                const currentDispatch = dispatchQuantities[item.id] || 0;
                const stock = stockMap[item.productId];
                const physicalStock = Number(stock?.physical || 0);
                const isShortage = physicalStock < currentDispatch;

                return (
                  <tr
                    key={item.id}
                    style={{
                      borderBottom: '1px solid var(--color-border)',
                      backgroundColor: isShortage ? 'rgba(239, 68, 68, 0.04)' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '8px 10px' }}>
                      <div style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>
                        {prodName}
                      </div>
                      {item.product?.sku && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                          SKU: {item.product.sku}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 500 }}>
                      {quantityWithUnit(totalQty, item.product?.unitOfMeasure, locale)}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'center', color: 'var(--color-success-700)', fontWeight: 600 }}>
                      {quantityWithUnit(shippedQty, item.product?.unitOfMeasure, locale)}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                      {loadingStock ? (
                        <span style={{ color: 'var(--color-text-secondary)' }}>...</span>
                      ) : (
                        <span
                          style={{
                            fontWeight: 600,
                            color: physicalStock >= unShipped ? 'var(--color-success-700)' : 'var(--color-warning-700)',
                          }}
                        >
                          {quantityWithUnit(physicalStock, item.product?.unitOfMeasure, locale)}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                      <QuantityInput
                        unit={item.product?.unitOfMeasure}
                        value={currentDispatch}
                        max={unShipped}
                        disabled={unShipped <= 0}
                        onValueChange={(value) => handleQtyChange(item.id, Number(value) || 0, unShipped)}
                        aria-label={tx('jonatiladiganMiqdor')}
                        invalid={isShortage}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Action Buttons */}
      </form>
    </Modal>
  );
}
