import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { finishProblems } from '@/lib/production-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useProductionDoc, type ProductionDoc } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FloatingBar, FormKeyboardToolbar, Loading, PillButton } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Finishes a running production: actual use per material (starts at what was
 * issued) and the quantity produced (starts at the plan). The actual use can
 * also be saved on its own while production is still running.
 */
export default function FinishProduction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useProductionDoc(id);
  if (q.isPending) return <Loading />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <FinishForm doc={q.data} />;
}

function FinishForm({ doc }: { doc: ProductionDoc }) {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const materials = doc.materials ?? [];
  const [producedText, setProduced] = useState(String(doc.plannedQuantity));
  const [actualText, setActual] = useState<Record<string, string>>(() =>
    Object.fromEntries(materials.map((m) => [m.productId, String(m.actualQuantity ?? m.plannedQuantity)])),
  );

  const produced = parseDecimal(producedText) ?? NaN;
  const actuals = materials.map((m) => ({ productId: m.productId, actualQuantity: parseDecimal(actualText[m.productId] ?? '') ?? NaN }));
  const productUnit = unitLabel(doc.productUnit ?? doc.product?.unitOfMeasure, t);

  const done = (closeSheet: boolean) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void qc.invalidateQueries({ queryKey: keys.productionDoc(doc.id) });
    void qc.invalidateQueries({ queryKey: ['production-docs'] });
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['product'] });
    if (closeSheet) router.back();
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showAlert(t('common.error'), errorText(e, t));
  };

  const saveActual = useMutation({
    mutationFn: () =>
      api(`/production/documents/${encodeURIComponent(doc.id)}/materials/actual`, {
        method: 'PUT',
        body: { materials: actuals },
      }),
    onSuccess: () => done(true),
    onError: failed,
  });

  const complete = useMutation({
    mutationFn: () =>
      api(`/production/documents/${encodeURIComponent(doc.id)}/complete`, {
        method: 'POST',
        body: { producedQuantity: produced, materials: actuals },
      }),
    onSuccess: () => done(true),
    onError: failed,
  });

  const check = (withProduced: boolean) => {
    const problems = finishProblems(withProduced ? produced : 0, actuals.map((a) => a.actualQuantity));
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`production.problem.${p}` as const)}`).join('\n'));
      return false;
    }
    return true;
  };

  const busy = saveActual.isPending || complete.isPending;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('production.action.finish'),
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
              <Text style={[type.body, { color: c.tint }]}>{t('common.cancel')}</Text>
            </Pressable>
          ),
        }}
      />
      <GroupedScreen contentContainerStyle={{ paddingBottom: 200 }} bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Section title={localized(doc.product?.name, locale)} footer={t('production.producedHint', { qty: `${formatQuantity(doc.plannedQuantity)} ${productUnit}` })}>
          <FieldRow
            label={`${t('production.produced')}, ${productUnit}`}
            value={producedText}
            onChangeText={setProduced}
            keyboardType="decimal-pad"
            selectTextOnFocus
          />
        </Section>

        <Section title={t('production.actualUse')} footer={t('production.actualHint')}>
          {materials.map((m) => {
            const unit = unitLabel(m.unitOfMeasure ?? m.product?.unitOfMeasure, t);
            return (
              <View key={m.id} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text style={[type.body, { color: c.label }]} numberOfLines={2}>
                    {localized(m.product?.name, locale)}
                  </Text>
                  <Text style={[type.footnote, { color: c.secondaryLabel }]}>
                    {t('production.plan')}: {formatQuantity(m.plannedQuantity)} {unit}
                  </Text>
                </View>
                <TextInput
                  selectionColor={c.tint}
                  value={actualText[m.productId] ?? ''}
                  onChangeText={(v) => setActual((prev) => ({ ...prev, [m.productId]: v }))}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  style={[type.body, styles.input, { color: c.label, backgroundColor: c.fill }]}
                  accessibilityLabel={`${t('production.used')}: ${localized(m.product?.name, locale)}`}
                />
              </View>
            );
          })}
        </Section>
      </GroupedScreen>
      <FloatingBar>
        <View style={styles.buttons}>
          <View style={{ flex: 1 }}>
            <PillButton large label={t('production.saveActual')} onPress={() => check(false) && saveActual.mutate()} disabled={busy} loading={saveActual.isPending} />
          </View>
          <View style={{ flex: 1.4 }}>
            <PillButton
              large
              prominent
              label={t('production.action.finish')}
              loading={complete.isPending}
              disabled={busy}
              onPress={() => {
                if (!check(true)) return;
                showAlert(t('production.action.finish'), t('production.confirm.finish', { qty: `${formatQuantity(produced)} ${productUnit}` }), [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: t('production.action.finish'), onPress: () => complete.mutate() },
                ]);
              }}
            />
          </View>
        </View>
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  input: { width: 110, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 8, textAlign: 'right', fontVariant: ['tabular-nums'] },
  buttons: { flexDirection: 'row', gap: 10 },
});
