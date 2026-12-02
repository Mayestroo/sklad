import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { isClosed, nextStage } from '@/lib/deal-math';
import { errorText, useSession } from '@/lib/session';
import { useStageColor } from '@/features/deal-rows';
import { DEAL_STAGES, keys, useDeal, type DealStage } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Deal card: move it forward (same buttons as the web board), set any stage,
 * edit or delete it.
 */
export default function DealDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, can } = useSession();
  const color = useStageColor();
  const qc = useQueryClient();
  const q = useDeal(id);
  const deal = q.data;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['deals'] });
    void qc.invalidateQueries({ queryKey: keys.deal(id) });
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showAlert(t('common.error'), errorText(e, t));
  };

  const move = useMutation({
    mutationFn: (stage: DealStage) =>
      api(`/sales/deals/${encodeURIComponent(id)}/stage`, { method: 'PATCH', body: { stage } }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      refresh();
    },
    onError: failed,
  });

  const remove = useMutation({
    mutationFn: () => api(`/sales/deals/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['deals'] });
      qc.removeQueries({ queryKey: keys.deal(id) });
      router.back();
    },
    onError: failed,
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !deal) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const canEdit = can('sales:edit');
  const next = nextStage(deal.stage);
  const stageName = (s: DealStage) => t(`crm.stage.${s}` as const);

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: canEdit
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/deal-form', params: { id: deal.id } })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.edit')}
                >
                  <Text style={[type.body, { color: c.tint }]}>{t('common.edit')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <View style={styles.hero}>
        <Text style={[type.title2, { color: c.label, textAlign: 'center' }]}>{deal.title}</Text>
        {Number(deal.amount) > 0 ? (
          <Text style={[type.title3, { color: c.secondaryLabel, fontVariant: ['tabular-nums'] }]}>
            {deal.currency ? money(deal.amount, deal.currency) : t('crm.noCurrency')}
          </Text>
        ) : null}
        <StatusPill label={stageName(deal.stage)} color={color(deal.stage)} />
      </View>

      <Section>
        <Row
          title={t('sales.customer')}
          value={deal.counterparty?.name ?? '—'}
          onPress={deal.counterparty ? () => router.push(`/more/counterparty/${deal.counterparty!.id}`) : undefined}
        />
        {deal.assignedUser ? (
          <Row title={t('crm.assigned')} value={`${deal.assignedUser.firstName} ${deal.assignedUser.lastName}`.trim()} />
        ) : null}
        <Row title={t('crm.created')} value={formatDate(deal.createdAt)} />
      </Section>

      {canEdit && !isClosed(deal.stage) ? (
        <View style={styles.actions}>
          {next ? (
            <PillButton
              large
              prominent
              icon={icons.checkCircle}
              label={t('crm.moveTo', { stage: stageName(next) })}
              loading={move.isPending && move.variables === next}
              disabled={move.isPending}
              onPress={() => move.mutate(next)}
            />
          ) : null}
          {deal.stage === 'NEGOTIATION' ? (
            <PillButton
              large
              destructive
              label={stageName('LOST')}
              loading={move.isPending && move.variables === 'LOST'}
              disabled={move.isPending}
              onPress={() => move.mutate('LOST')}
            />
          ) : null}
        </View>
      ) : null}

      {canEdit ? (
        <Section title={t('crm.setStage')}>
          {DEAL_STAGES.map((s) => (
            <Row
              key={s}
              title={stageName(s)}
              selected={deal.stage === s}
              onPress={deal.stage === s || move.isPending ? undefined : () => move.mutate(s)}
            />
          ))}
        </Section>
      ) : null}

      {can('sales:delete') ? (
        <Section>
          <Row
            destructive
            title={t('common.delete')}
            onPress={() =>
              showAlert(t('crm.deleteTitle'), t('crm.deleteConfirm', { title: deal.title }), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('common.delete'), style: 'destructive', onPress: () => remove.mutate() },
              ])
            }
          />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 24, gap: 12 },
});
