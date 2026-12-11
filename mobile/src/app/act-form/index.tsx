import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { api } from '@/lib/api';
import { parseDecimal } from '@/lib/sale-draft-math';
import { actLineTotal, actProblems, actTotals } from '@/lib/service-act-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useServiceAct, type ServiceAct, type ServiceActType } from '@/features/queries';
import { actDraft, toActLines, useActDraft, type ActDraftLine } from '@/features/service-act-draft';
import { CURRENCIES } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { EmptyState, ErrorState, FieldRow, FloatingBar, FormKeyboardToolbar, Loading, money, PillButton } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';
import { requiresExchangeRate } from '@shared/constants/currency';

/**
 * New service act (`?type=PROVIDED|RECEIVED`) or, with `?id=`, a draft act
 * being edited. Lines are a service from the catalogue or typed by hand.
 */
export default function ActForm() {
  const c = useColors();
  const { t, can } = useSession();
  const qc = useQueryClient();
  const { id, type: typeParam } = useLocalSearchParams<{ id?: string; type?: ServiceActType }>();
  const isEdit = !!id;
  const existing = useServiceAct(id ?? '');
  const d = useActDraft();

  // Start clean, or from the saved draft once it is loaded (external store: no React state here).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (!isEdit) {
      started.current = true;
      actDraft.reset(typeParam === 'RECEIVED' ? 'RECEIVED' : 'PROVIDED');
    } else if (existing.data) {
      started.current = true;
      actDraft.load(existing.data);
    }
  }, [isEdit, typeParam, existing.data]);

  const lines = toActLines(d.lines);
  const rate = parseDecimal(d.rateText);
  const problems = actProblems({ counterpartyId: d.counterparty?.id ?? null, currency: d.currency, exchangeRate: rate, lines });
  const totals = problems.some((p) => p === 'badQuantity' || p === 'badPrice' || p === 'badVat') ? null : actTotals(lines);

  const save = useMutation({
    mutationFn: async (post: boolean) => {
      const body = {
        type: d.type,
        counterpartyId: d.counterparty!.id,
        currency: d.currency,
        ...(d.currency && requiresExchangeRate(d.currency) ? { exchangeRate: rate! } : {}),
        externalNumber: d.externalNumber.trim() || undefined,
        notes: d.notes.trim() || undefined,
        items: d.lines.map((l, i) => ({
          ...(l.productId ? { productId: l.productId } : {}),
          serviceName: l.name.trim(),
          unit: l.unit,
          quantity: lines[i].quantity,
          unitPrice: lines[i].unitPrice,
          vatRate: lines[i].vatRate,
        })),
      };
      const act = d.actId
        ? await api<ServiceAct>(`/services/${encodeURIComponent(d.actId)}`, { method: 'PUT', body })
        : await api<ServiceAct>('/services', { method: 'POST', body });
      if (post) await api(`/services/${encodeURIComponent(act.id)}/post`, { method: 'POST' });
      return act;
    },
    onSuccess: (act) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['service-acts'] });
      void qc.invalidateQueries({ queryKey: keys.serviceAct(act.id) });
      const wasEdit = !!d.actId;
      actDraft.reset();
      if (wasEdit) {
        router.back();
        return;
      }
      router.dismissAll();
      router.push(`/more/service-act/${act.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
      // A draft saved before a refused post is still there: show it.
      void qc.invalidateQueries({ queryKey: ['service-acts'] });
    },
  });

  const submit = (post: boolean) => {
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`acts.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (post) {
      showAlert(t('acts.action.post'), t('acts.confirm.post'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('acts.saveAndPost'), onPress: () => save.mutate(true) },
      ]);
    } else save.mutate(false);
  };

  const close = () => {
    actDraft.reset();
    router.back();
  };

  const title = isEdit ? t('acts.edit') : t('acts.new');
  if (isEdit && existing.isPending) return <Loading />;
  if (isEdit && (existing.isError || !existing.data)) return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  if (isEdit && existing.data && existing.data.status !== 'DRAFT') {
    return <EmptyState icon={icons.lock} title={t('acts.onlyDraft')} />;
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
        <View style={{ marginHorizontal: 16, marginTop: 12 }}>
          <Segmented
            options={[
              { value: 'PROVIDED', label: t('acts.type.PROVIDED') },
              { value: 'RECEIVED', label: t('acts.type.RECEIVED') },
            ]}
            value={d.type}
            onChange={actDraft.setType}
          />
        </View>

        <Section footer={t(d.type === 'PROVIDED' ? 'acts.providedHint' : 'acts.receivedHint')}>
          <Row
            icon={icons.person}
            iconColor={c.indigo}
            title={d.type === 'PROVIDED' ? t('sales.customer') : t('purchases.supplier')}
            value={d.counterparty?.name ?? t('common.select')}
            valueColor={d.counterparty ? c.label : c.tint}
            onPress={() => router.push('/act-form/pick-counterparty')}
          />
        </Section>

        <Section title={t('sales.currency')}>
          <View style={{ padding: 10 }}>
            <Segmented options={CURRENCIES.map((cur) => ({ value: cur, label: cur }))} value={d.currency} onChange={actDraft.setCurrency} />
          </View>
          {d.currency && requiresExchangeRate(d.currency) ? (
            <FieldRow
              label={t('sales.rate', { currency: d.currency ?? '' })}
              value={d.rateText}
              onChangeText={actDraft.setRate}
              keyboardType="decimal-pad"
              placeholder="12 800"
            />
          ) : null}
        </Section>

        <Section title={t('acts.lines')}>
          {d.lines.map((l, i) => (
            <ActLineEditor
              key={l.key}
              line={l}
              currency={d.currency ?? ''}
              total={
                Number.isFinite(lines[i].quantity) && Number.isFinite(lines[i].unitPrice) && Number.isFinite(lines[i].vatRate)
                  ? actLineTotal(lines[i]).total
                  : null
              }
            />
          ))}
          {can('inventory:view') ? (
            <Row icon={icons.plus} iconColor={c.tint} tint title={t('acts.addService')} onPress={() => router.push('/act-form/pick-service')} />
          ) : null}
          <Row icon={icons.plus} iconColor={c.gray} tint title={t('acts.addFreeLine')} onPress={actDraft.addFreeLine} />
        </Section>

        <Section>
          <FieldRow
            label={t('acts.externalNumber')}
            value={d.externalNumber}
            onChangeText={actDraft.setExternalNumber}
            placeholder={t('common.optional')}
          />
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.notes}
            onChangeText={actDraft.setNotes}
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
          {can('sales:edit') ? (
            <View style={{ flex: 1.6 }}>
              <PillButton large prominent label={t('acts.saveAndPost')} onPress={() => submit(true)} loading={save.isPending} />
            </View>
          ) : null}
        </View>
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}

