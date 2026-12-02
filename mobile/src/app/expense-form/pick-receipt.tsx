import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { usePurchases } from '@/features/queries';
import { PurchaseRow } from '@/features/purchase-rows';
import { expenseDraft } from '@/features/expense-draft';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';

/** Posted purchase receipts: an expense raises the landed cost of their goods. */
export default function PickReceipt() {
  const { t } = useSession();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = usePurchases(q, 'POSTED');

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('purchases.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
        }}
      />
      <GroupedList
        data={list.data ?? []}
        keyExtractor={(r) => r.id}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.truck} title={t('common.empty')} />
          )
        }
        renderItem={(r) => (
          <PurchaseRow
            r={r}
            onPress={() => {
              expenseDraft.set({
                receipt: { id: r.id, docNumber: r.docNumber, currency: r.currency, supplier: r.counterparty?.name ?? '' },
              });
              router.back();
            }}
          />
        )}
      />
    </>
  );
}
