import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useServiceActs, type ServiceActType } from '@/features/queries';
import { ServiceActRow } from '@/features/service-act-rows';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Status = 'ALL' | 'DRAFT' | 'POSTED';

/** Service acts: services we provided (customer owes us) and services we received (we owe). */
export default function ServiceActs() {
  const c = useColors();
  const { t, can } = useSession();
  const [type, setType] = useState<ServiceActType>('PROVIDED');
  const [status, setStatus] = useState<Status>('ALL');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useServiceActs(type, status, q);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('acts.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('sales:create')
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/act-form', params: { type } })}
                  accessibilityRole="button"
                  accessibilityLabel={t('acts.new')}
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
        keyExtractor={(a) => a.id}
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8, gap: 8 }}>
            <Segmented
              options={[
                { value: 'PROVIDED', label: t('acts.type.PROVIDED') },
                { value: 'RECEIVED', label: t('acts.type.RECEIVED') },
              ]}
              value={type}
              onChange={setType}
            />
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
            <EmptyState icon={icons.doc} title={t('common.empty')} />
          )
        }
        renderItem={(a) => <ServiceActRow act={a} onPress={() => router.push(`/more/service-act/${a.id}`)} />}
      />
    </>
  );
}
