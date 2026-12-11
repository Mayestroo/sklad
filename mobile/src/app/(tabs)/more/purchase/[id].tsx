import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { receiptRemaining } from '@/lib/purchase-draft-math';
import { errorText, useSession } from '@/lib/session';
import { keys, usePurchase } from '@/features/queries';
import { purchaseStatusColor, usePurchaseStatusLabel } from '@/features/purchase-rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

type Action = 'post' | 'unpost' | 'delete';

export default function PurchaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = usePurchase(id);
  const r = q.data;
  const statusLabel = usePurchaseStatusLabel();

  const action = useMutation({
    mutationFn: (kind: Action) =>
      kind === 'delete'
        ? api(`/purchases/receipts/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/purchases/receipts/${encodeURIComponent(id)}/${kind}`, { method: 'POST' }),
    onSuccess: (_d, kind) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['purchases'] });
      if (kind === 'delete') {
        qc.removeQueries({ queryKey: keys.purchase(id) });
        router.back();
        return;
      }
      void qc.invalidateQueries({ queryKey: keys.purchase(id) });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      if (kind === 'post') showAlert(t('sales.posted'));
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
      post: { title: t('sales.post'), body: t('purchases.postConfirm'), button: t('sales.post') },
      unpost: { title: t('sales.unpost'), body: t('purchases.unpostConfirm'), button: t('sales.unpost') },
      delete: { title: t('purchases.delete'), body: t('purchases.deleteConfirm'), button: t('purchases.delete') },
    }[kind];
    showAlert(copy.title, copy.body, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: copy.button, style: kind === 'post' ? 'default' : 'destructive', onPress: () => action.mutate(kind) },
    ]);
  };

  const due = receiptRemaining(r);
  const posted = r.status === 'POSTED';
  const hasReturns = r.returnStatus && r.returnStatus !== 'NONE';

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: r.docNumber }} />

      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{r.counterparty?.name}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(r.totalAmount, r.currency)}
        </Text>
        <StatusPill label={statusLabel(r)} color={purchaseStatusColor(r, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(r.docDate)} />
        <Row
          title={t('purchases.supplier')}
          value={r.counterparty?.name ?? '—'}
          onPress={r.counterparty && can('sales:view') ? () => router.push(`/more/counterparty/${r.counterpartyId}`) : undefined}
        />
        <Row title={t('sales.warehouse')} value={localized(r.warehouse?.name, locale) || '—'} />
        {r.currency !== LEDGER_CURRENCY ? (
          <Row title={t('sales.currency')} value={`1 ${r.currency} = ${formatQuantity(r.exchangeRate)} UZS`} />
        ) : null}
        {r.contractNumber ? <Row title={t('purchases.contract')} value={r.contractNumber} /> : null}
        {r.gtdNumber ? <Row title={t('purchases.gtd')} value={r.gtdNumber} /> : null}
        {hasReturns ? <Row title={t('purchases.returns')} value={t(`purchases.return.${r.returnStatus}` as const)} valueColor={c.orange} /> : null}
      </Section>

      <Section title={t('sales.items')}>
        {(r.items ?? []).length === 0 ? <Row title={t('sales.noItems')} /> : null}
        {(r.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={[
              `${formatQuantity(it.quantity)} × ${money(it.unitPrice, r.currency)}`,
              Number(it.discount) > 0 ? `−${money(it.discount, r.currency)}` : null,
              Number(it.returnedQuantity) > 0 ? t('purchases.returnedQty', { qty: formatQuantity(it.returnedQuantity) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            value={money(it.totalPrice, r.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      <Section>
        <Row title={t('sales.subtotal')} value={money(r.subtotalAmount, r.currency)} />
        {Number(r.discountAmount) > 0 ? <Row title={t('sales.discount')} value={`−${money(r.discountAmount, r.currency)}`} /> : null}
        {Number(r.vatAmount) > 0 ? <Row title={t('sales.vat')} value={money(r.vatAmount, r.currency)} /> : null}
        <Row title={t('sales.total')} value={money(r.totalAmount, r.currency)} valueColor={c.label} />
        {Number(r.additionalExpensesTotal) > 0 ? (
          // Stored in the receipt currency and allocated into landed cost.
          <Row title={t('purchases.extraCosts')} value={money(r.additionalExpensesTotal, r.currency)} />
        ) : null}
        {posted ? <Row title={t('sales.paid')} value={money(r.paidAmount, r.currency)} valueColor={c.green} /> : null}
        {posted && due > 0.005 ? <Row title={t('purchases.due')} value={money(due, r.currency)} valueColor={c.red} /> : null}
      </Section>

      {r.comment ? (
        <Section title={t('common.comment')}>
          <Row title={r.comment} />
        </Section>
      ) : null}

      <View style={styles.actions}>
        {posted && due > 0.005 && can('inventory:edit') ? (
          <PillButton
            large
            prominent
            icon={icons.banknote}
            label={t('purchases.pay')}
            onPress={() => router.push({ pathname: '/purchase-pay', params: { receiptId: r.id } })}
          />
        ) : null}
        {r.status === 'DRAFT' && can('inventory:edit') ? (
          <PillButton large prominent icon={icons.checkCircle} label={t('sales.post')} loading={action.isPending} onPress={() => confirm('post')} />
        ) : null}
        {posted && can('inventory:edit') ? (
          <PillButton large destructive label={t('sales.unpost')} loading={action.isPending} onPress={() => confirm('unpost')} />
        ) : null}
        {r.status !== 'POSTED' && can('inventory:delete') ? (
          <PillButton large destructive icon={icons.trash} label={t('purchases.delete')} disabled={action.isPending} onPress={() => confirm('delete')} />
        ) : null}
        {r.status === 'DRAFT' ? (
          <Text style={[type.footnote, { color: c.secondaryLabel, textAlign: 'center' }]}>{t('purchases.editOnWeb')}</Text>
        ) : null}
      </View>
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 28, gap: 12 },
});
