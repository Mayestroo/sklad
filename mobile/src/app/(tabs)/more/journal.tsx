import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { JOURNAL_SOURCE_GROUP_KEYS } from '@shared/types/accounting';
import { formatYmd } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useJournal } from '@/features/queries';
import { EntryRow } from '@/features/report-rows';
import { EmptyState, ErrorState, Loading, PillButton } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Spinner } from '@/ui/Spinner';
import { Text } from '@/ui/Text';
import { type, useColors } from '@/ui/theme';

const GROUPS = ['', ...JOURNAL_SOURCE_GROUP_KEYS] as const;

/**
 * Movements (journal entries), newest first, page by page. Opened from a
 * card or report line it is narrowed to those accounts and that period.
 */
export default function Journal() {
  const c = useColors();
  const { t } = useSession();
  const params = useLocalSearchParams<{ accountCode?: string; from?: string; to?: string }>();
  const [source, setSource] = useState<(typeof GROUPS)[number]>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useJournal({
    source,
    q,
    accountCode: params.accountCode ?? '',
    from: params.from ?? '',
    to: params.to ?? '',
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  const scope = [
    params.accountCode ? t('acc.accountFilter', { code: params.accountCode }) : null,
    params.from || params.to ? t('acc.range', { from: formatYmd(params.from || null), to: formatYmd(params.to || null) }) : null,
    list.data ? t('acc.count', { shown: items.length, total }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('acc.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
        }}
      />
      <GroupedList
        data={items}
        keyExtractor={(e) => e.id}
        refreshing={list.isRefetching && !list.isFetchingNextPage}
        onRefresh={() => void list.refetch()}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListFooterComponent={list.isFetchingNextPage ? <View style={styles.more}><Spinner /></View> : undefined}
        header={
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {GROUPS.map((g) => (
                <PillButton
                  key={g || 'all'}
                  label={t(`acc.group.${g || 'all'}`)}
                  prominent={source === g}
                  onPress={() => setSource(g)}
                />
              ))}
            </ScrollView>
            {scope ? <Text style={[type.footnote, styles.scope, { color: c.secondaryLabel }]}>{scope}</Text> : null}
          </View>
        }
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.list} title={t('acc.noMovements')} />
          )
        }
        renderItem={(e) => <EntryRow entry={e} />}
      />
    </>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: 16, gap: 8, paddingTop: 8 },
  scope: { marginHorizontal: 32, marginTop: 10 },
  more: { paddingVertical: 16 },
});
