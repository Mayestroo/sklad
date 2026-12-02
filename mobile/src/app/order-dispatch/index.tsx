import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { buildDispatch, lineRemaining } from '@/lib/order-workflow';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useOrder, type SalesOrder } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FloatingBar, FormKeyboardToolbar, Loading, PillButton } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Ships an order from its warehouse, all of the remainder or only part of
 * it (POST /sales/orders/:id/dispatch with per-line quantities).
 */
export default function DispatchOrder() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const q = useOrder(orderId);
  const o = q.data;
  const open = (o?.items ?? []).filter((i) => lineRemaining(i) > 0);
  const [typed, setTyped] = useState<Record<string, string>>({});

  // Start with everything that is left; the operator lowers what is not going now.
  const prefilled = useRef(false);
  useEffect(() => {
    if (o && !prefilled.current) {
      prefilled.current = true;
      setTyped(Object.fromEntries(open.map((i) => [i.id, String(lineRemaining(i))])));
    }
  }, [o, open]);

  const parsed = Object.fromEntries(
    open.map((i) => {
      const text = (typed[i.id] ?? '').trim();
      return [i.id, text === '' ? 0 : parseDecimal(text)];
    }),
  );
  const plan = buildDispatch(open, parsed);
  const partial = plan.items.length !== open.length || plan.items.some((p) => p.quantity < lineRemaining(open.find((i) => i.id === p.orderItemId)!));

  const dispatch = useMutation({
    mutationFn: () =>
      api<SalesOrder>(`/sales/orders/${encodeURIComponent(orderId)}/dispatch`, {
        method: 'POST',
        body: { warehouseId: o!.warehouseId!, items: plan.items },
      }),
    onSuccess: (updated) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (updated?.id) qc.setQueryData(keys.order(orderId), updated);
      void qc.invalidateQueries({ queryKey: keys.order(orderId) });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      // Shipping moves stock and creates the sale and the customer's debt.
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      router.back();
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    if (!o?.warehouseId) {
      showAlert(t('common.error'), t('sales.order.noWarehouse'));
      return;
    }
    if (plan.problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), plan.problems.map((p) => `• ${t(`orders.dispatch.problem.${p}` as const)}`).join('\n'));
      return;
    }
    const label = t('sales.order.action.dispatch');
    showAlert(
      label,
      t(partial ? 'orders.dispatch.confirmPartial' : 'orders.dispatch.confirmAll', {
        warehouse: localized(o.warehouse?.name, locale) || '—',
        lines: plan.items.length,
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: label, onPress: () => dispatch.mutate() },
      ],
    );
  };

  const header = (
    <Stack.Screen
      options={{
        headerLeft: () => (
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
            <Text style={[type.body, { color: c.tint }]}>{t('common.cancel')}</Text>
          </Pressable>
        ),
      }}
    />
  );

  if (q.isPending) return <>{header}<Loading /></>;
  if (q.isError || !o) return <>{header}<ErrorState error={q.error} onRetry={() => void q.refetch()} /></>;

  return (
    <View style={{ flex: 1 }}>
      {header}
      <GroupedScreen contentContainerStyle={{ paddingBottom: 160 }} bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Section>
          <Row title={o.orderNumber} subtitle={o.counterparty?.name ?? undefined} />
          <Row title={t('sales.warehouse')} value={localized(o.warehouse?.name, locale) || '—'} />
        </Section>

        <Section title={t('sales.items')} footer={open.length ? t('orders.dispatch.hint') : undefined}>
          {open.length === 0 ? <Row title={t('orders.dispatch.nothingLeft')} /> : null}
          {open.map((it) => {
            const name = localized(it.product?.name, locale) || '—';
            const remaining = lineRemaining(it);
            const value = parsed[it.id];
            const bad = value === null || (value ?? 0) > remaining + 0.0001;
            return (
              <View key={it.id} style={styles.line}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[type.body, { color: c.label }]} numberOfLines={2}>
                    {name}
                  </Text>
                  <Text style={[type.footnote, { color: c.secondaryLabel }]}>
                    {t('orders.dispatch.left', {
                      qty: `${formatQuantity(remaining)} ${it.product ? unitLabel(it.product.unitOfMeasure, t) : ''}`.trim(),
                    })}
                  </Text>
                </View>
                <TextInput
                  selectionColor={c.tint}
                  value={typed[it.id] ?? ''}
                  onChangeText={(v) => setTyped((prev) => ({ ...prev, [it.id]: v }))}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  placeholder="0"
                  placeholderTextColor={c.tertiaryLabel as string}
                  style={[type.body, styles.input, { color: c.label, backgroundColor: c.fill }, bad && { borderColor: c.red, borderWidth: 1 }]}
                  accessibilityLabel={`${t('sales.qty')}: ${name}`}
                />
              </View>
            );
          })}
        </Section>
      </GroupedScreen>

      <FloatingBar>
        <PillButton large prominent label={t('sales.order.action.dispatch')} onPress={submit} loading={dispatch.isPending} disabled={open.length === 0} />
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  input: { width: 96, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
