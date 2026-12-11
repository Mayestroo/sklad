import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { errorText, useSession } from '@/lib/session';
import { keys, usePurchaseExpense } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading, money, PillButton, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

type Action = 'post' | 'cancel' | 'delete';

/**
 * Additional expense card: what, for which receipt, how it was spread over
 * the receipt lines (landed cost per unit before → after). A draft is edited,
 * posted or deleted; a posted one can be cancelled (reverses the costs).
 */
export default function ExpenseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const q = usePurchaseExpense(id);
  const e = q.data;

  const run = useMutation({
    mutationFn: (a: Action) =>
      a === 'delete'
        ? api(`/purchases/additional-expenses/${encodeURIComponent(id)}`, { method: 'DELETE' })
        : api(`/purchases/additional-expenses/${encodeURIComponent(id)}/${a}`, { method: 'POST' }),
    onSuccess: (_r, a) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['purchase-expenses'] });
      void qc.invalidateQueries({ queryKey: ['purchase'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: keys.accounts });
      if (a === 'delete') {
        qc.removeQueries({ queryKey: keys.expense(id) });
        router.back();
      } else void qc.invalidateQueries({ queryKey: keys.expense(id) });
    },
    onError: (err) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(err, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !e) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const isDraft = e.status === 'DRAFT';
  const receiptCurrency = e.receipt?.currency ?? e.currency;
  const actions: Action[] = [];
  if (isDraft && can('inventory:edit')) actions.push('post');
  if (e.status === 'POSTED' && can('inventory:edit')) actions.push('cancel');
  if (isDraft && can('inventory:delete')) actions.push('delete');

  const confirm = (a: Action) => {
    const label = a === 'delete' ? t('common.delete') : t(`expenses.action.${a}` as const);
    showAlert(label, t(`expenses.confirm.${a}` as const), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: a === 'post' ? 'default' : 'destructive', onPress: () => run.mutate(a) },
    ]);
  };

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: e.docNumber,
          headerRight:
            isDraft && can('inventory:edit')
              ? () => (
                  <Pressable
                    onPress={() => router.push({ pathname: '/expense-form', params: { id: e.id } })}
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
          {t(`expenses.type.${e.expenseType}` as const)} · {e.counterparty?.name}
        </Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(e.amount, e.currency)}
        </Text>
        <StatusPill
          label={t(`sales.status.${e.status}` as const)}
          color={e.status === 'POSTED' ? c.green : e.status === 'CANCELLED' ? c.red : c.gray}
        />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(e.docDate)} />
        <Row
          title={t('expenses.receipt')}
          value={e.receipt ? `${e.receipt.docNumber}` : '—'}
          detail={e.receipt?.counterparty?.name}
          onPress={e.receipt ? () => router.push(`/more/purchase/${e.receipt!.id}`) : undefined}
        />
        {e.currency !== LEDGER_CURRENCY ? <Row title={t('sales.rate', { currency: e.currency })} value={String(e.exchangeRate)} /> : null}
        {Number(e.vatRate) > 0 ? (
          <Row title={t('expenses.vatIncluded', { rate: Number(e.vatRate) })} value={money(e.vatAmount, e.currency)} />
        ) : null}
        <Row title={t('expenses.method')} value={t(`expenses.methodOf.${e.allocationMethod}` as const)} />
        <Row
          title={t('expenses.payment')}
          value={e.isPaid ? localized(e.cashAccount?.name, locale) || t('expenses.paid') : t('expenses.onCredit')}
        />
      </Section>

      <Section title={t('expenses.allocation')} footer={t('expenses.allocationFooter', { currency: receiptCurrency })}>
        {(e.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={`${money(it.initialLandedCost, receiptCurrency)} → ${money(it.newLandedCost, receiptCurrency)}`}
            value={money(it.allocatedAmount, e.currency)}
            valueColor={c.label}
          />
        ))}
      </Section>

      {e.comment ? (
        <Section title={t('common.comment')}>
          <Row title={e.comment} />
        </Section>
      ) : null}

      {actions.length ? (
        <View style={styles.actions}>
          {actions.map((a) => (
            <PillButton
              key={a}
              large
              prominent={a === 'post'}
              destructive={a !== 'post'}
              icon={a === 'post' ? icons.checkCircle : undefined}
              label={a === 'delete' ? t('common.delete') : t(`expenses.action.${a}` as const)}
              loading={run.isPending && run.variables === a}
              disabled={run.isPending}
              onPress={() => confirm(a)}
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
