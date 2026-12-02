import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { STATUS_GROUPS, type ProductionStatus, type StatusGroup } from '@/lib/production-math';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { unitLabel } from '@/i18n/units';
import { useProductionDocs } from '@/features/queries';
import { productionColor } from '@/features/production-rows';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

const GROUPS: StatusGroup[] = ['open', 'running', 'completed', 'cancelled'];

/** Production documents by step: draft → in progress → completed (and cancelled). */
export default function Production() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const [group, setGroup] = useState<StatusGroup>('open');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useProductionDocs(STATUS_GROUPS[group].join(','), q);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('production.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('production:create')
            ? () => (
                <Pressable
                  onPress={() => router.push('/production-new')}
                  accessibilityRole="button"
                  accessibilityLabel={t('production.new')}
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
        keyExtractor={(d) => d.id}
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <Segmented
              options={GROUPS.map((g) => ({ value: g, label: t(`production.group.${g}` as const) }))}
              value={group}
              onChange={setGroup}
            />
          </View>
        }
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.factory} title={t('common.empty')} />
          )
        }
        renderItem={(d) => {
          const unit = unitLabel(d.productUnit ?? d.product?.unitOfMeasure, t);
          const qty =
            d.status === 'COMPLETED' && d.producedQuantity !== null
              ? formatQuantity(d.producedQuantity)
              : formatQuantity(d.plannedQuantity);
          return (
            <Row
              icon={icons.factory}
              iconColor={productionColor(d.status, c)}
              title={localized(d.product?.name, locale) || '—'}
              subtitle={`${d.docNumber} · ${formatDate(d.docDate)} · ${localized(d.warehouse?.name, locale)}`}
              value={`${qty} ${unit}`}
              valueColor={c.label}
              detail={t(`production.status.${d.status as ProductionStatus}` as const)}
              onPress={() => router.push(`/more/production-doc/${d.id}`)}
            />
          );
        }}
      />
    </>
  );
}
