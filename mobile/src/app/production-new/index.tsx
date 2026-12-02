import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useRecipePreview, useWarehouses, type ProductionDoc } from '@/features/queries';
import { productionDraft, useProductionDraft } from '@/features/production-draft';
import { PRODUCTION_CURRENCY } from '@/features/production-rows';
import { showAlert } from '@/ui/Dialog';
import { FieldRow, FloatingBar, FormKeyboardToolbar, money, PillButton } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * New production document (a draft): active recipe, quantity, raw-material
 * and finished-goods warehouses. The preview shows each material, what is
 * free in the warehouse and any shortage before anything is saved.
 */
export default function NewProduction() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const d = useProductionDraft();
  const warehouses = useWarehouses();
  const active = (warehouses.data ?? []).filter((w) => w.isActive !== false);
  const qty = parseDecimal(d.qtyText);
  const preview = useRecipePreview(d.recipe?.id ?? '', qty, d.warehouseId);

  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      productionDraft.reset();
    }
  }, []);
  useEffect(() => {
    if (!d.warehouseId && active.length === 1) productionDraft.set({ warehouseId: active[0].id });
  }, [d.warehouseId, active]);

  const shortages = (preview.data?.materials ?? []).filter((m) => m.shortage > 0);

  const save = useMutation({
    mutationFn: () =>
      api<ProductionDoc>('/production/documents', {
        method: 'POST',
        body: {
          recipeId: d.recipe!.id,
          plannedQuantity: qty!,
          warehouseId: d.warehouseId!,
          ...(d.outputWarehouseId && d.outputWarehouseId !== d.warehouseId ? { outputWarehouseId: d.outputWarehouseId } : {}),
          note: d.note.trim() || undefined,
        },
      }),
    onSuccess: (doc) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['production-docs'] });
      productionDraft.reset();
      router.dismissAll();
      router.push(`/more/production-doc/${doc.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    const problems: string[] = [];
    if (!d.recipe) problems.push(t('production.problem.noRecipe'));
    if (!(qty !== null && qty > 0)) problems.push(t('production.problem.badQuantity'));
    if (!d.warehouseId) problems.push(t('stock.problem.noWarehouse'));
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${p}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const close = () => {
    productionDraft.reset();
    router.back();
  };
  const unit = d.recipe ? unitLabel(d.recipe.unit, t) : '';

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
            icon={icons.factory}
            iconColor={c.orange}
            title={t('production.recipe')}
            value={d.recipe?.name ?? t('common.select')}
            valueColor={d.recipe ? c.label : c.tint}
            onPress={() => router.push('/production-new/pick-recipe')}
          />
          <FieldRow
            label={unit ? `${t('production.quantity')}, ${unit}` : t('production.quantity')}
            value={d.qtyText}
            onChangeText={(v) => productionDraft.set({ qtyText: v })}
            keyboardType="decimal-pad"
            placeholder="0"
          />
        </Section>

        <Section title={t('production.rawWarehouse')}>
          {active.map((w) => (
            <Row key={w.id} title={localized(w.name, locale)} selected={d.warehouseId === w.id} onPress={() => productionDraft.set({ warehouseId: w.id })} />
          ))}
        </Section>

        {active.length > 1 ? (
          <Section title={t('production.outputWarehouse')} footer={t('production.outputHint')}>
            <Row
              title={t('production.sameWarehouse')}
              selected={!d.outputWarehouseId || d.outputWarehouseId === d.warehouseId}
              onPress={() => productionDraft.set({ outputWarehouseId: null })}
            />
            {active
              .filter((w) => w.id !== d.warehouseId)
              .map((w) => (
                <Row
                  key={w.id}
                  title={localized(w.name, locale)}
                  selected={d.outputWarehouseId === w.id}
                  onPress={() => productionDraft.set({ outputWarehouseId: w.id })}
                />
              ))}
          </Section>
        ) : null}

        {preview.data ? (
          <Section
            title={t('production.materials')}
            footer={shortages.length ? t('production.shortageHint') : undefined}
          >
            {preview.data.materials.map((m) => {
              const u = unitLabel(m.unit ?? m.product.unitOfMeasure, t);
              return (
                <Row
                  key={m.productId}
                  title={localized(m.product.name, locale)}
                  subtitle={
                    m.shortage > 0
                      ? t('production.short', { qty: `${formatQuantity(m.shortage)} ${u}` })
                      : `${t('production.free')}: ${formatQuantity(m.freeQuantity)} ${u}`
                  }
                  value={`${formatQuantity(m.plannedQuantity)} ${u}`}
                  valueColor={m.shortage > 0 ? c.red : c.label}
                />
              );
            })}
            <Row title={t('production.plannedMaterialCost')} value={money(preview.data.plannedMaterialCost, PRODUCTION_CURRENCY)} valueColor={c.label} />
          </Section>
        ) : preview.isError ? (
          <Section>
            <Row title={errorText(preview.error, t)} />
          </Section>
        ) : null}

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.note}
            onChangeText={(v) => productionDraft.set({ note: v })}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('common.comment')}
          />
        </Section>
      </GroupedScreen>
      <FloatingBar>
        <PillButton large prominent label={t('production.create')} onPress={submit} loading={save.isPending} />
      </FloatingBar>
      <FormKeyboardToolbar />
    </View>
  );
}
