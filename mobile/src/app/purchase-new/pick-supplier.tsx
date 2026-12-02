import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useCounterparties } from '@/features/queries';
import { CounterpartyRow } from '@/features/rows';
import { purchaseDraft, usePurchaseDraft } from '@/features/purchase-draft';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';

export default function PickSupplier() {
  const { t } = useSession();
  const d = usePurchaseDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useCounterparties(q, 'all');
  // Purchases come from suppliers; pure customers are left out (same rule as the web form).
  const suppliers = (list.data ?? []).filter((cp) => cp.type === 'SUPPLIER' || cp.type === 'BOTH');

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('cp.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
        }}
      />
      <GroupedList
        data={suppliers}
        keyExtractor={(cp) => cp.id}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.people} title={t('common.empty')} />
          )
        }
        renderItem={(cp) => (
          <CounterpartyRow
            cp={cp}
            selected={d.supplier?.id === cp.id}
            onPress={() => {
              purchaseDraft.setSupplier({ id: cp.id, name: cp.name });
              router.back();
            }}
          />
        )}
      />
    </>
  );
}
