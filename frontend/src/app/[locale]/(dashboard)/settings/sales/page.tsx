'use client';

import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Badge } from '@/components/ui/Badge';
import {
  Layers,
  Save,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';
import { errorMessage } from '@/lib/utils';

/** GET/PATCH /tenants/settings */
type CompanySettings = NonNullable<ReturnType<typeof useAuth>['company']>['settings'];

export default function SalesSettingsPage() {
  const tr = useTranslations('screens.settingsSalesPage');
  const settingsQuery = useApiQuery<CompanySettings>('/tenants/settings');

  if (settingsQuery.isError) {
    return (
      <LoadError
        error={settingsQuery.error}
        onRetry={() => void settingsQuery.refetch()}
        retrying={settingsQuery.isFetching}
      />
    );
  }
  if (settingsQuery.isPending) {
    return (
      <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
        {tr('sozlamalarYuklanmoqda')}
      </div>
    );
  }
  // Mounted once the settings are loaded: the form starts from them and a
  // later background refetch never overwrites what the user has changed.
  return <SalesSettingsForm initial={settingsQuery.data} />;
}

function SalesSettingsForm({ initial }: { initial: CompanySettings | null | undefined }) {
  const tr = useTranslations('screens.settingsSalesPage');
  const { token, company, updateCompanySettings } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Settings state
  const [enableMultiTierPriceLists, setEnableMultiTierPriceLists] = useState(() =>
    Boolean(initial?.sales?.enableMultiTierPriceLists),
  );
  const [allowSellerPriceOverride, setAllowSellerPriceOverride] = useState(() =>
    Boolean(initial?.sales?.allowSellerPriceOverride),
  );
  const [allowWarehouseImport, setAllowWarehouseImport] = useState(() =>
    initial?.purchases?.allowWarehouseCreateProductsOnImport !== false,
  );
  const initialSales = initial?.sales as Record<string, unknown> | undefined;
  const [enableDeliveredStep, setEnableDeliveredStep] = useState(() =>
    Boolean(initialSales?.enableDeliveredStep),
  );
  const [autoCloseOnDeliveredAndPaid, setAutoCloseOnDeliveredAndPaid] = useState(() =>
    Boolean(initialSales?.autoCloseOnDeliveredAndPaid),
  );
  const [allowSellerApproveOrder, setAllowSellerApproveOrder] = useState(() =>
    Boolean(initialSales?.allowSellerApproveOrder),
  );
  const [allowSkipPickingSteps, setAllowSkipPickingSteps] = useState(() =>
    Boolean(initialSales?.allowSkipPickingSteps),
  );

  const tset = useTranslations('rd.settings');
  // What is saved on the server now; the bar compares the form with it.
  const [baseline, setBaseline] = useState(() => ({
    multi: Boolean(initial?.sales?.enableMultiTierPriceLists),
    override: Boolean(initial?.sales?.allowSellerPriceOverride),
    warehouseImport: initial?.purchases?.allowWarehouseCreateProductsOnImport !== false,
    deliveredStep: Boolean(initialSales?.enableDeliveredStep),
    autoClose: Boolean(initialSales?.autoCloseOnDeliveredAndPaid),
    sellerApprove: Boolean(initialSales?.allowSellerApproveOrder),
    skipPicking: Boolean(initialSales?.allowSkipPickingSteps),
  }));
  const multiName = tset('f_multi');
  const overrideName = tset('f_override');
  const warehouseImportName = tr('allowWarehouseImportTitle');
  const deliveredLabel = locale === 'ru' ? 'Шаг «Доставлен»' : '«Yetkazilgan» bosqichi';
  const autoCloseLabel = locale === 'ru' ? 'Автозакрытие доставленных и оплаченных' : 'Avtomatik yopish';
  const sellerApproveLabel = locale === 'ru' ? 'Подтверждение заказов продавцом' : 'Sotuvchi tasdiqlashi';
  const skipPickingLabel = locale === 'ru' ? 'Пропуск этапов сборки' : 'Yig‘ishni o‘tkazib yuborish';
  const changes = [
    ...(enableMultiTierPriceLists !== baseline.multi ? [tset(enableMultiTierPriceLists ? 'willTurnOn' : 'willTurnOff', { name: multiName })] : []),
    ...(allowSellerPriceOverride !== baseline.override ? [tset(allowSellerPriceOverride ? 'willTurnOn' : 'willTurnOff', { name: overrideName })] : []),
    ...(allowWarehouseImport !== baseline.warehouseImport ? [tset(allowWarehouseImport ? 'willTurnOn' : 'willTurnOff', { name: warehouseImportName })] : []),
    ...(enableDeliveredStep !== baseline.deliveredStep ? [tset(enableDeliveredStep ? 'willTurnOn' : 'willTurnOff', { name: deliveredLabel })] : []),
    ...(autoCloseOnDeliveredAndPaid !== baseline.autoClose ? [tset(autoCloseOnDeliveredAndPaid ? 'willTurnOn' : 'willTurnOff', { name: autoCloseLabel })] : []),
    ...(allowSellerApproveOrder !== baseline.sellerApprove ? [tset(allowSellerApproveOrder ? 'willTurnOn' : 'willTurnOff', { name: sellerApproveLabel })] : []),
    ...(allowSkipPickingSteps !== baseline.skipPicking ? [tset(allowSkipPickingSteps ? 'willTurnOn' : 'willTurnOff', { name: skipPickingLabel })] : []),
  ];
  const discard = () => {
    setEnableMultiTierPriceLists(baseline.multi);
    setAllowSellerPriceOverride(baseline.override);
    setAllowWarehouseImport(baseline.warehouseImport);
    setEnableDeliveredStep(baseline.deliveredStep);
    setAutoCloseOnDeliveredAndPaid(baseline.autoClose);
    setAllowSellerApproveOrder(baseline.sellerApprove);
    setAllowSkipPickingSteps(baseline.skipPicking);
  };

  const handleSave = async () => {
    if (!token || !company) return;
    setSaving(true);
    setError(null);
    setSaveSuccess(false);

    try {
      const updated = await apiFetch<CompanySettings>('/tenants/settings', {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          sales: {
            enableMultiTierPriceLists,
            allowSellerPriceOverride,
            enableDeliveredStep,
            autoCloseOnDeliveredAndPaid,
            allowSellerApproveOrder,
            allowSkipPickingSteps,
          },
          purchases: {
            allowWarehouseCreateProductsOnImport: allowWarehouseImport,
          },
        }),
      });

      if (updated) {
        updateCompanySettings(updated);
      }
      setBaseline({
        multi: enableMultiTierPriceLists,
        override: allowSellerPriceOverride,
        warehouseImport: allowWarehouseImport,
        deliveredStep: enableDeliveredStep,
        autoClose: autoCloseOnDeliveredAndPaid,
        sellerApprove: allowSellerApproveOrder,
        skipPicking: allowSkipPickingSteps,
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Save failed:', err);
      setError(errorMessage(err) || (tr('saqlashdaXatolikYuzBerdi')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', maxWidth: '900px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)', margin: 0 }}>
            {tr('savdoSozlamalari')}
          </h1>
        </div>

        <Button
          variant="primary"
          onClick={handleSave}
          disabled={saving}
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}
        >
          <Save size={16} />
          <span>{saving ? (tr('saqlanmoqda')) : (tr('ozgarishlarniSaqlash'))}</span>
        </Button>
      </div>

      {saveSuccess && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            padding: 'var(--space-3) var(--space-4)',
            backgroundColor: 'var(--color-success-50)',
            color: 'var(--color-success-700)',
            border: '1px solid var(--color-success-200)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-sm)',
          }}
        >
          <CheckCircle2 size={18} />
          <span>{tr('sozlamalarMuvaffaqiyatliSaqlandi')}</span>
        </div>
      )}

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            padding: 'var(--space-3) var(--space-4)',
            backgroundColor: 'var(--color-error-50)',
            color: 'var(--color-error-700)',
            border: '1px solid var(--color-error-200)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-sm)',
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Main Settings Card */}
      <Card style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', borderBottom: '1px solid var(--color-border-light)', paddingBottom: 'var(--space-4)' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary-50)',
              color: 'var(--color-primary-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Layers size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
              {tr('narxlashVaNarxToifalari')}
            </h2>
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              {tr('biznesingizKolamiVaTalabigaMos')}
            </p>
          </div>
        </div>

        {/* Setting 1: Enable Multi-tier Price Lists */}
        <div
          style={{
            padding: 'var(--space-4)',
            border: '1px solid var(--color-border-light)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: enableMultiTierPriceLists ? 'var(--color-primary-50)' : 'var(--color-bg-secondary)',
            transition: 'all var(--transition-fast)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-4)' }}>
            <div style={{ flex: 1 }}>
              <Checkbox
                id="enable-multitier"
                size="lg"
                checked={enableMultiTierPriceLists}
                onChange={(e) => setEnableMultiTierPriceLists(e.target.checked)}
                label={
                  <span style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-base)' }}>
                    {tr('kopDarajaliNarxlarVaChegirma')}
                  </span>
                }
                description={
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
                    {tr('yonMenyudaNarxlarVaChegirmalar')}
                  </span>
                }
              />
            </div>
            <Badge variant={enableMultiTierPriceLists ? 'success' : 'neutral'}>
              {enableMultiTierPriceLists
                ? (tr('b2bOptomRejimi'))
                : (tr('oddiyRejim'))}
            </Badge>
          </div>

          <div
            style={{
              marginTop: 'var(--space-3)',
              paddingTop: 'var(--space-3)',
              borderTop: '1px dashed var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-tertiary)',
            }}
          >
            <HelpCircle size={14} />
            <span>
              {enableMultiTierPriceLists
                ? (tr('faolMijozKartochkasidaNarxJadvali'))
                : (tr('ochiqBolimYashirilganBarchaSavdo'))}
            </span>
          </div>
        </div>

        {/* Setting 2: Allow Seller Price Override */}
        <div
          style={{
            padding: 'var(--space-4)',
            border: '1px solid var(--color-border-light)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <Checkbox
            id="allow-price-override"
            size="md"
            checked={allowSellerPriceOverride}
            onChange={(e) => setAllowSellerPriceOverride(e.target.checked)}
            label={
              <span style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)' }}>
                {tr('sotuvchilargaBuyurtmaVaSotuvHujjatlarida')}
              </span>
            }
            description={
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: '2px', display: 'block' }}>
                {tr('agarOchirilsaMaxsusHuquqqaEga')}
              </span>
            }
          />
        </div>
        {/* Setting 3: Allow Warehouse Manager to create products on Excel import (TZ §14) */}
        <div
          style={{
            padding: 'var(--space-4)',
            border: '1px solid var(--color-border-light)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <Checkbox
            id="allow-warehouse-import"
            size="md"
            checked={allowWarehouseImport}
            onChange={(e) => setAllowWarehouseImport(e.target.checked)}
            label={
              <span style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)' }}>
                {tr('allowWarehouseImportTitle')}
              </span>
            }
            description={
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: '2px', display: 'block' }}>
                {tr('allowWarehouseImportDesc')}
              </span>
            }
          />
        </div>
      </Card>

      {/* Orders Workflow Settings (TZ §4 & §13) */}
      <Card style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-base)' }}>
          {locale === 'ru' ? 'Процесс обработки заказов' : 'Buyurtmalar jarayoni sozlamalari'}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Checkbox
            id="enable-delivered-step"
            size="md"
            checked={enableDeliveredStep}
            onChange={(e) => setEnableDeliveredStep(e.target.checked)}
            label={deliveredLabel}
          />
          <Checkbox
            id="auto-close-delivered-paid"
            size="md"
            checked={autoCloseOnDeliveredAndPaid}
            onChange={(e) => setAutoCloseOnDeliveredAndPaid(e.target.checked)}
            label={autoCloseLabel}
          />
          <Checkbox
            id="allow-seller-approve-order"
            size="md"
            checked={allowSellerApproveOrder}
            onChange={(e) => setAllowSellerApproveOrder(e.target.checked)}
            label={sellerApproveLabel}
          />
          <Checkbox
            id="allow-skip-picking-steps"
            size="md"
            checked={allowSkipPickingSteps}
            onChange={(e) => setAllowSkipPickingSteps(e.target.checked)}
            label={skipPickingLabel}
          />
        </div>
      </Card>

      {/* Changes are explained before they are saved */}
      {changes.length > 0 && (
        <div className="set-savebar" role="region" aria-label={tset('unsaved', { count: changes.length })}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <strong style={{ fontSize: 'var(--text-sm)' }}>{tset('unsaved', { count: changes.length })}</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <Button variant="ghost" onClick={discard} disabled={saving}>
            {tset('discard')}
          </Button>
          <Button onClick={handleSave} loading={saving}>
            <Save size={16} aria-hidden /> {tr('ozgarishlarniSaqlash')}
          </Button>
        </div>
      )}
    </div>
  );
}