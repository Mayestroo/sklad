import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { isPurchasable } from '@/lib/purchase-draft-math';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { unitLabel } from '@/i18n/units';
import type { Product } from '@shared/types/inventory';
import { HeaderAddButton } from '@/features/add-new';
import { useCreatedPick } from '@/features/created-pick';
import { useProducts } from '@/features/queries';
import { purchaseDraft, usePurchaseDraft } from '@/features/purchase-draft';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

const SCOPE = 'purchase-new:product';

export default function PickPurchaseProduct() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const d = usePurchaseDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useProducts(q);
  const inDraft = new Set(d.lines.map((l) => l.productId));
  const pick = (p: Product) => {
    purchaseDraft.addProduct(p, locale);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };
  // A product typed in with the "+" goes straight onto the receipt.
  useCreatedPick<Product>(SCOPE, (p) => {
    if (isPurchasable(p)) pick(p);
  });
  const products = (list.data ?? []).filter((p) => p.isActive !== false && isPurchasable(p));

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('products.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
          headerRight: can('inventory:create')
            ? () => (
                <HeaderAddButton
                  label={t('productNew.title')}
                  onPress={() => router.push({ pathname: '/product-new', params: { scope: SCOPE } })}
                />
              )
            : undefined,
        }}
      />
      <GroupedList
        data={products}
        keyExtractor={(p) => p.id}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.box} title={t('common.empty')} />
          )
        }
        renderItem={(p) => (
          <Row
            icon={icons.box}
            iconColor={c.blue}
            title={localized(p.name, locale)}
            subtitle={[p.sku, Number(p.costPrice) > 0 && p.costPriceCurrency ? `${t('purchases.cost')}: ${money(p.costPrice, p.costPriceCurrency)}` : null]
              .filter(Boolean)
              .join(' · ')}
            value={`${formatQuantity(p.totalStock ?? 0)} ${unitLabel(p.unitOfMeasure, t)}`}
            selected={inDraft.has(p.id)}
            onPress={() => pick(p)}
          />
        )}
      />
    </>
  );
}
