import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { DealRow, useStageColor } from '@/features/deal-rows';
import { DEAL_STAGES, useDeals, useDealSummary, type DealStage } from '@/features/queries';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row, Section } from '@/ui/List';
import { useColors } from '@/ui/theme';

/**
 * CRM deals. Without `stage`: the pipeline (count and amounts per currency
 * for each stage, ADR 0023) and the newest deals; with it, that stage only.
 */
export default function Deals() {
  const c = useColors();
  const { t, can } = useSession();
  const color = useStageColor();
  const { stage: stageParam } = useLocalSearchParams<{ stage?: DealStage }>();
  const stage = stageParam && (DEAL_STAGES as readonly string[]).includes(stageParam) ? stageParam : '';
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useDeals(stage, q);
  const summary = useDealSummary();

  const pipeline =
    !stage && !q ? (
      <Section title={t('crm.pipeline')}>
        {(summary.data ?? []).map((s) => (
          <Row
            key={s.stage}
            icon={icons.chart}
            iconColor={color(s.stage)}
            title={t(`crm.stage.${s.stage}` as const)}
            subtitle={s.totals.map((x) => money(x.amount, x.currency)).join(' · ') || null}
            value={String(s.count)}
            onPress={() => router.push({ pathname: '/more/deals', params: { stage: s.stage } })}
          />
        ))}
      </Section>
    ) : null;

  return (
    <>
      <Stack.Screen
        options={{
          title: stage ? t(`crm.stage.${stage}` as const) : t('crm.title'),
          headerSearchBarOptions: {
            placeholder: t('crm.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('sales:create')
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/deal-form', params: stage ? { stage } : {} })}
                  accessibilityRole="button"
                  accessibilityLabel={t('crm.new')}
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
        onRefresh={() => {
          void list.refetch();
          void summary.refetch();
        }}
        header={pipeline ? <View>{pipeline}</View> : null}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.chart} title={t('crm.empty')} />
          )
        }
        renderItem={(d) => <DealRow deal={d} onPress={() => router.push(`/more/deal/${d.id}`)} />}
      />
    </>
  );
}
