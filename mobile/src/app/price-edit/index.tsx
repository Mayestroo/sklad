import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { listPriceOf } from '@/lib/price-list-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { keys, usePriceList, useProduct } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FormKeyboardToolbar, Loading, money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { radius, type, useColors } from '@/ui/theme';

/**
 * Sets one product's price in a price list (POST /sales/price-lists/:id/items)
 * or removes it (DELETE /sales/price-lists/:id/prices/:productId).
 */
export default function PriceEdit() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const { priceListId, productId } = useLocalSearchParams<{ priceListId: string; productId: string }>();
  const lists = usePriceList(priceListId);
  const product = useProduct(productId);
  // null until the operator types: the saved price is shown, nothing is guessed when there is none.
  const [typed, setPriceText] = useState<string | null>(null);

  const pl = lists.data;
  const p = product.data;
  const current = pl ? listPriceOf(pl.prices, productId) : null;
  // The base price can be copied only when it is in the list's currency (ADR 0023).
  const base =
    p && pl && Number(p.salePrice) > 0 && p.salePriceCurrency === pl.currency ? Number(p.salePrice) : null;

  const priceText = typed ?? (current !== null && current > 0 ? String(current) : '');
  const price = parseDecimal(priceText);

  const save = useMutation({
    mutationFn: () =>
      api(`/sales/price-lists/${encodeURIComponent(priceListId)}/items`, {
        method: 'POST',
        body: { productId, price: price! },
      }),
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Reload before closing, so the list never flashes the old price.
      await qc.invalidateQueries({ queryKey: keys.priceLists });
      router.back();
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const remove = useMutation({
    mutationFn: () =>
      api(`/sales/price-lists/${encodeURIComponent(priceListId)}/prices/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await qc.invalidateQueries({ queryKey: keys.priceLists });
      router.back();
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    if (!(price !== null && price > 0)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), t('prices.problem.price'));
      return;
    }
    save.mutate();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  if (lists.isPending || product.isPending) return <Loading />;
  if (lists.isError || product.isError || !pl || !p) {
    return (
      <ErrorState
        error={lists.error ?? product.error}
        onRetry={() => {
          void lists.refetch();
          void product.refetch();
        }}
      />
    );
  }

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            headerLeft: () => headerButton(t('common.cancel'), () => router.back()),
            headerRight: () => headerButton(t('common.save'), submit, true, save.isPending || remove.isPending),
          }}
        />

        <Section>
          <Row title={localized(p.name, locale)} subtitle={[p.sku, localized(pl.name, locale)].filter(Boolean).join(' · ')} />
          <Row
            title={t('prices.baseLabel')}
            value={Number(p.salePrice) > 0 && p.salePriceCurrency ? money(p.salePrice, p.salePriceCurrency) : '—'}
          />
          <Row title={t('prices.current')} value={current !== null && current > 0 ? money(current, pl.currency) : '—'} />
        </Section>

        <View style={[styles.amountBox, { backgroundColor: c.cell }]}>
          <TextInput
            selectionColor={c.tint}
            value={priceText}
            onChangeText={setPriceText}
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            keyboardType="decimal-pad"
            selectTextOnFocus
            autoFocus
            style={[styles.amount, { color: c.label }]}
            accessibilityLabel={t('prices.listPrice')}
          />
          <Text style={[type.title3, { color: c.secondaryLabel }]}>{pl.currency}</Text>
        </View>

        {base !== null ? (
          <Section>
            <Row icon={icons.arrowDown} iconColor={c.tint} tint title={t('prices.useBase')} onPress={() => setPriceText(String(base))} />
          </Section>
        ) : null}

        {current !== null ? (
          <Section footer={t('prices.removeHint')}>
            <Row
              destructive
              title={t('prices.remove')}
              onPress={() =>
                showAlert(t('prices.remove'), t('prices.removeConfirm', { name: localized(p.name, locale) }), [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: t('prices.remove'), style: 'destructive', onPress: () => remove.mutate() },
                ])
              }
            />
          </Section>
        ) : null}
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}

const styles = StyleSheet.create({
  amountBox: {
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: radius.cell,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  amount: { flex: 1, fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
