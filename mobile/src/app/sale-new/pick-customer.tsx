import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { newCounterpartyHeader } from '@/features/add-new';
import { useCreatedPick } from '@/features/created-pick';
import { useCounterparties } from '@/features/queries';
import { CounterpartyRow } from '@/features/rows';
import { repriceDraft } from '@/features/sale-actions';
import { saleDraft, useSaleDraft } from '@/features/sale-draft';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';

const SCOPE = 'sale-new:customer';

export default function PickCustomer() {
  const { t, can } = useSession();
  const d = useSaleDraft();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useCounterparties(q, 'all');
  // Sales go to customers; pure suppliers are left out.
  const customers = (list.data ?? []).filter((cp) => cp.type !== 'SUPPLIER');
  const pick = (cp: { id: string; name: string }) => {
    saleDraft.setCustomer({ id: cp.id, name: cp.name });
    // Customer price lists may change the prices already on the sale.
    void repriceDraft();
    router.back();
  };
  useCreatedPick(SCOPE, pick);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('cp.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
          ...newCounterpartyHeader(can, t('cpForm.newCustomer'), SCOPE, 'CUSTOMER'),
        }}
      />
      <GroupedList
        data={customers}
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
            selected={d.counterparty?.id === cp.id}
            onPress={() => pick(cp)}
          />
        )}
      />
    </>
  );
}
