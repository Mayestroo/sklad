'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRightLeft, Search, Warehouse as WarehouseIcon } from 'lucide-react';
import type { Product, Warehouse } from '@shared/types';
import { Drawer } from '@/components/ui/Drawer';
import { Badge } from '@/components/ui/Badge';
import { buttonStyle } from '@/components/ui/Button';
import { Link } from '@/i18n/navigation';
import { formatQuantity, type LocalizedName } from '@/lib/utils';
import { unitLabel } from '@/lib/units';

interface StockLevelRow {
  warehouseId: string;
  quantity: number | string;
}

export interface StockByWarehouseDrawerProps {
  isOpen: boolean;
  product: Product | null;
  warehouses: Array<Warehouse & { address?: string | null }>;
  onClose: () => void;
}

export function StockByWarehouseDrawer({
  isOpen,
  product,
  warehouses,
  onClose,
}: StockByWarehouseDrawerProps) {
  const ti = useTranslations('rd.inv');
  const locale = useLocale() as 'uz' | 'ru';
  const [query, setQuery] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(false);

  const getName = (name: LocalizedName | null | undefined) => {
    if (!name) return '—';
    if (typeof name === 'string') return name;
    return name[locale] || name.uz || name.ru || '—';
  };

  const rows = useMemo(() => {
    if (!product) return [];
    const levels = (product as Product & { stockLevels?: StockLevelRow[] }).stockLevels ?? [];
    const byId = new Map<string, number>();
    for (const l of levels) {
      byId.set(l.warehouseId, Number(l.quantity ?? 0));
    }
    return warehouses
      .map((w) => ({
        id: w.id,
        name: getName(w.name),
        address: w.address ?? '',
        qty: byId.get(w.id) ?? 0,
      }))
      .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, warehouses, locale]);

  const inStockCount = rows.filter((r) => r.qty > 0).length;
  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const unit = unitLabel(product?.unitOfMeasure, locale);

  const q = query.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (onlyInStock && r.qty <= 0) return false;
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || r.address.toLowerCase().includes(q);
  });

  if (!product) return null;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={getName(product.name)}
      description={ti('drawerSubtitle', { count: warehouses.length, active: inStockCount })}
      icon={<WarehouseIcon size={20} />}
      size="md"
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {ti('total')}:{' '}
            <strong className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
              {formatQuantity(totalQty)} {unit}
            </strong>
          </div>
          <Link href="/inventory/transfers" style={buttonStyle('outline')} onClick={onClose}>
            <ArrowRightLeft size={15} aria-hidden /> {ti('transferAction')}
          </Link>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {/* Search + Filter */}
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 200px' }}>
            <Search
              size={15}
              aria-hidden
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-tertiary)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ti('drawerSearchPh')}
              aria-label={ti('drawerSearchPh')}
              style={{
                width: '100%',
                height: 38,
                padding: '0 12px 0 32px',
                fontSize: 'var(--text-sm)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-primary)',
                color: 'var(--color-text-primary)',
              }}
            />
          </div>
          <div
            role="group"
            aria-label={ti('stockFilter')}
            style={{
              display: 'inline-flex',
              padding: 2,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-tertiary)',
            }}
          >
            <button
              type="button"
              onClick={() => setOnlyInStock(false)}
              aria-pressed={!onlyInStock}
              style={{
                padding: '6px 12px',
                fontSize: 'var(--text-xs)',
                fontWeight: !onlyInStock ? 600 : 500,
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
                backgroundColor: !onlyInStock ? 'var(--color-bg-primary)' : 'transparent',
                color: !onlyInStock ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              }}
            >
              {ti('filterAllWarehouses', { count: rows.length })}
            </button>
            <button
              type="button"
              onClick={() => setOnlyInStock(true)}
              aria-pressed={onlyInStock}
              style={{
                padding: '6px 12px',
                fontSize: 'var(--text-xs)',
                fontWeight: onlyInStock ? 600 : 500,
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
                backgroundColor: onlyInStock ? 'var(--color-bg-primary)' : 'transparent',
                color: onlyInStock ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              }}
            >
              {ti('filterInStockWarehouses', { count: inStockCount })}
            </button>
          </div>
        </div>

        {/* Warehouse rows */}
        <div style={{ border: '1px solid var(--color-border-light)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              {ti('drawerEmpty')}
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {filtered.map((row, idx) => (
                <li
                  key={row.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 14px',
                    borderTop: idx > 0 ? '1px solid var(--color-border-light)' : undefined,
                    opacity: row.qty > 0 ? 1 : 0.65,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {row.name}
                    </div>
                    {row.address && (
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.address}
                      </div>
                    )}
                  </div>
                  <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {row.qty > 0 ? (
                      <Badge variant="success">
                        <span className="tabular-nums">
                          {formatQuantity(row.qty)} {unit}
                        </span>
                      </Badge>
                    ) : (
                      <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-tertiary)' }}>
                        0 {unit}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Drawer>
  );
}
