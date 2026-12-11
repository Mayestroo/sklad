import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import type { PurchaseReceipt } from '@shared/types/purchases';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { purchaseLineAmounts, purchaseProblems, purchaseTotals } from '@/lib/purchase-draft-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useWarehouses } from '@/features/queries';
import { purchaseDraft, toPurchaseLines, usePurchaseDraft, type PurchaseLine } from '@/features/purchase-draft';
import { CURRENCIES } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { FieldRow, FloatingBar, FormKeyboardToolbar, money, PillButton } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';
import { requiresExchangeRate } from '@shared/constants/currency';

export default function NewPurchase() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const d = usePurchaseDraft();
  const warehouses = useWarehouses();
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive !== false);

  // A fresh sheet starts from a clean draft.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      purchaseDraft.reset();
    }
  }, []);

  // One warehouse: nothing to choose.
  useEffect(() => {
    if (!d.warehouseId && activeWarehouses.length === 1) purchaseDraft.setWarehouse(activeWarehouses[0].id);
  }, [d.warehouseId, activeWarehouses]);

  const lines = toPurchaseLines(d.lines);
  const rate = parseDecimal(d.rateText);
  const problems = purchaseProblems({
    counterpartyId: d.supplier?.id ?? null,
    warehouseId: d.warehouseId,
    currency: d.currency,
    exchangeRate: rate,
    lines,
  });
  const totals = problems.some((p) => p === 'badQuantity' || p === 'badPrice' || p === 'badDiscount')
    ? null
    : purchaseTotals(lines);

  const save = useMutation({
    mutationFn: (post: boolean) =>
      api<PurchaseReceipt>('/purchases/receipts', {
        method: 'POST',
        body: {
          counterpartyId: d.supplier!.id,
          warehouseId: d.warehouseId!,
          currency: d.currency,
          ...(d.currency && requiresExchangeRate(d.currency) ? { exchangeRate: rate! } : {}),
          comment: d.comment.trim() || undefined,
          postImmediately: post,
          items: d.lines.map((l, i) => ({
            productId: l.productId,
            quantity: lines[i].quantity,
            unitPrice: lines[i].unitPrice,
            discount: lines[i].discount,
            vatRate: l.vatRate,
          })),
        },
      }),
    onSuccess: (receipt, post) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['purchases'] });
      if (post) {
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['products'] });
        void qc.invalidateQueries({ queryKey: ['product'] });
        void qc.invalidateQueries({ queryKey: ['counterparties'] });
        void qc.invalidateQueries({ queryKey: ['counterparty'] });
      }
      purchaseDraft.reset();
      router.dismissAll();
      router.push(`/more/purchase/${receipt.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = (post: boolean) => {
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`purchases.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (post) {
      showAlert(t('sales.post'), t('purchases.postConfirm'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('sales.saveAndPost'), onPress: () => save.mutate(true) },
      ]);
    } else save.mutate(false);
  };

  const close = () => {
    purchaseDraft.reset();
    router.back();
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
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
            icon={icons.truck}
            iconColor={c.indigo}
            title={t('purchases.supplier')}
            value={d.supplier?.name ?? t('common.select')}
            valueColor={d.supplier ? c.label : c.tint}
            onPress={() => router.push('/purchase-new/pick-supplier')}
          />
        </Section>

        {activeWarehouses.length > 1 ? (
          <Section title={t('sales.warehouse')}>
            {activeWarehouses.map((w) => (
              <Row
                key={w.id}
                title={localized(w.name, locale)}
                selected={d.warehouseId === w.id}
                onPress={() => purchaseDraft.setWarehouse(w.id)}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t('sales.currency')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={CURRENCIES.map((cur) => ({ value: cur, label: cur }))}
              value={d.currency}
              onChange={purchaseDraft.setCurrency}
            />
          </View>
          {d.currency && requiresExchangeRate(d.currency) ? (
            <FieldRow
              label={t('sales.rate', { currency: d.currency ?? '' })}
              value={d.rateText}
              onChangeText={purchaseDraft.setRate}
              keyboardType="decimal-pad"
              placeholder="12 800"
            />
          ) : null}
        </Section>

        <Section title={t('sales.items')} footer={d.lines.length ? t('purchases.priceHint') : undefined}>
          {d.lines.map((l, i) => (
            <LineEditor
              key={l.key}
              line={l}
              currency={d.currency ?? ''}
              total={Number.isFinite(lines[i].unitPrice) && lines[i].quantity > 0 && Number.isFinite(lines[i].discount) ? purchaseLineAmounts(lines[i]).total : null}
            />
          ))}
          <Row icon={icons.plus} iconColor={c.tint} tint title={t('sales.addItem')} onPress={() => router.push('/purchase-new/pick-product')} />
          <Row icon={icons.scan} iconColor={c.teal} tint title={t('sales.scanItem')} onPress={() => router.push({ pathname: '/scan', params: { mode: 'purchase' } })} />
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.comment}
            onChangeText={purchaseDraft.setComment}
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
          <View style={{ flex: 1 }}>
            <PillButton large label={t('sales.saveDraft')} onPress={() => submit(false)} disabled={save.isPending} />
          </View>
          {can('inventory:edit') ? (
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

function LineEditor({ line, currency, total }: { line: PurchaseLine; currency: string; total: number | null }) {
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
          onPress={() => purchaseDraft.removeLine(line.key)}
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
            onChangeText={(v) => purchaseDraft.updateLine(line.key, { qtyText: v })}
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
            onChangeText={(v) => purchaseDraft.updateLine(line.key, { priceText: v, priceEdited: true })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            style={[...input, !line.priceText && { borderColor: c.orange, borderWidth: 1 }]}
            accessibilityLabel={`${t('sales.price')}: ${line.name}`}
          />
        </View>
        <View style={[styles.lineField, { flex: 1.2 }]}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>
            {t('sales.discount')}, {currency}
          </Text>
          <TextInput
            selectionColor={c.tint}
            value={line.discountText}
            onChangeText={(v) => purchaseDraft.updateLine(line.key, { discountText: v })}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            style={input}
            accessibilityLabel={`${t('sales.discount')}: ${line.name}`}
          />
        </View>
      </View>
      <Text style={[type.subhead, { color: c.secondaryLabel, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>
        {line.vatRate > 0 ? `${t('sales.vat')} ${line.vatRate}% · ` : ''}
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
