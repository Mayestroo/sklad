import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { productionActions, statusGroup, type ProductionAction, type ProductionStatus } from '@/lib/production-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useProductionDoc } from '@/features/queries';
import { PRODUCTION_CURRENCY, productionColor } from '@/features/production-rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Production document: what is made, from which warehouse, materials planned
 * vs used, costs. Start issues the materials (FIFO); finishing records the
 * output and actual use; cancel needs a reason (a completed one is reversed).
 */
export default function ProductionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = useProductionDoc(id);
  const doc = q.data;

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['production-docs'] });
    void qc.invalidateQueries({ queryKey: keys.productionDoc(id) });
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['product'] });
  };

  const run = useMutation({
    mutationFn: (a: 'start' | 'delete') =>
      a === 'delete'
        ? api(`/production/documents/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/production/documents/${encodeURIComponent(id)}/start`, { method: 'POST' }),
    onSuccess: (_r, a) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      refreshAll();
      if (a === 'delete') {
        qc.removeQueries({ queryKey: keys.productionDoc(id) });
        router.back();
      }
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !doc) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const status = doc.status as ProductionStatus;
  const group = statusGroup(status);
  const productUnit = unitLabel(doc.productUnit ?? doc.product?.unitOfMeasure, t);
  const actions = productionActions(status, can);
  const showActual = group !== 'open';

  const onAction = (a: ProductionAction) => {
    if (a === 'finish') {
      router.push({ pathname: '/production-finish', params: { id: doc.id } });
      return;
    }
    if (a === 'cancel') {
      router.push({ pathname: '/production-cancel', params: { id: doc.id } });
      return;
    }
    const label = a === 'delete' ? t('common.delete') : t('production.action.start');
    showAlert(label, t(`production.confirm.${a}` as const), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: a === 'delete' ? 'destructive' : 'default', onPress: () => run.mutate(a) },
    ]);
  };

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: doc.docNumber }} />
      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{localized(doc.product?.name, locale)}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {formatQuantity(group === 'completed' && doc.producedQuantity !== null ? doc.producedQuantity : doc.plannedQuantity)} {productUnit}
        </Text>
        <StatusPill label={t(`production.status.${status}` as const)} color={productionColor(status, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(doc.docDate)} />
        <Row title={t('production.planned')} value={`${formatQuantity(doc.plannedQuantity)} ${productUnit}`} />
        {doc.producedQuantity !== null ? (
          <Row title={t('production.produced')} value={`${formatQuantity(doc.producedQuantity)} ${productUnit}`} valueColor={c.green} />
        ) : null}
        <Row title={t('production.rawWarehouse')} value={localized(doc.warehouse?.name, locale) || '—'} />
        <Row
          title={t('production.outputWarehouse')}
          value={localized((doc.outputWarehouse ?? doc.warehouse)?.name, locale) || '—'}
        />
      </Section>

      <Section title={t('production.materials')}>
        {(doc.materials ?? []).map((m) => {
          const unit = unitLabel(m.unitOfMeasure ?? m.product?.unitOfMeasure, t);
          const used = m.actualQuantity ?? m.plannedQuantity;
          return (
            <Row
              key={m.id}
              title={localized(m.product?.name, locale) || '—'}
              subtitle={
                showActual
                  ? `${t('production.plan')}: ${formatQuantity(m.plannedQuantity)} · ${t('production.used')}: ${formatQuantity(used)} ${unit}`
                  : `${formatQuantity(m.plannedQuantity)} ${unit}`
              }
              value={Number(m.totalCost) > 0 ? money(m.totalCost, PRODUCTION_CURRENCY) : null}
              valueColor={c.label}
            />
          );
        })}
      </Section>

      <Section title={t('production.costs')}>
        <Row title={t('production.plannedMaterialCost')} value={money(doc.plannedMaterialCost, PRODUCTION_CURRENCY)} />
        {showActual ? <Row title={t('production.actualMaterialCost')} value={money(doc.actualMaterialCost, PRODUCTION_CURRENCY)} /> : null}
        {(doc.extraCosts ?? []).map((x) => (
          <Row
            key={x.id}
            title={t(`production.cost.${x.costType as 'SALARY' | 'ENERGY' | 'DEPRECIATION' | 'OTHER'}`)}
            subtitle={x.comment}
            value={money(x.amount, PRODUCTION_CURRENCY)}
          />
        ))}
        {group === 'completed' ? (
          <>
            <Row title={t('production.totalCost')} value={money(doc.totalCost, PRODUCTION_CURRENCY)} valueColor={c.label} />
            <Row title={t('production.unitCost', { unit: productUnit })} value={money(doc.unitCost, PRODUCTION_CURRENCY)} valueColor={c.label} />
          </>
        ) : null}
      </Section>

      {doc.cancelReason ? (
        <Section title={t('production.cancelReason')}>
          <Row title={doc.cancelReason} />
        </Section>
      ) : null}
      {doc.note ? (
        <Section title={t('common.comment')}>
          <Row title={doc.note} />
        </Section>
      ) : null}

      {actions.length ? (
        <View style={styles.actions}>
          {actions.map((a, i) => (
            <PillButton
              key={a}
              large
              prominent={i === 0 && (a === 'start' || a === 'finish')}
              destructive={a === 'cancel' || a === 'delete'}
              icon={a === 'start' ? icons.factory : a === 'finish' ? icons.checkCircle : undefined}
              label={a === 'delete' ? t('common.delete') : t(`production.action.${a}` as const)}
              loading={run.isPending && run.variables === a}
              disabled={run.isPending}
              onPress={() => onAction(a)}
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
