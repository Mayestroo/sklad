import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/ui/Text';
import { localized } from '@/lib/api-url';
import { listPriceOf, priceDiff } from '@/lib/price-list-math';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useProducts, usePriceLists } from '@/features/queries';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';

type Show = 'all' | 'priced' | 'unpriced';

/**
 * One price list: every product with its base sale price and the price in
 * this list. Tapping a product sets its price (same endpoint as the web page).
 */
export default function PriceListDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const lists = usePriceLists();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const products = useProducts(q);
  const [show, setShow] = useState<Show>('all');
  const canEdit = can('sales:create');

  const pl = (lists.data ?? []).find((x) => x.id === id);

  if (lists.isPending) return <Loading />;
  if (lists.isError) return <ErrorState error={lists.error} onRetry={() => void lists.refetch()} />;
  if (!pl) return <EmptyState icon={icons.tag} title={t('prices.notFound')} />;

  const rows = (products.data ?? []).filter((p) => {
    if (p.isActive === false) return false;
    if (show === 'all') return true;
    const priced = (listPriceOf(pl.prices, p.id) ?? 0) > 0;
    return show === 'priced' ? priced : !priced;
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: localized(pl.name, locale),
          headerSearchBarOptions: {
            placeholder: t('products.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: canEdit
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/price-list-form', params: { id: pl.id } })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.edit')}
                >
                  <Text style={[type.body, { color: c.tint }]}>{t('common.edit')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <GroupedList
        data={rows}
        keyExtractor={(p) => p.id}
        refreshing={lists.isRefetching || products.isRefetching}
        onRefresh={() => {
          void lists.refetch();
          void products.refetch();
        }}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8, gap: 8 }}>
            <Text style={[type.footnote, { color: c.secondaryLabel, marginHorizontal: 4 }]}>
              {[pl.currency, pl.isDefault ? t('prices.default') : null, t('prices.count', { n: pl.prices?.length ?? 0 })]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Segmented
              options={[
                { value: 'all', label: t('common.all') },
                { value: 'priced', label: t('prices.filter.priced') },
                { value: 'unpriced', label: t('prices.filter.unpriced') },
              ]}
              value={show}
              onChange={setShow}
            />
          </View>
        }
        empty={
          products.isPending ? (
            <Loading />
          ) : products.isError ? (
            <ErrorState error={products.error} onRetry={() => void products.refetch()} />
          ) : (
            <EmptyState icon={icons.box} title={t('common.empty')} />
          )
        }
        renderItem={(p) => {
          const listPrice = listPriceOf(pl.prices, p.id);
          const priced = (listPrice ?? 0) > 0;
          const base = p.salePrice && p.salePriceCurrency ? money(p.salePrice, p.salePriceCurrency) : null;
          const diff = priceDiff(listPrice, pl.currency, p.salePrice, p.salePriceCurrency);
          const diffText = !diff
            ? null
            : diff.kind === 'same'
              ? '0%'
              : t(diff.kind === 'discount' ? 'prices.diff.discount' : 'prices.diff.markup', { p: diff.percent });
          return (
            <Row
              title={localized(p.name, locale)}
              subtitle={[base ? t('prices.base', { price: base }) : null, diffText].filter(Boolean).join(' · ') || p.sku}
              value={priced ? money(listPrice!, pl.currency) : '—'}
              valueColor={priced ? c.label : c.tertiaryLabel}
              onPress={
                canEdit
                  ? () => router.push({ pathname: '/price-edit', params: { priceListId: pl.id, productId: p.id } })
                  : undefined
              }
            />
          );
        }}
      />
    </>
  );
}
