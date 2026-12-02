import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useTransfers } from '@/features/queries';
import { TransferRow } from '@/features/stock-rows';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Status = 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED';

/** Stock transfers by step, like the web board: created → on the way → received. */
export default function Transfers() {
  const c = useColors();
  const { t, can } = useSession();
  const [status, setStatus] = useState<Status>('DRAFT');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useTransfers(status, q);
  const rows = list.data ?? [];

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('stock.searchTransfers'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('inventory:create')
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/stock-new', params: { kind: 'TRANSFER' } })}
                  accessibilityRole="button"
                  accessibilityLabel={t('stock.newTransfer')}
                  hitSlop={10}
                  style={{ paddingHorizontal: 6 }}
                >
                  <Icon name={icons.plus} size={22} color={c.tint} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <GroupedList
        data={rows}
        keyExtractor={(tr) => tr.id}
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <Segmented
              options={(['DRAFT', 'IN_TRANSIT', 'RECEIVED'] as const).map((s) => ({
                value: s,
                label: t(`stock.status.${s}` as const),
              }))}
              value={status}
              onChange={setStatus}
            />
          </View>
        }
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.transfer} title={t('common.empty')} message={t(`stock.statusHint.${status}` as const)} />
          )
        }
        renderItem={(tr) => <TransferRow tr={tr} onPress={() => router.push(`/more/transfer/${tr.id}`)} />}
      />
    </>
  );
}
