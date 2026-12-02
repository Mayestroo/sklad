import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/lib/session';
import { useInventoryDocs } from '@/features/queries';
import { DOC_ICON, docColor, InventoryDocRow } from '@/features/stock-rows';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Filter = 'ALL' | 'INBOUND' | 'OUTBOUND' | 'STOCKTAKING';
const KINDS = ['INBOUND', 'OUTBOUND', 'STOCKTAKING'] as const;

/**
 * Inventory documents: surplus in, write-off, stocktake. As on the web page,
 * the three tasks sit on top and the posted documents below.
 */
export default function InventoryDocs() {
  const c = useColors();
  const { t, can } = useSession();
  const [filter, setFilter] = useState<Filter>('ALL');
  const list = useInventoryDocs(filter);

  return (
    <GroupedList
      data={list.data ?? []}
      keyExtractor={(d) => d.id}
      refreshing={list.isRefetching}
      onRefresh={() => void list.refetch()}
      header={
        <View style={{ gap: 8 }}>
          {can('inventory:create') ? (
            <Section title={t('stock.newDoc')}>
              {KINDS.map((k) => (
                <Row
                  key={k}
                  icon={DOC_ICON[k]}
                  iconColor={docColor(k, c)}
                  title={t(`stock.kind.${k}` as const)}
                  subtitle={t(`stock.hint.${k}` as const)}
                  onPress={() => router.push({ pathname: '/stock-new', params: { kind: k } })}
                />
              ))}
            </Section>
          ) : null}
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <Segmented
              options={[
                { value: 'ALL', label: t('common.all') },
                ...KINDS.map((k) => ({ value: k, label: t(`stock.short.${k}` as const) })),
              ]}
              value={filter}
              onChange={setFilter}
            />
          </View>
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
      renderItem={(doc) => <InventoryDocRow doc={doc} onPress={() => router.push(`/more/inventory-doc/${doc.id}`)} />}
    />
  );
}
