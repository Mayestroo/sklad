import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { usePurchaseExpenses } from '@/features/queries';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Status = 'ALL' | 'DRAFT' | 'POSTED';

/** Additional purchase expenses (transport, customs, broker…) spread over a receipt's landed cost. */
export default function Expenses() {
  const c = useColors();
  const { t, can } = useSession();
  const [status, setStatus] = useState<Status>('ALL');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = usePurchaseExpenses(status, q);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('expenses.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('inventory:create')
            ? () => (
                <Pressable
                  onPress={() => router.push('/expense-form')}
                  accessibilityRole="button"
                  accessibilityLabel={t('expenses.new')}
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
        keyExtractor={(e) => e.id}
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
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
            <EmptyState icon={icons.truck} title={t('common.empty')} />
          )
        }
        renderItem={(e) => (
          <Row
            icon={icons.truck}
            iconColor={e.status === 'POSTED' ? c.green : e.status === 'CANCELLED' ? c.red : c.gray}
            title={`${t(`expenses.type.${e.expenseType}` as const)} · ${e.counterparty?.name ?? ''}`}
            subtitle={`${e.docNumber} · ${formatDate(e.docDate)}${e.receipt ? ` · ${e.receipt.docNumber}` : ''}`}
            value={money(e.amount, e.currency)}
            valueColor={c.label}
            detail={t(`sales.status.${e.status}` as const)}
            onPress={() => router.push(`/more/expense/${e.id}`)}
          />
        )}
      />
    </>
  );
}
