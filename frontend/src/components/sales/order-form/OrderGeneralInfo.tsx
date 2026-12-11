'use client';
import { useTranslations } from 'next-intl';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { Card } from '@/components/ui/Card';
import { Select, SelectOption } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { DatePicker } from '@/components/ui/DatePicker';
import { CURRENCY_OPTIONS, LEDGER_CURRENCY } from '@/lib/utils';
import {
  UserDropdownItem,
} from '@/hooks/useDocumentDropdowns';

export interface OrderGeneralInfoProps {
  isLocked: boolean;
  counterpartyId: string;
  onCounterpartyChange: (id: string) => void;
  customerOptions: SelectOption[];
  onQuickCustomerOpen?: () => void;
  warehouseId: string;
  onWarehouseChange: (id: string) => void;
  warehouseOptions: SelectOption[];
  onQuickWarehouseOpen?: () => void;
  paymentCondition: 'PREPAID_100' | 'PARTIAL' | 'CREDIT';
  onPaymentConditionChange: (cond: 'PREPAID_100' | 'PARTIAL' | 'CREDIT') => void;
  requiredPaymentPercent: number;
  onRequiredPaymentPercentChange: (pct: number) => void;
  assignedSellerId: string;
  onAssignedSellerChange: (id: string) => void;
  sellers: UserDropdownItem[];
  deliveryDate: string;
  onDeliveryDateChange: (date: string) => void;
  currency: string;
  onCurrencyChange: (curr: string) => void;
  exchangeRate?: number | string;
  onExchangeRateChange?: (rate: number | string) => void;
  deliveryAddress: string;
  onDeliveryAddressChange: (addr: string) => void;
  comment: string;
  onCommentChange: (comment: string) => void;
}

export function OrderGeneralInfo({
  isLocked,
  counterpartyId,
  onCounterpartyChange,
  customerOptions,
  onQuickCustomerOpen,
  warehouseId,
  onWarehouseChange,
  warehouseOptions,
  onQuickWarehouseOpen,
  paymentCondition,
  onPaymentConditionChange,
  requiredPaymentPercent,
  onRequiredPaymentPercentChange,
  assignedSellerId,
  onAssignedSellerChange,
  sellers,
  deliveryDate,
  onDeliveryDateChange,
  currency,
  onCurrencyChange,
  exchangeRate = 1,
  onExchangeRateChange,
  deliveryAddress,
  onDeliveryAddressChange,
  comment,
  onCommentChange,
}: OrderGeneralInfoProps) {
  const tr = useTranslations('screens.OrderGeneralInfo');
  const tIn = useTranslations('rd.inline');

  return (
    <Card style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
        {tr('asosiyHujjatMalumotlari')}
      </h3>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
        {/* Customer */}
        <div style={{ minWidth: '200px', flex: '2 1 220px' }}>
          <Select
            label={tr('mijozXaridor')}
            options={customerOptions}
            value={counterpartyId}
            onChange={onCounterpartyChange}
            placeholder={tr('mijozniTanlang')}
            disabled={isLocked}
            onCreateNew={!isLocked ? onQuickCustomerOpen : undefined}
            createNewLabel={tr('yangiMijozQoshish')}
          />
        </div>

        {/* Warehouse: stock is reserved and shipped from here */}
        <div style={{ minWidth: '150px', flex: '1.5 1 170px' }}>
          <Select
            label={tr('jonatishOmbori')}
            options={warehouseOptions}
            value={warehouseId}
            onChange={onWarehouseChange}
            placeholder={tr('omborniTanlang')}
            disabled={isLocked}
            onCreateNew={!isLocked ? onQuickWarehouseOpen : undefined}
            createNewLabel={tr('yangiOmborQoshish')}
          />
        </div>

        {/* Payment Condition */}
        <div style={{ minWidth: '160px', flex: '1.5 1 180px' }}>
          <Select
            label={tr('tolovJonatishSharti')}
            options={[
              { value: 'PREPAID_100', label: tr('n100OldindanTolov') },
              { value: 'PARTIAL', label: tr('qismanOldindanTolov') },
              { value: 'CREDIT', label: tr('nasiyaKreditga') },
            ]}
            value={paymentCondition}
            onChange={(val) => onPaymentConditionChange(val as 'PREPAID_100' | 'PARTIAL' | 'CREDIT')}
            disabled={isLocked}
          />
        </div>

        {/* Required % when partial */}
        {paymentCondition === 'PARTIAL' && (
          <div style={{ minWidth: '120px', flex: '1 1 130px' }}>
            <Input
              label={tr('minTolov')}
              type="number"
              min={1}
              max={100}
              value={requiredPaymentPercent}
              onChange={(e) => onRequiredPaymentPercentChange(parseFloat(e.target.value) || 50)}
              disabled={isLocked}
            />
          </div>
        )}

        {/* Responsible Seller */}
        <div style={{ minWidth: '160px', flex: '1.5 1 180px' }}>
          <Select
            label={tr('masulSotuvchi')}
            options={[
              { value: '', label: tr('biriktirilmagan') },
              ...sellers.map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName}` })),
            ]}
            value={assignedSellerId}
            onChange={onAssignedSellerChange}
            disabled={isLocked}
          />
        </div>

        {/* Delivery Date */}
        <div style={{ minWidth: '140px', flex: '1 1 150px' }}>
          <DatePicker
            label={tr('yetkazishTalabSanasi')}
            value={deliveryDate}
            onChange={onDeliveryDateChange}
            disabled={isLocked}
          />
        </div>

        {/* Currency */}
        <div style={{ minWidth: '90px', flex: '0.8 1 100px' }}>
          <Select
            label={tr('valyuta')}
            options={CURRENCY_OPTIONS}
            value={currency}
            placeholder={tr('valyuta2')}
            onChange={onCurrencyChange}
            disabled={isLocked}
          />
        </div>

        {/* Exchange Rate (when currency is not UZS) */}
        {currency && currency !== LEDGER_CURRENCY && (
          <div style={{ minWidth: '110px', flex: '1 1 120px' }}>
            <MoneyInput
              label={tr('valyutaKursi')}
              value={exchangeRate}
              onValueChange={(value) => onExchangeRateChange?.(value)}
              decimals={4}
              placeholder="12,800"
              disabled={isLocked}
            />
          </div>
        )}

        {/* Rare fields: folded unless one is filled */}
        <details className="doc-more" open={Boolean(deliveryAddress || comment) || undefined}>
          <summary>{tIn('qoshimcha_yetkazish_manzili_izoh')}</summary>
          <div className="doc-more-body">
        {/* Delivery Address */}
        <div style={{ minWidth: '220px', flex: '2 1 250px' }}>
          <Input
            label={tr('yetkazishManzili')}
            value={deliveryAddress}
            onChange={(e) => onDeliveryAddressChange(e.target.value)}
            placeholder={tr('shaharTumanKocha')}
            disabled={isLocked}
          />
        </div>

        {/* Comment */}
        <div style={{ minWidth: '220px', flex: '2 1 250px' }}>
          <Input
            label={tr('izohQayd')}
            value={comment}
            onChange={(e) => onCommentChange(e.target.value)}
            placeholder={tr('qoshimchaMalumotlar')}
            disabled={isLocked}
          />
        </div>
          </div>
        </details>
      </div>
    </Card>
  );
}