function ActLineEditor({ line, currency, total }: { line: ActDraftLine; currency: string; total: number | null }) {
  const c = useColors();
  const { t } = useSession();
  const input = [type.body, styles.lineInput, { color: c.label, backgroundColor: c.fill }];
  const update = (patch: Partial<ActDraftLine>) => actDraft.updateLine(line.key, patch);
  return (
    <View style={styles.line}>
      <View style={styles.lineHead}>
        <TextInput
          selectionColor={c.tint}
          value={line.name}
          onChangeText={(v) => update({ name: v })}
          placeholder={t('acts.serviceName')}
          placeholderTextColor={c.tertiaryLabel as string}
          style={[type.body, { color: c.label, flex: 1, paddingVertical: 4 }, !line.name.trim() && { color: c.orange }]}
          accessibilityLabel={t('acts.serviceName')}
        />
        <Pressable
          onPress={() => actDraft.removeLine(line.key)}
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
          <TextInput selectionColor={c.tint} value={line.qtyText} onChangeText={(v) => update({ qtyText: v })} keyboardType="decimal-pad" selectTextOnFocus style={input} accessibilityLabel={`${t('sales.qty')}: ${line.name}`} />
        </View>
        <View style={[styles.lineField, { flex: 1.6 }]}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>
            {t('sales.price')}, {currency}
          </Text>
          <TextInput
            selectionColor={c.tint}
            value={line.priceText}
            onChangeText={(v) => update({ priceText: v })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            style={[...input, !line.priceText && { borderColor: c.orange, borderWidth: 1 }]}
            accessibilityLabel={`${t('sales.price')}: ${line.name}`}
          />
        </View>
        <View style={styles.lineField}>
          <Text style={[type.caption, { color: c.secondaryLabel }]}>{t('acts.vat')}, %</Text>
          <TextInput selectionColor={c.tint} value={line.vatText} onChangeText={(v) => update({ vatText: v })} keyboardType="decimal-pad" selectTextOnFocus style={input} accessibilityLabel={`${t('acts.vat')}: ${line.name}`} />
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
  lineHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lineInputs: { flexDirection: 'row', gap: 8 },
  lineField: { flex: 1, gap: 4 },
  lineInput: { borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, fontVariant: ['tabular-nums'] },
});
