import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { usePurchases } from '@/features/queries';
import { PurchaseRow } from '@/features/purchase-rows';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Status = 'ALL' | 'DRAFT' | 'POSTED';

export default function Purchases() {
  const c = useColors();
  const { t, can } = useSession();
  const params = useLocalSearchParams<{ counterpartyId?: string }>();
  const [status, setStatus] = useState<Status>('ALL');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = usePurchases(q, status, params.counterpartyId ?? '');
  const canCreate = can('inventory:create');

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('purchases.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: canCreate
            ? () => (
                <Pressable
                  onPress={() => router.push('/purchase-new')}
                  accessibilityRole="button"
                  accessibilityLabel={t('purchases.new')}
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
        data={list.data ?? []}
        keyExtractor={(r) => r.id}
        header={
          <View style={styles.header}>
            <Segmented
              options={[
                { value: 'ALL', label: t('common.all') },
                { value: 'DRAFT', label: t('sales.status.DRAFT') },
                { value: 'POSTED', label: t('sales.status.POSTED') },
              ]}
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
            <EmptyState
              icon={icons.truck}
              title={t('common.empty')}
              action={canCreate ? { label: t('purchases.new'), onPress: () => router.push('/purchase-new') } : undefined}
            />
          )
        }
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        renderItem={(r) => <PurchaseRow r={r} onPress={() => router.push(`/more/purchase/${r.id}`)} />}
      />
    </>
  );
}

const styles = StyleSheet.create({
  header: { marginHorizontal: 16, marginTop: 8 },
});
