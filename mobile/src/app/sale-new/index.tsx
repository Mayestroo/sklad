import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import type { SalesInvoice } from '@shared/types/sales';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { draftProblems, draftTotals, lineAmounts, parseDecimal, type DraftProblem } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useOrder, useWarehouses, type SalesOrder } from '@/features/queries';
import { orderToEdit, repriceDraft } from '@/features/sale-actions';
import { CURRENCIES, PAYMENT_CONDITIONS, saleDraft, toDraftLines, useSaleDraft, type SaleLine } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { EmptyState, ErrorState, FieldRow, FloatingBar, FormKeyboardToolbar, Loading, money, PillButton } from '@/ui/Bits';
import { DateField } from '@/ui/DateField';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';
import { requiresExchangeRate } from '@shared/constants/currency';

export default function NewSale() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const d = useSaleDraft();
  // `kind=order` creates a sales order from the same form (no posting; the order workflow takes over).
  // `orderId` edits that order (lines, header, delivery date) with the same form.
  const { kind, orderId } = useLocalSearchParams<{ kind?: 'order'; orderId?: string }>();
  const isEdit = !!orderId;
  const isOrder = kind === 'order' || isEdit;
  const warehouses = useWarehouses();
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive !== false);
  const editing = useOrder(orderId ?? '', isEdit);

  // A fresh sheet starts from a clean draft; an edit starts from the saved order.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (!isEdit) {
      started.current = true;
      saleDraft.reset(isOrder ? 'order' : 'invoice');
      return;
    }
    if (!editing.data) return;
    started.current = true;
    const draft = orderToEdit(editing.data, locale);
    if (draft) saleDraft.loadOrder(draft);
  }, [isOrder, isEdit, editing.data, locale]);
  const unsupported = isEdit && !!editing.data && orderToEdit(editing.data, locale) === null;
  const loaded = !isEdit || d.orderId === orderId;

  // One warehouse: nothing to choose.
  useEffect(() => {
    if (!d.warehouseId && activeWarehouses.length === 1) saleDraft.setWarehouse(activeWarehouses[0].id);
  }, [d.warehouseId, activeWarehouses]);

  const lines = toDraftLines(d.lines);
  const rate = parseDecimal(d.rateText);
  const percent = parseDecimal(d.percentText);
  const problems: (DraftProblem | 'badPercent')[] = draftProblems({
    counterpartyId: d.counterparty?.id ?? null,
    warehouseId: d.warehouseId,
    currency: d.currency,
    exchangeRate: rate,
    lines,
  });
  if (isOrder && d.paymentCondition === 'PARTIAL' && !(percent !== null && percent >= 1 && percent <= 100)) {
    problems.push('badPercent');
  }
  const totals = problems.some((p) => p === 'badQuantity' || p === 'badPrice' || p === 'badDiscount')
    ? null
    : draftTotals(lines);

  const items = () =>
    d.lines.map((l, i) => ({
      productId: l.productId,
      quantity: lines[i].quantity,
      unitPrice: lines[i].unitPrice,
      discount: lines[i].discount,
      vatRate: l.vatRate,
    }));

  const saveOrder = useMutation({
    mutationFn: () => {
      const header = {
        counterpartyId: d.counterparty!.id,
        warehouseId: d.warehouseId!,
        currency: d.currency,
        ...(d.currency && requiresExchangeRate(d.currency) ? { exchangeRate: rate! } : {}),
        paymentCondition: d.paymentCondition,
        ...(d.paymentCondition === 'PARTIAL' ? { requiredPaymentPercent: percent! } : {}),
        items: items(),
      };
      if (d.orderId) {
        // An edit sends the comment and date even when emptied, so they are cleared.
        return api<SalesOrder>(`/sales/orders/${encodeURIComponent(d.orderId)}`, {
          method: 'PATCH',
          body: { ...header, comment: d.comment.trim(), deliveryDate: d.deliveryDate },
        });
      }
      return api<SalesOrder>('/sales/orders', {
        method: 'POST',
        body: {
          ...header,
          comment: d.comment.trim() || undefined,
          ...(d.deliveryDate ? { deliveryDate: d.deliveryDate } : {}),
        },
      });
    },
    onSuccess: (order) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      const wasEdit = !!d.orderId;
      saleDraft.reset();
      if (wasEdit) {
        // The PATCH response has no product names; the card reloads the full order.
        void qc.invalidateQueries({ queryKey: keys.order(order.id) });
        router.back();
        return;
      }
      router.dismissAll();
      router.push(`/sales/order/${order.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const save = useMutation({
    mutationFn: (post: boolean) =>
      api<SalesInvoice>('/sales/invoices', {
        method: 'POST',
        body: {
          counterpartyId: d.counterparty!.id,
          warehouseId: d.warehouseId!,
          currency: d.currency,
          ...(d.currency && requiresExchangeRate(d.currency) ? { exchangeRate: rate! } : {}),
          comment: d.comment.trim() || undefined,
          postImmediately: post,
          items: items(),
        },
      }),
    onSuccess: (inv, post) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (post) {
        void qc.invalidateQueries({ queryKey: ['products'] });
        void qc.invalidateQueries({ queryKey: ['counterparties'] });
      }
      saleDraft.reset();
      router.dismissAll();
      router.push(`/sales/invoice/${inv.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const busy = save.isPending || saveOrder.isPending;

  const submit = (post: boolean) => {
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`sales.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (isOrder) {
      saveOrder.mutate();
      return;
    }
    if (post) {
      showAlert(t('sales.post'), t('sales.postConfirm'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('sales.saveAndPost'), onPress: () => save.mutate(true) },
      ]);
    } else save.mutate(false);
  };

  const close = () => {
    saleDraft.reset();
    router.back();
  };

  const title = isEdit ? t('orders.edit') : isOrder ? t('orders.new') : t('sales.new');
  if (!loaded || unsupported) {
    return (
      <View style={{ flex: 1 }}>
        <Stack.Screen options={{ title }} />
        {editing.isError ? (
          <ErrorState error={editing.error} onRetry={() => void editing.refetch()} />
        ) : unsupported ? (
          <EmptyState icon={icons.warning} title={t('common.error')} message={t('orders.editUnsupported')} />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title,
          headerLeft: () => (
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
              <Text style={[type.body, { color: c.tint }]}>{t('common.cancel')}</Text>
            </Pressable>
          ),
        }}
      />
      <GroupedScreen contentContainerStyle={{ paddingBottom: 200 }} bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Section>
          <Row
            icon={icons.person}
            iconColor={c.indigo}
            title={t('sales.customer')}
            value={d.counterparty?.name ?? t('common.select')}
            valueColor={d.counterparty ? c.label : c.tint}
            onPress={() => router.push('/sale-new/pick-customer')}
          />
        </Section>

        {activeWarehouses.length > 1 ? (
          <Section title={t('sales.warehouse')}>
            {activeWarehouses.map((w) => (
              <Row
                key={w.id}
                title={localized(w.name, locale)}
                selected={d.warehouseId === w.id}
                onPress={() => saleDraft.setWarehouse(w.id)}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t('sales.currency')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={CURRENCIES.map((cur) => ({ value: cur, label: cur }))}
              value={d.currency}
              onChange={(cur) => {
                saleDraft.setCurrency(cur);
                void repriceDraft();
              }}
            />
          </View>
          {d.currency && requiresExchangeRate(d.currency) ? (
            <FieldRow
              label={t('sales.rate', { currency: d.currency ?? '' })}
              value={d.rateText}
              onChangeText={saleDraft.setRate}
              onEndEditing={() => void repriceDraft()}
              keyboardType="decimal-pad"
              placeholder="12 800"
            />
          ) : null}
        </Section>

        {isOrder ? (
          <Section title={t('orders.paymentCondition')}>
            <View style={{ padding: 10 }}>
              <Segmented
                options={PAYMENT_CONDITIONS.map((pc) => ({ value: pc, label: t(`orders.pc.${pc}` as const) }))}
                value={d.paymentCondition}
                onChange={saleDraft.setPaymentCondition}
              />
            </View>
            {d.paymentCondition === 'PARTIAL' ? (
              <FieldRow
                label={t('orders.prepayPercent')}
                value={d.percentText}
                onChangeText={saleDraft.setPercent}
                keyboardType="decimal-pad"
                placeholder="50"
              />
            ) : null}
          </Section>
        ) : null}

        {isOrder ? (
          <Section>
            <DateField
              label={t('sales.order.delivery')}
              value={d.deliveryDate}
              onChange={saleDraft.setDeliveryDate}
              locale={locale}
              placeholder={t('orders.delivery.none')}
              clearLabel={t('orders.delivery.clear')}
            />
          </Section>
        ) : null}

        <Section title={t('sales.items')}>
          {d.lines.map((l, i) => (
            <LineEditor key={l.key} line={l} currency={d.currency ?? ''} total={Number.isFinite(lines[i].unitPrice) && lines[i].quantity > 0 ? lineAmounts(lines[i]).total : null} />
          ))}
          <Row icon={icons.plus} iconColor={c.tint} tint title={t('sales.addItem')} onPress={() => router.push('/sale-new/pick-product')} />
          {can('inventory:view') ? (
            <Row icon={icons.scan} iconColor={c.teal} tint title={t('sales.scanItem')} onPress={() => router.push({ pathname: '/scan', params: { mode: 'sale' } })} />
          ) : null}
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.comment}
            onChangeText={saleDraft.setComment}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('common.comment')}
          />
        </Section>
      </GroupedScreen>

      <FloatingBar>
        <View style={styles.totalRow}>
          <Text style={[type.subhead, { color: c.secondaryLabel }]}>{t('sales.total')}</Text>
          <Text style={[type.title3, { color: c.label, fontVariant: ['tabular-nums'] }]}>
            {totals && d.currency ? money(totals.total, d.currency) : '—'}
          </Text>
        </View>
        <View style={styles.buttons}>
          {isOrder ? (
            <View style={{ flex: 1 }}>
              <PillButton large prominent label={isEdit ? t('orders.saveChanges') : t('orders.create')} onPress={() => submit(false)} loading={busy} />
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <PillButton large label={t('sales.saveDraft')} onPress={() => submit(false)} disabled={busy} />
            </View>
          )}
          {!isOrder && can('sales:edit') ? (
            <View style={{ flex: 1.6 }}>
              <PillButton large prominent label={t('sales.saveAndPost')} onPress={() => submit(true)} loading={save.isPending} />
            </View>
          ) : null}
        </View>
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}

function LineEditor({ line, currency, total }: { line: SaleLine; currency: string; total: number | null }) {
  const c = useColors();
  const { t } = useSession();
  const input = [type.body, styles.lineInput, { color: c.label, backgroundColor: c.fill }];
  return (
    <View style={styles.line}>
      <View style={styles.lineHead}>
        <Text style={[type.body, { color: c.label, flex: 1 }]} numberOfLines={2}>
          {line.name}
        </Text>
        <Pressable
          onPress={() => saleDraft.removeLine(line.key)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${t('sales.removeLine')}: ${line.name}`}
        >
          <Icon name={icons.trash} size={18} color={c.red} />
        </Pressable>
      </View>
      <View style={styles.lineInputs}>
        <View style={styles.lineField}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>
            {t('sales.qty')}, {unitLabel(line.unit, t)}
          </Text>
          <TextInput
            selectionColor={c.tint}
            value={line.qtyText}
            onChangeText={(v) => saleDraft.updateLine(line.key, { qtyText: v })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={input}
            accessibilityLabel={`${t('sales.qty')}: ${line.name}`}
          />
        </View>
        <View style={[styles.lineField, { flex: 1.6 }]}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>
            {t('sales.price')}, {currency}
          </Text>
          <TextInput
            selectionColor={c.tint}
            value={line.priceText}
            onChangeText={(v) => saleDraft.updateLine(line.key, { priceText: v })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            style={[...input, !line.priceText && { borderColor: c.orange, borderWidth: 1 }]}
            accessibilityLabel={`${t('sales.price')}: ${line.name}`}
          />
        </View>
        <View style={styles.lineField}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>{t('sales.lineDiscount')}</Text>
          <TextInput
            selectionColor={c.tint}
            value={line.discountText}
            onChangeText={(v) => saleDraft.updateLine(line.key, { discountText: v })}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            style={input}
            accessibilityLabel={`${t('sales.lineDiscount')}: ${line.name}`}
          />
        </View>
      </View>
      <Text style={[type.subhead, { color: c.secondaryLabel, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>
        {total === null ? '—' : money(total, currency)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 8 },
  buttons: { flexDirection: 'row', gap: 10 },
  line: { padding: 14, gap: 10 },
  lineHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  lineInputs: { flexDirection: 'row', gap: 8 },
  lineField: { flex: 1, gap: 4 },
  lineInput: { borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, fontVariant: ['tabular-nums'] },
});
