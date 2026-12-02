import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Product } from '@shared/types/inventory';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useLowStock, useProducts } from '@/features/queries';
import { unitLabel } from '@/i18n/units';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

export default function Products() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const q = useDebounced(search.trim());
  const all = useProducts(q);
  const low = useLowStock(onlyLow);
  const query = onlyLow ? low : all;

  const rows = (query.data ?? []).filter((p) => {
    if (!onlyLow || !q) return true;
    const needle = q.toLowerCase();
    return (
      localized(p.name, locale).toLowerCase().includes(needle) ||
      p.sku?.toLowerCase().includes(needle) ||
      p.barcode?.includes(q)
    );
  });

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('products.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Pressable
                onPress={() => router.push('/scan')}
                accessibilityRole="button"
                accessibilityLabel={t('home.scan')}
                hitSlop={10}
                style={{ paddingHorizontal: 6 }}
              >
                <Icon name={icons.scan} size={22} color={c.tint} />
              </Pressable>
              {can('inventory:create') ? (
                <Pressable
                  onPress={() => router.push('/product-new')}
                  accessibilityRole="button"
                  accessibilityLabel={t('productNew.title')}
                  hitSlop={10}
                  style={{ paddingHorizontal: 6 }}
                >
                  <Icon name={icons.plus} size={22} color={c.tint} weight="semibold" />
                </Pressable>
              ) : null}
            </View>
          ),
        }}
      />
      <GroupedList
        data={rows}
        keyExtractor={(p) => p.id}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <Segmented
              options={[
                { value: 'all', label: t('common.all') },
                { value: 'low', label: t('products.onlyLow') },
              ]}
              value={onlyLow ? 'low' : 'all'}
              onChange={(v) => setOnlyLow(v === 'low')}
            />
          </View>
        }
        empty={
          query.isPending ? (
            <Loading />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            <EmptyState icon={icons.box} title={t('common.empty')} />
          )
        }
        renderItem={(p) => <ProductRow p={p} />}
      />
    </>
  );
}

function ProductRow({ p }: { p: Product }) {
  const c = useColors();
  const { t, locale } = useSession();
  const stock = p.totalStock ?? 0;
  const isService = p.type === 'SERVICE';
  return (
    <Row
      icon={p.isLowStock ? icons.warning : icons.box}
      iconColor={p.isLowStock ? c.orange : c.blue}
      title={localized(p.name, locale)}
      subtitle={[p.sku, p.salePrice && p.salePriceCurrency ? money(p.salePrice, p.salePriceCurrency) : null]
        .filter(Boolean)
        .join(' · ')}
      value={isService ? null : formatQuantity(stock)}
      valueColor={p.isLowStock ? c.orange : stock <= 0 ? c.red : c.label}
      detail={isService ? null : p.isLowStock ? t('products.lowStock') : unitLabel(p.unitOfMeasure, t)}
      onPress={() => router.push(`/products/${p.id}`)}
    />
  );
}
