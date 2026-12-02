import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { unitLabel } from '@/i18n/units';
import { useProducts } from '@/features/queries';
import { addProductToDraft } from '@/features/sale-actions';
import { useSaleDraft } from '@/features/sale-draft';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

export default function PickProduct() {
  const c = useColors();
  const { t, locale } = useSession();
  const d = useSaleDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useProducts(q);
  const [adding, setAdding] = useState<string | null>(null);
  const inDraft = new Set(d.lines.map((l) => l.productId));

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
            <EmptyState icon={icons.box} title={t('common.empty')} />
          )
        }
        renderItem={(p) => {
          const stock = p.totalStock ?? 0;
          const service = p.type === 'SERVICE';
          return (
            <Row
              icon={icons.box}
              iconColor={!service && stock <= 0 ? c.gray : c.blue}
              title={localized(p.name, locale)}
              subtitle={[p.sku, p.salePrice && p.salePriceCurrency ? money(p.salePrice, p.salePriceCurrency) : null].filter(Boolean).join(' · ')}
              value={service ? null : `${formatQuantity(stock)} ${unitLabel(p.unitOfMeasure, t)}`}
              valueColor={!service && stock <= 0 ? c.red : undefined}
              selected={inDraft.has(p.id)}
              onPress={async () => {
                if (adding) return;
                setAdding(p.id);
                await addProductToDraft(p, locale);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setAdding(null);
                router.back();
              }}
            />
          );
        }}
      />
    </>
  );
}
