import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { isOrderEditable, orderActions, orderRequest, type OrderActionKey } from '@/lib/order-workflow';
import { errorText, useSession } from '@/lib/session';
import { orderStatusLabel } from '@/i18n/order-status';
import { keys, useOrder, type SalesOrder } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons, type IconName } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

const ACTION_ICON: Record<OrderActionKey, IconName> = {
  submit: icons.send,
  approve: icons.checkCircle,
  reject: icons.xCircle,
  sendToProduction: icons.factory,
  accept: icons.checkCircle,
  process: icons.packageCheck,
  readyForShipment: icons.checkCircle,
  dispatch: icons.truck,
  complete: icons.checkCircle,
  cancel: icons.xCircle,
};

/**
 * Sales order card with the same workflow buttons as the web order form.
 * Dispatch opens a sheet where the operator ships all or part of the
 * remainder. Before approval, Edit opens the order in the new-order sheet
 * (lines, header, delivery date).
 */
export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = useOrder(id);
  const o = q.data;

  const action = useMutation({
    mutationFn: (key: OrderActionKey) => {
      const req = orderRequest(key, o?.warehouseId);
      return api<SalesOrder>(`/sales/orders/${encodeURIComponent(id)}/${req.path}`, {
        method: req.method,
        body: req.body,
      });
    },
    onSuccess: (updated, key) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (updated?.id) qc.setQueryData(keys.order(id), updated);
      void qc.invalidateQueries({ queryKey: keys.order(id) });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (key === 'dispatch') {
        // Shipping moves stock and creates the sale and the customer's debt.
        void qc.invalidateQueries({ queryKey: ['products'] });
        void qc.invalidateQueries({ queryKey: ['invoices'] });
        void qc.invalidateQueries({ queryKey: ['counterparties'] });
      }
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !o) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const due = Number(o.totalAmount) - Number(o.paidAmount);
  const actions = orderActions(o.status).filter((a) => can(a.permission));
  const warehouseName = localized(o.warehouse?.name, locale);

  const confirm = (key: OrderActionKey, destructive: boolean) => {
    if (key === 'dispatch' && !o.warehouseId) {
      showAlert(t('common.error'), t('sales.order.noWarehouse'));
      return;
    }
    if (key === 'dispatch') {
      router.push({ pathname: '/order-dispatch', params: { orderId: o.id } });
      return;
    }
    const label = t(`sales.order.action.${key}` as const);
    const message = t(`sales.order.confirm.${key}` as const);
    showAlert(label, message, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: () => action.mutate(key) },
    ]);
  };

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: o.orderNumber,
          headerRight:
            isOrderEditable(o.status) && can('sales:create')
              ? () => (
                  <Pressable
                    onPress={() => router.push({ pathname: '/sale-new', params: { kind: 'order', orderId: o.id } })}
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
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{o.counterparty?.name}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(o.totalAmount, o.currency)}
        </Text>
        <StatusPill
          label={orderStatusLabel(o.status, locale)}
          color={o.status === 'CANCELLED' ? c.red : o.status === 'COMPLETED' ? c.green : c.purple}
        />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(o.orderDate)} />
        {o.deliveryDate ? <Row title={t('sales.order.delivery')} value={formatDate(o.deliveryDate)} /> : null}
        <Row
          title={t('sales.customer')}
          value={o.counterparty?.name ?? '—'}
          onPress={o.counterparty ? () => router.push(`/more/counterparty/${o.counterparty!.id}`) : undefined}
        />
        <Row title={t('sales.warehouse')} value={warehouseName || '—'} />
      </Section>

      <Section title={t('sales.items')}>
        {(o.items ?? []).length === 0 ? <Row title={t('sales.noItems')} /> : null}
        {(o.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={`${formatQuantity(it.quantity)} × ${money(it.unitPrice, o.currency)}${
              Number(it.shippedQty ?? 0) > 0 ? ` · ${t('sales.order.shipped')}: ${formatQuantity(it.shippedQty ?? 0)}` : ''
            }`}
            value={money(it.totalAmount ?? it.totalPrice ?? Number(it.quantity) * Number(it.unitPrice), o.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      <Section>
        <Row title={t('sales.total')} value={money(o.totalAmount, o.currency)} valueColor={c.label} />
        <Row title={t('sales.paid')} value={money(o.paidAmount, o.currency)} valueColor={c.green} />
        {due > 0.005 ? <Row title={t('sales.due')} value={money(due, o.currency)} valueColor={c.red} /> : null}
      </Section>

      {o.comment ? (
        <Section title={t('common.comment')}>
          <Row title={o.comment} />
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
              icon={a.destructive ? undefined : ACTION_ICON[a.key]}
              label={t(`sales.order.action.${a.key}` as const)}
              loading={action.isPending && action.variables === a.key}
              disabled={action.isPending && action.variables !== a.key}
              onPress={() => confirm(a.key, !!a.destructive)}
            />
          ))}
        </View>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
  actions: { marginHorizontal: 16, marginTop: 28, gap: 12 },
});
