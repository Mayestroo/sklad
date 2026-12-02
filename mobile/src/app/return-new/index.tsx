import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import type { SalesReturn } from '@shared/types/sales';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import {
  defaultDefectWarehouseId,
  returnProblems,
  returnTotal,
  type ReturnableItem,
  type ReturnLineInput,
} from '@/lib/sales-return-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useInvoice, useReturnableItems, useWarehouses } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FloatingBar, FormKeyboardToolbar, IosSwitch, Loading, money, PillButton } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

interface LineState {
  qtyText: string;
  isDefective: boolean;
}

/**
 * Return from a posted sales invoice. The invoice pins the customer, the
 * warehouse and the currency; the operator only says how much of each line
 * comes back and whether it is defective.
 */
export default function NewSalesReturn() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const invoice = useInvoice(invoiceId);
  const returnable = useReturnableItems(invoiceId);
  const warehouses = useWarehouses();
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [reason, setReason] = useState('');
  const [defectChoice, setDefectChoice] = useState<string | null>(null);

  const inv = invoice.data;
  const items = (returnable.data ?? []).filter((i) => i.returnableQuantity > 0);
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive !== false);
  // Defective goods go to another warehouse than the one they were sold from.
  const defectOptions = activeWarehouses.filter((w) => w.id !== inv?.warehouseId);
  const defectWarehouseId = defectChoice ?? defaultDefectWarehouseId(defectOptions);

  const inputs: ReturnLineInput[] = items.map((i) => {
    const s = lines[i.productId];
    const text = s?.qtyText.trim() ?? '';
    return {
      productId: i.productId,
      quantity: text === '' ? 0 : (parseDecimal(text) ?? NaN),
      isDefective: s?.isDefective ?? false,
    };
  });
  const anyDefective = inputs.some((l) => l.isDefective && l.quantity > 0);
  const problems = returnProblems({ items, lines: inputs, defectWarehouseId: anyDefective ? defectWarehouseId : null });
  const total = returnTotal(items, inputs);

  const setLine = (productId: string, patch: Partial<LineState>) =>
    setLines((prev) => ({ ...prev, [productId]: { ...(prev[productId] ?? { qtyText: '', isDefective: false }), ...patch } }));

  const save = useMutation({
    mutationFn: (post: boolean) =>
      api<SalesReturn>('/sales/returns', {
        method: 'POST',
        body: {
          invoiceId: inv!.id,
          counterpartyId: inv!.counterpartyId,
          warehouseId: inv!.warehouseId,
          currency: inv!.currency,
          ...(anyDefective ? { defectWarehouseId } : {}),
          reason: reason.trim() || undefined,
          status: post ? 'POSTED' : 'DRAFT',
          items: inputs
            .filter((l) => l.quantity > 0)
            .map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              // The backend prices the line from the invoice; this is the net unit price it expects.
              unitPrice: items.find((i) => i.productId === l.productId)!.unitPrice,
              isDefective: l.isDefective,
            })),
        },
      }),
    onSuccess: (ret, post) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['sales-returns'] });
      void qc.invalidateQueries({ queryKey: ['returnable', invoiceId] });
      if (post) {
        void qc.invalidateQueries({ queryKey: ['invoice', invoiceId] });
        void qc.invalidateQueries({ queryKey: ['invoices'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['products'] });
        void qc.invalidateQueries({ queryKey: ['product'] });
        void qc.invalidateQueries({ queryKey: ['counterparties'] });
        void qc.invalidateQueries({ queryKey: ['counterparty'] });
      }
      router.back();
      router.push(`/sales/return/${ret.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = (post: boolean) => {
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`returns.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (post) {
      showAlert(t('sales.post'), t('returns.postConfirm'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('sales.saveAndPost'), onPress: () => save.mutate(true) },
      ]);
    } else save.mutate(false);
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

  if (invoice.isPending || returnable.isPending) return <>{header}<Loading /></>;
  if (invoice.isError || !inv) return <>{header}<ErrorState error={invoice.error} onRetry={() => void invoice.refetch()} /></>;
  if (returnable.isError) return <>{header}<ErrorState error={returnable.error} onRetry={() => void returnable.refetch()} /></>;

  return (
    <View style={{ flex: 1 }}>
      {header}
      <GroupedScreen contentContainerStyle={{ paddingBottom: 200 }} bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Section>
          <Row title={t('returns.invoice')} value={inv.invoiceNumber} />
          <Row title={t('sales.customer')} value={inv.counterparty?.name ?? '—'} />
          <Row title={t('sales.warehouse')} value={localized(inv.warehouse?.name, locale) || '—'} />
        </Section>

        <Section title={t('sales.items')} footer={items.length ? t('returns.itemsHint') : undefined}>
          {items.length === 0 ? <Row title={t('returns.nothingToReturn')} /> : null}
          {items.map((it) => (
            <LineEditor
              key={it.productId}
              item={it}
              state={lines[it.productId]}
              currency={inv.currency}
              onChange={(patch) => setLine(it.productId, patch)}
            />
          ))}
        </Section>

        {anyDefective ? (
          <Section title={t('returns.defectWarehouse')} footer={defectOptions.length === 0 ? t('returns.noDefectWarehouse') : undefined}>
            {defectOptions.map((w) => (
              <Row
                key={w.id}
                title={localized(w.name, locale)}
                selected={defectWarehouseId === w.id}
                onPress={() => setDefectChoice(w.id)}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t('returns.reason')}>
          <TextInput
            selectionColor={c.tint}
            value={reason}
            onChangeText={setReason}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('returns.reason')}
          />
        </Section>
      </GroupedScreen>

      <FloatingBar>
        <View style={styles.totalRow}>
          <Text style={[type.subhead, { color: c.secondaryLabel }]}>{t('returns.total')}</Text>
          <Text style={[type.title3, { color: c.label, fontVariant: ['tabular-nums'] }]}>
            {problems.includes('badQuantity') ? '—' : money(total, inv.currency)}
          </Text>
        </View>
        <View style={styles.buttons}>
          <View style={{ flex: 1 }}>
            <PillButton large label={t('sales.saveDraft')} onPress={() => submit(false)} disabled={save.isPending} />
          </View>
          {can('sales:edit') ? (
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

function LineEditor({
  item,
  state,
  currency,
  onChange,
}: {
  item: ReturnableItem;
  state: LineState | undefined;
  currency: string;
  onChange: (patch: Partial<LineState>) => void;
}) {
  const c = useColors();
  const { t, locale } = useSession();
  const name = localized(item.productName, locale) || item.sku || '—';
  const unit = item.unit ? unitLabel(item.unit, t) : '';
  const qty = parseDecimal(state?.qtyText ?? '');
  const over = qty !== null && qty > item.returnableQuantity + 0.0001;
  return (
    <View style={styles.line}>
      <Text style={[type.body, { color: c.label }]} numberOfLines={2}>
        {name}
      </Text>
      <Text style={[type.footnote, { color: c.secondaryLabel }]}>
        {t('returns.canReturn', { qty: `${formatQuantity(item.returnableQuantity)} ${unit}`.trim() })} · {money(item.unitTotalPrice, currency)}
      </Text>
      <View style={styles.lineInputs}>
        <TextInput
          selectionColor={c.tint}
          value={state?.qtyText ?? ''}
          onChangeText={(v) => onChange({ qtyText: v })}
          keyboardType="decimal-pad"
          selectTextOnFocus
          placeholder="0"
          placeholderTextColor={c.tertiaryLabel as string}
          style={[type.body, styles.lineInput, { color: c.label, backgroundColor: c.fill }, over && { borderColor: c.red, borderWidth: 1 }]}
          accessibilityLabel={`${t('sales.qty')}: ${name}`}
        />
        <Pressable
          onPress={() => onChange({ qtyText: String(item.returnableQuantity) })}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${t('returns.all')}: ${name}`}
        >
          <Text style={[type.subhead, { color: c.tint }]}>{t('returns.all')}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{t('returns.defective')}</Text>
        <IosSwitch
          value={state?.isDefective ?? false}
          onValueChange={(v) => onChange({ isDefective: v })}
          accessibilityLabel={`${t('returns.defective')}: ${name}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 8 },
  buttons: { flexDirection: 'row', gap: 10 },
  line: { padding: 14, gap: 6 },
  lineInputs: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  lineInput: { width: 96, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, fontVariant: ['tabular-nums'] },
});
