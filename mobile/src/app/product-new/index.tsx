import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/ui/Text';
import type { Product } from '@shared/types/inventory';
import { createdPick } from '@/features/created-pick';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import {
  PRODUCT_TYPES,
  productBody,
  productDraftFrom,
  productProblems,
  productUpdateBody,
  UNITS,
} from '@/lib/product-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useCategories, useProduct } from '@/features/queries';
import { productDraft, useProductDraft } from '@/features/product-draft';
import { CURRENCIES } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FormKeyboardToolbar, Loading } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';
import { type SupportedCurrency } from '@shared/constants/currency';

/**
 * New product card: name, type, unit, barcode (typed or scanned), prices
 * with their currencies, VAT and the low-stock alert. Finished products and
 * bundles need a recipe or components and stay on the web.
 * `?barcode=` prefills the code (the scanner found no product for it).
 * `?id=` edits that product instead (PUT); `?scope=` (opened from a
 * picker) hands the new product back to that picker instead of opening it.
 */
export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useProduct(id ?? '');
  if (!id) return <ProductFormBody original={null} />;
  if (existing.isPending) return <Loading />;
  if (existing.isError || !existing.data) {
    return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  }
  return <ProductFormBody original={existing.data} />;
}

function ProductFormBody({ original }: { original: Product | null }) {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const { barcode, scope } = useLocalSearchParams<{ barcode?: string; scope?: string }>();
  const d = useProductDraft();
  const categories = useCategories();

  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      if (original) productDraft.set(productDraftFrom(original));
      else productDraft.reset(barcode ?? '');
    }
  }, [barcode, original]);

  const save = useMutation({
    mutationFn: () =>
      original
        ? api<Product>(`/inventory/products/${encodeURIComponent(original.id)}`, {
            method: 'PUT',
            body: productUpdateBody(d, original.type),
          })
        : api<Product>('/inventory/products', { method: 'POST', body: productBody(d) }),
    onSuccess: (p) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: keys.product(p.id) });
      productDraft.reset();
      if (original) {
        router.back();
      } else if (scope) {
        createdPick.set(scope, p);
        router.back();
      } else {
        router.dismissAll();
        router.push(`/products/${p.id}`);
      }
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    const problems = productProblems(d);
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`productNew.problem.${p}` as const)}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const close = () => {
    productDraft.reset();
    router.back();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  const isService = d.type === 'SERVICE';
  const cats = categories.data ?? [];

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR} contentContainerStyle={{ paddingBottom: 60 }}>
        <Stack.Screen
          options={{
            headerLeft: () => headerButton(t('common.cancel'), close),
            title: original ? t('productNew.editTitle') : t('productNew.title'),
            headerRight: () =>
              headerButton(original ? t('common.save') : t('productNew.create'), submit, true, save.isPending),
          }}
        />

        <Section footer={t('productNew.nameHint')}>
          <FieldRow
            label={t('productNew.nameUz')}
            value={d.nameUz}
            onChangeText={(v) => productDraft.set({ nameUz: v })}
            placeholder={t('productNew.namePlaceholder')}
            autoFocus={!original}
          />
          <FieldRow
            label={t('productNew.nameRu')}
            value={d.nameRu}
            onChangeText={(v) => productDraft.set({ nameRu: v })}
            placeholder={t('common.optional')}
          />
        </Section>

        <Section title={t('productNew.type')} footer={t('productNew.typeHint')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={PRODUCT_TYPES.map((pt) => ({ value: pt, label: t(`productNew.typeOf.${pt}` as const) }))}
              value={d.type}
              onChange={(v) => productDraft.set({ type: v })}
            />
          </View>
        </Section>

        <Section title={t('products.unit')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={UNITS.map((u) => ({ value: u, label: unitLabel(u, t) }))}
              value={d.unit}
              onChange={(v) => productDraft.set({ unit: v })}
            />
          </View>
        </Section>

        <Section>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <FieldRow
                label={t('products.barcode')}
                value={d.barcode}
                onChangeText={(v) => productDraft.set({ barcode: v })}
                placeholder={t('common.optional')}
                keyboardType="number-pad"
              />
            </View>
            <Pressable
              onPress={() => router.push({ pathname: '/scan', params: { mode: 'barcode' } })}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('productNew.scanBarcode')}
              style={{ paddingRight: 16 }}
            >
              <Icon name={icons.scan} size={22} color={c.tint} />
            </Pressable>
          </View>
          <FieldRow
            label={t('products.sku')}
            value={d.sku}
            onChangeText={(v) => productDraft.set({ sku: v })}
            placeholder={t('productNew.skuAuto')}
            autoCapitalize="characters"
          />
        </Section>

        <Section title={t('products.salePrice')}>
          <FieldRow
            label={t('productNew.price')}
            value={d.salePriceText}
            onChangeText={(v) => productDraft.set({ salePriceText: v })}
            keyboardType="decimal-pad"
            placeholder="0"
          />
          <View style={{ padding: 10 }}>
            <CurrencyPicker value={d.saleCurrency} onChange={(v) => productDraft.set({ saleCurrency: v })} />
          </View>
        </Section>

        {!isService ? (
          <Section title={t('products.costPrice')} footer={t('productNew.costHint')}>
            <FieldRow
              label={t('productNew.price')}
              value={d.costPriceText}
              onChangeText={(v) => productDraft.set({ costPriceText: v })}
              keyboardType="decimal-pad"
              placeholder="0"
            />
            <View style={{ padding: 10 }}>
              <CurrencyPicker value={d.costCurrency} onChange={(v) => productDraft.set({ costCurrency: v })} />
            </View>
            {d.costCurrency === 'USD' ? (
              <FieldRow
                label={t('sales.rate', { currency: 'USD' })}
                value={d.costRateText}
                onChangeText={(v) => productDraft.set({ costRateText: v })}
                keyboardType="decimal-pad"
                placeholder="12 800"
              />
            ) : null}
          </Section>
        ) : null}

        <Section>
          <FieldRow
            label={t('productNew.vat')}
            value={d.vatText}
            onChangeText={(v) => productDraft.set({ vatText: v })}
            keyboardType="decimal-pad"
          />
          {!isService ? (
            <FieldRow
              label={t('products.minStock')}
              value={d.minStockText}
              onChangeText={(v) => productDraft.set({ minStockText: v })}
              keyboardType="decimal-pad"
            />
          ) : null}
        </Section>

        {cats.length ? (
          <Section title={t('products.category')}>
            <Row title={t('productNew.noCategory')} selected={!d.categoryId} onPress={() => productDraft.set({ categoryId: null })} />
            {cats.map((cat) => (
              <Row
                key={cat.id}
                title={localized(cat.name, locale)}
                selected={d.categoryId === cat.id}
                onPress={() => productDraft.set({ categoryId: cat.id })}
              />
            ))}
          </Section>
        ) : null}
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}

/** UZS / USD, with nothing chosen until the operator picks (no default currency, ADR 0022). */
function CurrencyPicker({ value, onChange }: { value: SupportedCurrency | null; onChange: (v: SupportedCurrency) => void }) {
  const { t } = useSession();
  return (
    <Segmented
      options={[
        ...(value ? [] : [{ value: 'NONE' as const, label: t('productNew.noCurrency') }]),
        ...CURRENCIES.map((cur) => ({ value: cur, label: cur })),
      ]}
      value={value ?? 'NONE'}
      onChange={(v) => {
        if (v !== 'NONE') onChange(v);
      }}
    />
  );
}
