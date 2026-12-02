import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Product } from '@shared/types/inventory';
import { api } from '@/lib/api';
import { listOf, localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { actDraft, useActDraft } from '@/features/service-act-draft';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

/**
 * Services from the catalogue (products of type SERVICE). The card's sale
 * price is copied only when it is in the act's currency (ADR 0023); otherwise
 * the operator types it.
 */
export default function PickService() {
  const c = useColors();
  const { t, locale } = useSession();
  const d = useActDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useQuery({
    queryKey: ['products', 'services', q],
    queryFn: async () =>
      listOf(await api<Product[] | { data: Product[] }>('/inventory/products', { query: { type: 'SERVICE', search: q || undefined } })),
    placeholderData: (prev) => prev,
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
        }}
      />
      <GroupedList
        data={(list.data ?? []).filter((p) => p.isActive !== false)}
        keyExtractor={(p) => p.id}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.doc} title={t('acts.noServices')} />
          )
        }
        renderItem={(p) => {
          const priceInCurrency = Number(p.salePrice) > 0 && p.salePriceCurrency === d.currency ? Number(p.salePrice) : null;
          return (
            <Row
              icon={icons.doc}
              iconColor={c.teal}
              title={localized(p.name, locale)}
              subtitle={p.sku}
              value={Number(p.salePrice) > 0 && p.salePriceCurrency ? money(p.salePrice, p.salePriceCurrency) : null}
              onPress={() => {
                actDraft.addService({
                  id: p.id,
                  name: localized(p.name, locale),
                  unit: p.unitOfMeasure,
                  price: priceInCurrency,
                  vatRate: Number(p.vatRate),
                });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                router.back();
              }}
            />
          );
        }}
      />
    </>
  );
}
