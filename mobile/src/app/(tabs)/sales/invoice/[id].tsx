import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import { keys, useInvoice } from '@/features/queries';
import { invoiceStatusColor } from '@/features/rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

export default function InvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = useInvoice(id);
  const inv = q.data;

  const action = useMutation({
    mutationFn: (kind: 'post' | 'unpost') =>
      api(`/sales/invoices/${encodeURIComponent(id)}/${kind}`, { method: 'POST' }),
    onSuccess: (_d, kind) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: keys.invoice(id) });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      if (kind === 'post') showAlert(t('sales.posted'));
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !inv) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const confirm = (kind: 'post' | 'unpost') =>
    showAlert(
      kind === 'post' ? t('sales.post') : t('sales.unpost'),
      kind === 'post' ? t('sales.postConfirm') : t('sales.unpostConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: kind === 'post' ? t('sales.post') : t('sales.unpost'),
          style: kind === 'unpost' ? 'destructive' : 'default',
          onPress: () => action.mutate(kind),
        },
      ],
    );

  const due = Number(inv.totalAmount) - Number(inv.paidAmount);
  const statusLabel =
    inv.status === 'POSTED' ? t(`sales.pay.${inv.paymentStatus}` as const) : t(`sales.status.${inv.status}` as const);

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: inv.invoiceNumber }} />

      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{inv.counterparty?.name}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(inv.totalAmount, inv.currency)}
        </Text>
        <StatusPill label={statusLabel} color={invoiceStatusColor(inv, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(inv.invoiceDate)} />
        <Row
          title={t('sales.customer')}
          value={inv.counterparty?.name ?? '—'}
          onPress={inv.counterparty ? () => router.push(`/more/counterparty/${inv.counterpartyId}`) : undefined}
        />
        <Row title={t('sales.warehouse')} value={localized(inv.warehouse?.name, locale) || '—'} />
        {inv.currency !== LEDGER_CURRENCY ? (
          <Row title={t('sales.currency')} value={`1 ${inv.currency} = ${formatQuantity(inv.exchangeRate)} UZS`} />
        ) : null}
        {inv.returnStatus && inv.returnStatus !== 'NONE' ? (
          <Row title={t('purchases.returns')} value={t(`purchases.return.${inv.returnStatus}` as const)} valueColor={c.orange} />
        ) : null}
      </Section>

      <Section title={t('sales.items')}>
        {(inv.items ?? []).length === 0 ? <Row title={t('sales.noItems')} /> : null}
        {(inv.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={`${formatQuantity(it.quantity)} × ${money(it.unitPrice, inv.currency)}${Number(it.discount) > 0 ? ` · −${formatQuantity(it.discount)}%` : ''}`}
            value={money(it.totalPrice, inv.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      <Section>
        <Row title={t('sales.subtotal')} value={money(inv.subtotalAmount, inv.currency)} />
        {Number(inv.discountAmount) > 0 ? <Row title={t('sales.discount')} value={`−${money(inv.discountAmount, inv.currency)}`} /> : null}
        {Number(inv.vatAmount) > 0 ? <Row title={t('sales.vat')} value={money(inv.vatAmount, inv.currency)} /> : null}
        <Row title={t('sales.total')} value={money(inv.totalAmount, inv.currency)} valueColor={c.label} />
        {inv.status === 'POSTED' ? <Row title={t('sales.paid')} value={money(inv.paidAmount, inv.currency)} valueColor={c.green} /> : null}
        {inv.status === 'POSTED' && due > 0.005 ? (
          <Row title={t('sales.due')} value={money(due, inv.currency)} valueColor={c.red} />
        ) : null}
        {inv.status === 'POSTED' && can('analytics:view') ? (
          <Row title={t('sales.profit')} value={money(inv.grossProfit, LEDGER_CURRENCY)} />
        ) : null}
      </Section>

      {inv.comment ? (
        <Section title={t('common.comment')}>
          <Row title={inv.comment} />
        </Section>
      ) : null}

      <View style={styles.actions}>
        {inv.status === 'POSTED' && due > 0.005 && can('finance:create') ? (
          <PillButton
            large
            prominent
            icon={icons.banknote}
            label={t('cp.receivePayment')}
            onPress={() =>
              router.push({
                pathname: '/payment-new',
                params: { counterpartyId: inv.counterpartyId, currency: inv.currency, direction: 'INCOME' },
              })
            }
          />
        ) : null}
        {inv.status === 'DRAFT' && can('sales:edit') ? (
          <PillButton large prominent icon={icons.checkCircle} label={t('sales.post')} loading={action.isPending} onPress={() => confirm('post')} />
        ) : null}
        {inv.status === 'POSTED' && inv.returnStatus !== 'FULLY_RETURNED' && can('sales:create') ? (
          <PillButton
            large
            icon={icons.packageCheck}
            label={t('returns.new')}
            onPress={() => router.push({ pathname: '/return-new', params: { invoiceId: inv.id } })}
          />
        ) : null}
        {inv.status === 'POSTED' && can('sales:edit') ? (
          <PillButton large destructive label={t('sales.unpost')} loading={action.isPending} onPress={() => confirm('unpost')} />
        ) : null}
      </View>
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 28, gap: 12 },
});
