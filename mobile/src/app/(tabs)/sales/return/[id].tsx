import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import type { SalesReturn } from '@shared/types/sales';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import { keys, useSalesReturn } from '@/features/queries';
import { returnStatusColor } from '@/features/rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

type Action = 'confirm' | 'cancel' | 'delete';

/** The detail payload carries the defect warehouse and line flags the shared type leaves out. */
type ReturnDetail = Omit<SalesReturn, 'items'> & {
  defectWarehouse?: { id: string; name: { uz?: string; ru?: string } | string } | null;
  items?: (NonNullable<SalesReturn['items']>[number] & { isDefective?: boolean })[];
};

export default function SalesReturnDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = useSalesReturn(id);
  const r = q.data as ReturnDetail | undefined;

  const action = useMutation({
    mutationFn: (kind: Action) =>
      kind === 'delete'
        ? api(`/sales/returns/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/sales/returns/${encodeURIComponent(id)}/${kind}`, { method: 'POST' }),
    onSuccess: (_d, kind) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['sales-returns'] });
      if (kind === 'delete') {
        qc.removeQueries({ queryKey: keys.salesReturn(id) });
        router.back();
        return;
      }
      void qc.invalidateQueries({ queryKey: keys.salesReturn(id) });
      void qc.invalidateQueries({ queryKey: ['returnable'] });
      void qc.invalidateQueries({ queryKey: ['invoice'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      if (kind === 'confirm') showAlert(t('sales.posted'));
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !r) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const confirm = (kind: Action) => {
    const copy = {
      confirm: { title: t('sales.post'), body: t('returns.postConfirm'), button: t('sales.post') },
      cancel: {
        title: t('returns.cancel'),
        body: r.status === 'POSTED' ? t('returns.cancelPostedConfirm') : t('returns.cancelConfirm'),
        button: t('returns.cancel'),
      },
      delete: { title: t('purchases.delete'), body: t('purchases.deleteConfirm'), button: t('purchases.delete') },
    }[kind];
    showAlert(copy.title, copy.body, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: copy.button, style: kind === 'confirm' ? 'default' : 'destructive', onPress: () => action.mutate(kind) },
    ]);
  };

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: r.returnNumber }} />

      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{r.counterparty?.name}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(r.totalAmount, r.currency)}
        </Text>
        <StatusPill label={t(`returns.status.${r.status}` as const)} color={returnStatusColor(r.status, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(r.returnDate)} />
        <Row
          title={t('sales.customer')}
          value={r.counterparty?.name ?? '—'}
          onPress={r.counterparty ? () => router.push(`/more/counterparty/${r.counterpartyId}`) : undefined}
        />
        {r.invoice ? (
          <Row title={t('returns.invoice')} value={r.invoice.invoiceNumber} onPress={() => router.push(`/sales/invoice/${r.invoice!.id}`)} />
        ) : null}
        <Row title={t('sales.warehouse')} value={localized(r.warehouse?.name, locale) || '—'} />
        {r.defectWarehouse ? <Row title={t('returns.defectWarehouse')} value={localized(r.defectWarehouse.name, locale)} /> : null}
      </Section>

      <Section title={t('sales.items')}>
        {(r.items ?? []).length === 0 ? <Row title={t('sales.noItems')} /> : null}
        {(r.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={[`${formatQuantity(it.quantity)} × ${money(Number(it.totalPrice) / Number(it.quantity), r.currency)}`, it.isDefective ? t('returns.defective') : null]
              .filter(Boolean)
              .join(' · ')}
            value={money(it.totalPrice, r.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      {r.reason ? (
        <Section title={t('returns.reason')}>
          <Row title={r.reason} />
        </Section>
      ) : null}

      <View style={styles.actions}>
        {r.status === 'DRAFT' && can('sales:edit') ? (
          <PillButton large prominent icon={icons.checkCircle} label={t('sales.post')} loading={action.isPending} onPress={() => confirm('confirm')} />
        ) : null}
        {r.status !== 'CANCELLED' && can('sales:edit') ? (
          <PillButton large destructive label={t('returns.cancel')} disabled={action.isPending} onPress={() => confirm('cancel')} />
        ) : null}
        {r.status !== 'POSTED' && can('sales:delete') ? (
          <PillButton large destructive icon={icons.trash} label={t('purchases.delete')} disabled={action.isPending} onPress={() => confirm('delete')} />
        ) : null}
      </View>
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 28, gap: 12 },
});
