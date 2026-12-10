import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useCounterparties } from '@/features/queries';
import { CounterpartyRow } from '@/features/rows';
import { HeaderAddButton } from '@/features/add-new';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Segmented } from '@/ui/Segmented';

type Filter = 'all' | 'receivables' | 'payables';

export default function Counterparties() {
  const { t, can } = useSession();
  const params = useLocalSearchParams<{ filter?: Filter }>();
  const [filter, setFilter] = useState<Filter>(params.filter ?? 'all');
  const [seenParam, setSeenParam] = useState(params.filter);
  if (params.filter !== seenParam) {
    setSeenParam(params.filter);
    if (params.filter) setFilter(params.filter);
  }
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useCounterparties(q, filter);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('cp.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('sales:create')
            ? () => <HeaderAddButton label={t('cpForm.title')} onPress={() => router.push('/counterparty-form')} />
            : undefined,
        }}
      />
      <GroupedList
        data={list.data ?? []}
        keyExtractor={(cp) => cp.id}
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <Segmented
              options={[
                { value: 'all', label: t('cp.filter.all') },
                { value: 'receivables', label: t('cp.filter.receivables') },
                { value: 'payables', label: t('cp.filter.payables') },
              ]}
              value={filter}
              onChange={setFilter}
            />
          </View>
        }
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.people} title={t('common.empty')} />
          )
        }
        renderItem={(cp) => <CounterpartyRow cp={cp} onPress={() => router.push(`/more/counterparty/${cp.id}`)} />}
      />
    </>
  );
}
