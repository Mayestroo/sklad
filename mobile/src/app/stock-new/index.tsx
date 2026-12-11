import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import type { InventoryDocument, StockTransfer } from '@shared/types/inventory';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import {
  needsPrice,
  stockDocProblems,
  stockDocTotal,
  stocktakeDelta,
  type StockDocKind,
  type StockDocLine,
} from '@/lib/stock-doc-math';
import { unitLabel } from '@/i18n/units';
import { useWarehouses } from '@/features/queries';
import { stockDraft, toStockLines, useStockDraft, type StockLine } from '@/features/stock-draft';
import { showAlert } from '@/ui/Dialog';
import { FloatingBar, FormKeyboardToolbar, money, PillButton } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

const KINDS: StockDocKind[] = ['TRANSFER', 'INBOUND', 'OUTBOUND', 'STOCKTAKING'];
/** Inventory costs are kept in UZS, as on the web inventory documents page. */
const COST_CURRENCY = LEDGER_CURRENCY;

/**
 * New stock transfer (`kind=TRANSFER`, created as a draft, shipped and
 * received from its card) or inventory document (`INBOUND` surplus,
 * `OUTBOUND` write-off, `STOCKTAKING` count), which is posted at once.
 */
export default function NewStockDoc() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind: StockDocKind = KINDS.includes(params.kind as StockDocKind) ? (params.kind as StockDocKind) : 'TRANSFER';
  const isTransfer = kind === 'TRANSFER';
  const d = useStockDraft();
  const warehouses = useWarehouses();
  const active = (warehouses.data ?? []).filter((w) => w.isActive !== false);

  // A fresh sheet starts from a clean draft of its kind.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      stockDraft.reset(kind);
    }
  }, [kind]);

  // One warehouse: nothing to choose (a transfer needs two anyway).
  useEffect(() => {
    if (!isTransfer && !d.warehouseId && active.length === 1) stockDraft.setWarehouse(active[0].id);
  }, [isTransfer, d.warehouseId, active]);

  const lines = toStockLines(d);
  const problems = stockDocProblems({ kind, warehouseId: d.warehouseId, targetWarehouseId: d.targetWarehouseId, lines });
  const showsPrice = kind === 'INBOUND' || kind === 'STOCKTAKING';
  const total = showsPrice ? stockDocTotal(kind, lines) : null;

  const done = (created: { transferId: string } | { docId: string }) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['product'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    stockDraft.reset();
    router.dismissAll();
    if ('transferId' in created) router.push(`/more/transfer/${created.transferId}`);
    else router.push(`/more/inventory-doc/${created.docId}`);
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showAlert(t('common.error'), errorText(e, t));
  };

  const save = useMutation({
    mutationFn: async (): Promise<{ transferId: string } | { docId: string }> => {
      const comment = d.comment.trim() || undefined;
      if (isTransfer) {
        const tr = await api<StockTransfer>('/inventory/transfers', {
          method: 'POST',
          body: {
            sourceWarehouseId: d.warehouseId!,
            targetWarehouseId: d.targetWarehouseId!,
            comment,
            items: d.lines.map((l, i) => ({ productId: l.productId, quantity: lines[i].quantity })),
          },
        });
        void qc.invalidateQueries({ queryKey: ['transfers'] });
        return { transferId: tr.id };
      }
      const doc = await api<InventoryDocument>('/inventory/documents', {
        method: 'POST',
        body: {
          warehouseId: d.warehouseId!,
          docType: kind,
          comment,
          items: d.lines.map((l, i) => ({
            productId: l.productId,
            quantity: lines[i].quantity,
            // The DTO wants a price on every line. Where it is not used (write-off:
            // FIFO cost; stocktake without surplus) the card cost or 0 is sent.
            unitPrice: Number.isFinite(lines[i].unitPrice) && lines[i].unitPrice >= 0 ? lines[i].unitPrice : 0,
          })),
        },
      });
      void qc.invalidateQueries({ queryKey: ['inventory-docs'] });
      return { docId: doc.id };
    },
    onSuccess: done,
    onError: failed,
  });

  const submit = () => {
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`stock.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (isTransfer) {
      save.mutate();
      return;
    }
    showAlert(t(`stock.kind.${kind}` as const), t(`stock.confirm.${kind}` as const), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('stock.post'), style: kind === 'OUTBOUND' ? 'destructive' : 'default', onPress: () => save.mutate() },
    ]);
  };

  const close = () => {
    stockDraft.reset();
    router.back();
  };

  const warehouseName = (id: string | null) => localized(active.find((w) => w.id === id)?.name, locale);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: isTransfer ? t('stock.newTransfer') : t(`stock.kind.${kind}` as const),
          headerLeft: () => (
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
              <Text style={[type.body, { color: c.tint }]}>{t('common.cancel')}</Text>
            </Pressable>
          ),
        }}
      />
      <GroupedScreen contentContainerStyle={{ paddingBottom: 200 }} bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        {!isTransfer ? (
          <Text style={[type.footnote, styles.lead, { color: c.secondaryLabel }]}>{t(`stock.hint.${kind}` as const)}</Text>
        ) : null}

        <Section title={isTransfer ? t('stock.from') : t('sales.warehouse')}>
          {active.map((w) => (
            <Row
              key={w.id}
              title={localized(w.name, locale)}
              selected={d.warehouseId === w.id}
              onPress={() => stockDraft.setWarehouse(w.id)}
            />
          ))}
        </Section>

        {isTransfer ? (
          <Section title={t('stock.to')} footer={active.length < 2 ? t('stock.needTwoWarehouses') : undefined}>
            {active
              .filter((w) => w.id !== d.warehouseId)
              .map((w) => (
                <Row
                  key={w.id}
                  title={localized(w.name, locale)}
                  selected={d.targetWarehouseId === w.id}
                  onPress={() => stockDraft.setTarget(w.id)}
                />
              ))}
          </Section>
        ) : null}

        <Section
          title={t('sales.items')}
          footer={!d.warehouseId ? t('stock.pickWarehouseFirst') : showsPrice ? t('stock.priceHint') : undefined}
        >
          {d.lines.map((l, i) => (
            <StockLineEditor key={l.key} kind={kind} line={l} value={lines[i]} warehouse={warehouseName(d.warehouseId)} />
          ))}
          <Row
            icon={icons.plus}
            iconColor={d.warehouseId ? c.tint : c.gray}
            tint={!!d.warehouseId}
            title={t('sales.addItem')}
            onPress={d.warehouseId ? () => router.push('/stock-new/pick-product') : undefined}
          />
          {can('inventory:view') && d.warehouseId ? (
            <Row
              icon={icons.scan}
              iconColor={c.teal}
              tint
              title={t('sales.scanItem')}
              onPress={() => router.push({ pathname: '/scan', params: { mode: 'stock' } })}
            />
          ) : null}
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.comment}
            onChangeText={stockDraft.setComment}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('common.comment')}
          />
        </Section>
      </GroupedScreen>

      <FloatingBar>
        {showsPrice ? (
          <View style={styles.totalRow}>
            <Text style={[type.subhead, { color: c.secondaryLabel }]}>
              {kind === 'STOCKTAKING' ? t('stock.surplusTotal') : t('sales.total')}
            </Text>
            <Text style={[type.title3, { color: c.label, fontVariant: ['tabular-nums'] }]}>
              {total === null ? '—' : money(total, COST_CURRENCY)}
            </Text>
          </View>
        ) : null}
        <PillButton
          large
          prominent
          destructive={kind === 'OUTBOUND'}
          label={isTransfer ? t('stock.createTransfer') : t('stock.post')}
          onPress={submit}
          loading={save.isPending}
        />
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}

function StockLineEditor({
  kind,
  line,
  value,
  warehouse,
}: {
  kind: StockDocKind;
  line: StockLine;
  value: StockDocLine;
  warehouse: string;
}) {
  const c = useColors();
  const { t } = useSession();
  const unit = unitLabel(line.unit, t);
  const input = [type.body, styles.lineInput, { color: c.label, backgroundColor: c.fill }];
  const over = (kind === 'OUTBOUND' || kind === 'TRANSFER') && Number.isFinite(value.quantity) && value.quantity > value.stock + 1e-9;
  const priceShown = needsPrice(kind, value) || kind === 'INBOUND';
  const delta = kind === 'STOCKTAKING' && Number.isFinite(value.quantity) ? stocktakeDelta(value) : null;

  const info =
    kind === 'STOCKTAKING'
      ? `${t('stock.book')}: ${formatQuantity(value.stock)} ${unit}${
          delta === null ? '' : ` · ${t('stock.diff')}: ${delta > 0 ? '+' : ''}${formatQuantity(delta)} ${unit}`
        }`
      : `${warehouse ? `${warehouse}: ` : ''}${formatQuantity(value.stock)} ${unit}`;

  return (
    <View style={styles.line}>
      <View style={styles.lineHead}>
        <Text style={[type.body, { color: c.label, flex: 1 }]} numberOfLines={2}>
          {line.name}
        </Text>
        <Pressable
          onPress={() => stockDraft.removeLine(line.key)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${t('sales.removeLine')}: ${line.name}`}
        >
          <Icon name={icons.trash} size={18} color={c.red} />
        </Pressable>
      </View>
      <Text
        style={[
          type.footnote,
          {
            color: over ? c.red : delta !== null && delta !== 0 ? (delta > 0 ? c.green : c.orange) : c.secondaryLabel,
            fontVariant: ['tabular-nums'],
          },
        ]}
      >
        {info}
      </Text>
      <View style={styles.lineInputs}>
        <View style={styles.lineField}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>
            {kind === 'STOCKTAKING' ? t('stock.counted') : t('sales.qty')}, {unit}
          </Text>
          <TextInput
            selectionColor={c.tint}
            value={line.qtyText}
            onChangeText={(v) => stockDraft.updateLine(line.key, { qtyText: v })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={[...input, over && { borderColor: c.red, borderWidth: 1 }]}
            accessibilityLabel={`${t('sales.qty')}: ${line.name}`}
          />
        </View>
        {priceShown ? (
          <View style={[styles.lineField, { flex: 1.4 }]}>
            <Text style={[type.caption, { color: c.secondaryLabel }]}>
              {t('stock.unitCost')}, {COST_CURRENCY}
            </Text>
            <TextInput
              selectionColor={c.tint}
              value={line.priceText}
              onChangeText={(v) => stockDraft.updateLine(line.key, { priceText: v })}
              keyboardType="decimal-pad"
              selectTextOnFocus
              placeholder="0"
              placeholderTextColor={c.tertiaryLabel as string}
              style={[...input, !line.priceText && { borderColor: c.orange, borderWidth: 1 }]}
              accessibilityLabel={`${t('stock.unitCost')}: ${line.name}`}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { marginHorizontal: 32, marginTop: 12 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 8 },
  line: { padding: 14, gap: 8 },
  lineHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  lineInputs: { flexDirection: 'row', gap: 8 },
  lineField: { flex: 1, gap: 4 },
  lineInput: { borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, fontVariant: ['tabular-nums'] },
});
