import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import { isStockable, stockIn } from '@/lib/stock-doc-math';
import { useDebounced } from '@/lib/useDebounced';
import { unitLabel } from '@/i18n/units';
import { useProducts } from '@/features/queries';
import { stockDraft, useStockDraft } from '@/features/stock-draft';
import { showAlert } from '@/ui/Dialog';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

type WithLevels = { stockLevels?: { warehouseId: string; quantity: number | string }[] };

/** Picks a stocked product for a transfer or an inventory document; shows its stock in the chosen warehouse. */
export default function PickStockProduct() {
  const c = useColors();
  const { t, locale } = useSession();
  const d = useStockDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useProducts(q);
  const [adding, setAdding] = useState(false);
  const inDraft = new Set(d.lines.map((l) => l.productId));
  const products = (list.data ?? []).filter((p) => p.isActive !== false && isStockable(p));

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
        renderItem={(p) => {
          const levels = (p as WithLevels).stockLevels;
          const here = d.warehouseId ? stockIn(levels, d.warehouseId) : (p.totalStock ?? 0);
          return (
            <Row
              icon={icons.box}
              iconColor={here > 0 ? c.blue : c.gray}
              title={localized(p.name, locale)}
              subtitle={p.sku}
              value={`${formatQuantity(here)} ${unitLabel(p.unitOfMeasure, t)}`}
              valueColor={here > 0 ? undefined : c.red}
              selected={inDraft.has(p.id)}
              onPress={async () => {
                if (adding) return;
                setAdding(true);
                try {
                  await stockDraft.addProduct(p, locale);
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  router.back();
                } catch (e) {
                  showAlert(t('common.error'), errorText(e, t));
                } finally {
                  setAdding(false);
                }
              }}
            />
          );
        }}
      />
    </>
  );
}
