import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { actRemaining } from '@/lib/service-act-math';
import { errorText, useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { keys, useServiceAct } from '@/features/queries';
import { actStatusColor, useActStatusLabel } from '@/features/service-act-rows';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

type Action = 'post' | 'unpost' | 'cancel' | 'delete';

/**
 * Service act card: lines, totals, payments. A draft is edited, posted or
 * deleted; a posted act is paid, unposted or cancelled (the server refuses
 * what its rules do not allow, e.g. unposting a paid act).
 */
export default function ServiceActDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const statusLabel = useActStatusLabel();
  const qc = useQueryClient();
  const q = useServiceAct(id);
  const act = q.data;

  const run = useMutation({
    mutationFn: (a: Action) =>
      a === 'delete'
        ? api(`/services/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/services/${encodeURIComponent(id)}/${a}`, { method: 'POST' }),
    onSuccess: (_r, a) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['service-acts'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      if (a === 'delete') {
        qc.removeQueries({ queryKey: keys.serviceAct(id) });
        router.back();
      } else void qc.invalidateQueries({ queryKey: keys.serviceAct(id) });
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !act) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const remaining = actRemaining(act);
  const isDraft = act.status === 'DRAFT';
  const isPosted = act.status === 'POSTED';

  const confirm = (a: Action) => {
    const label = a === 'delete' ? t('common.delete') : t(`acts.action.${a}` as const);
    showAlert(label, t(`acts.confirm.${a}` as const), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: a === 'post' ? 'default' : 'destructive', onPress: () => run.mutate(a) },
    ]);
  };

  const actions: { key: Action | 'pay'; prominent?: boolean; destructive?: boolean }[] = [];
  if (isDraft && can('sales:edit')) actions.push({ key: 'post', prominent: true });
  if (isPosted && remaining > 0 && can('finance:create')) actions.push({ key: 'pay', prominent: true });
  if (isPosted && can('sales:edit')) actions.push({ key: 'unpost' }, { key: 'cancel', destructive: true });
  if (isDraft && can('sales:delete')) actions.push({ key: 'delete', destructive: true });

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: act.actNumber,
          headerRight:
            isDraft && can('sales:edit')
              ? () => (
                  <Pressable
                    onPress={() => router.push({ pathname: '/act-form', params: { id: act.id } })}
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
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>
          {t(`acts.type.${act.type}` as const)} · {act.counterparty?.name}
        </Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(act.totalAmount, act.currency)}
        </Text>
        <StatusPill label={statusLabel(act)} color={actStatusColor(act, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(act.actDate)} />
        <Row
          title={t('acts.counterparty')}
          value={act.counterparty?.name ?? '—'}
          onPress={act.counterparty ? () => router.push(`/more/counterparty/${act.counterparty!.id}`) : undefined}
        />
        {act.externalNumber ? <Row title={t('acts.externalNumber')} value={act.externalNumber} /> : null}
        {act.currency !== LEDGER_CURRENCY ? <Row title={t('sales.rate', { currency: act.currency })} value={String(act.exchangeRate)} /> : null}
      </Section>

      <Section title={t('acts.lines')}>
        {(act.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={it.serviceName}
            subtitle={`${formatQuantity(it.quantity)} ${unitLabel(it.unit, t)} × ${money(it.unitPrice, act.currency)}${
              Number(it.vatRate) > 0 ? ` · ${t('acts.vat')} ${Number(it.vatRate)}%` : ''
            }`}
            value={money(it.totalAmount ?? Number(it.quantity) * Number(it.unitPrice), act.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      <Section>
        <Row title={t('acts.subtotal')} value={money(act.subtotal, act.currency)} />
        {Number(act.vatAmount) > 0 ? <Row title={t('acts.vat')} value={money(act.vatAmount, act.currency)} /> : null}
        <Row title={t('sales.total')} value={money(act.totalAmount, act.currency)} valueColor={c.label} />
        {isPosted ? <Row title={t('sales.paid')} value={money(act.paidAmount, act.currency)} valueColor={c.green} /> : null}
        {isPosted && remaining > 0 ? <Row title={t('sales.due')} value={money(remaining, act.currency)} valueColor={c.red} /> : null}
      </Section>

      {act.payments?.length ? (
        <Section title={t('acts.payments')}>
          {act.payments.map((p) => (
            <Row
              key={p.id}
              title={localized(p.account?.name as never, locale) || '—'}
              subtitle={formatDate(p.transactionDate)}
              value={money(p.amount, p.currency)}
              valueColor={c.label}
            />
          ))}
        </Section>
      ) : null}

      {act.notes ? (
        <Section title={t('common.comment')}>
          <Row title={act.notes} />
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
              icon={a.key === 'post' ? icons.checkCircle : a.key === 'pay' ? icons.banknote : undefined}
              label={
                a.key === 'delete'
                  ? t('common.delete')
                  : a.key === 'pay'
                    ? t(act.type === 'PROVIDED' ? 'acts.receivePayment' : 'acts.makePayment')
                    : t(`acts.action.${a.key}` as const)
              }
              loading={run.isPending && run.variables === a.key}
              disabled={run.isPending && run.variables !== a.key}
              onPress={() =>
                a.key === 'pay' ? router.push({ pathname: '/act-pay', params: { actId: act.id } }) : confirm(a.key)
              }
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
