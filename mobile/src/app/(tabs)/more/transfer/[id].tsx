import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useTransfer } from '@/features/queries';
import { transferStatusColor } from '@/features/stock-rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

type Action = 'ship' | 'receive' | 'delete';

/**
 * Stock transfer card. Ship takes the goods out of the source warehouse
 * (FIFO), receive puts them into the target; a draft can be deleted.
 * Same steps and permissions as the web board (GET /inventory/transfers/:id).
 */
export default function TransferDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = useTransfer(id);
  const tr = q.data;

  const act = useMutation({
    mutationFn: (a: Action) =>
      a === 'delete'
        ? api(`/inventory/transfers/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/inventory/transfers/${encodeURIComponent(id)}/${a}`, { method: 'POST' }),
    onSuccess: async (_res, a) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product'] });
      void qc.invalidateQueries({ queryKey: ['transfers'] });
      if (a === 'delete') {
        qc.removeQueries({ queryKey: keys.transfer(id) });
        router.back();
        return;
      }
      await qc.invalidateQueries({ queryKey: keys.transfer(id) });
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !tr) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const from = localized(tr.sourceWarehouse?.name, locale) || '—';
  const to = localized(tr.targetWarehouse?.name, locale) || '—';

  const confirm = (a: Action) => {
    const label = a === 'delete' ? t('common.delete') : t(`stock.${a}` as const);
    const message =
      a === 'ship'
        ? t('stock.confirm.ship', { from })
        : a === 'receive'
          ? t('stock.confirm.receive', { to })
          : t('stock.confirm.delete');
    showAlert(label, message, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: a === 'delete' ? 'destructive' : 'default', onPress: () => act.mutate(a) },
    ]);
  };

  const actions: { key: Action; prominent?: boolean; destructive?: boolean }[] = [];
  if (tr.status === 'DRAFT' && can('inventory:edit')) actions.push({ key: 'ship', prominent: true });
  if (tr.status === 'IN_TRANSIT' && can('inventory:edit')) actions.push({ key: 'receive', prominent: true });
  if (tr.status === 'DRAFT' && can('inventory:delete')) actions.push({ key: 'delete', destructive: true });

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: tr.transferNumber }} />
      <View style={styles.hero}>
        <Text style={[type.title2, { color: c.label, textAlign: 'center' }]}>
          {from} → {to}
        </Text>
        <StatusPill label={t(`stock.status.${tr.status}` as const)} color={transferStatusColor(tr.status, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(tr.transferDate)} />
        {tr.shippedAt ? <Row title={t('stock.shippedAt')} value={formatDate(tr.shippedAt)} /> : null}
        {tr.receivedAt ? <Row title={t('stock.receivedAt')} value={formatDate(tr.receivedAt)} /> : null}
      </Section>

      <Section title={t('sales.items')}>
        {(tr.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={it.product?.sku}
            value={`${formatQuantity(it.quantity)} ${unitLabel(it.product?.unitOfMeasure, t)}`}
            valueColor={c.label}
          />
        ))}
      </Section>

      {tr.comment ? (
        <Section title={t('common.comment')}>
          <Row title={tr.comment} />
        </Section>
      ) : null}

      {actions.length ? (
        <View style={styles.actions}>
          {actions.map((a) => (
            <PillButton
              key={a.key}
              large
              prominent={a.prominent}
              destructive={a.destructive}
              icon={a.key === 'ship' ? icons.send : a.key === 'receive' ? icons.checkCircle : undefined}
              label={a.key === 'delete' ? t('common.delete') : t(`stock.${a.key}` as const)}
              loading={act.isPending && act.variables === a.key}
              disabled={act.isPending && act.variables !== a.key}
              onPress={() => confirm(a.key)}
            />
          ))}
        </View>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 28, gap: 12 },
});
