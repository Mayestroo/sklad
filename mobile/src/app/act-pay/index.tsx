import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import { actRemaining } from '@/lib/service-act-math';
import { errorText, useSession } from '@/lib/session';
import { keys, useCashAccounts, useServiceAct } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FormKeyboardToolbar, Loading, money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { radius, type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

/**
 * Pays a posted service act from / into a cash account in the act currency,
 * at the act's rate, exactly as the web act card does: a provided service is
 * income from the customer, a received one an expense to the supplier.
 */
export default function PayAct() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const { actId } = useLocalSearchParams<{ actId: string }>();
  const q = useServiceAct(actId);
  const accounts = useCashAccounts();
  const [chosenAccountId, setAccountId] = useState('');
  // null until typed: the whole remainder is offered.
  const [typed, setAmountText] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const act = q.data;
  const remaining = act ? actRemaining(act) : 0;
  const amountText = typed ?? (remaining > 0 ? String(remaining) : '');
  const amount = parseDecimal(amountText);
  const isIncome = act?.type === 'PROVIDED';

  const list = (accounts.data ?? []).filter(
    (a) => a.isActive && !!act && a.currency === act.currency && isCashAccountCurrencyValid(a),
  );
  const accountId = chosenAccountId || (list.length === 1 ? list[0].id : '');
  const account = list.find((a) => a.id === accountId);

  const pay = useMutation({
    mutationFn: () =>
      api(isIncome ? '/finance/income' : '/finance/expense', {
        method: 'POST',
        body: {
          accountId: account!.id,
          counterpartyId: act!.counterpartyId,
          amount: amount!,
          currency: act!.currency,
          ...(act!.currency !== LEDGER_CURRENCY ? { exchangeRate: Number(act!.exchangeRate) } : {}),
          sourceDocType: 'ServiceAct',
          sourceDocId: act!.id,
          comment: note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: keys.serviceAct(actId) });
      void qc.invalidateQueries({ queryKey: ['service-acts'] });
      void qc.invalidateQueries({ queryKey: keys.accounts });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      router.back();
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    const problems: string[] = [];
    if (!account) problems.push(t('finance.noAccount'));
    if (!(amount && amount > 0)) problems.push(t('finance.badAmount'));
    else if (amount > remaining + 0.005) problems.push(t('purchases.overpay', { due: money(remaining, act!.currency) }));
    else if (!isIncome && account && Number(account.balance) < amount) {
      problems.push(t('purchases.lowBalance', { balance: money(account.balance, account.currency) }));
    }
    if (act && act.currency !== LEDGER_CURRENCY && !(Number(act.exchangeRate) > 0)) problems.push(t('sales.problem.noExchangeRate'));
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${p}`).join('\n'));
      return;
    }
    pay.mutate();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  if (q.isPending) return <Loading />;
  if (q.isError || !act) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            title: isIncome ? t('acts.receivePayment') : t('acts.makePayment'),
            headerLeft: () => headerButton(t('common.cancel'), () => router.back()),
            headerRight: () => headerButton(t('common.save'), submit, true, pay.isPending),
          }}
        />

        <Section>
          <Row title={act.actNumber} subtitle={act.counterparty?.name} />
          <Row title={t('sales.total')} value={money(act.totalAmount, act.currency)} />
          <Row title={t('sales.paid')} value={money(act.paidAmount, act.currency)} valueColor={c.green} />
          <Row title={t('sales.due')} value={money(remaining, act.currency)} valueColor={c.red} />
        </Section>

        <View style={[styles.amountBox, { backgroundColor: c.cell }]}>
          <TextInput
            selectionColor={c.tint}
            value={amountText}
            onChangeText={setAmountText}
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={[styles.amount, { color: c.label }]}
            accessibilityLabel={t('finance.amount')}
          />
          <Text style={[type.title3, { color: c.secondaryLabel }]}>{act.currency}</Text>
        </View>

        {accounts.isPending ? (
          <Loading />
        ) : accounts.isError ? (
          <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : (
          <Section
            title={t('finance.account')}
            footer={list.length === 0 ? t('purchases.noAccountInCurrency', { currency: act.currency }) : t('acts.rateFooter')}
          >
            {list.map((a) => (
              <Row
                key={a.id}
                icon={a.accountType === 'BANK' ? icons.building : icons.banknote}
                iconColor={a.accountType === 'BANK' ? c.indigo : c.green}
                title={localized(a.name, locale)}
                subtitle={money(a.balance, a.currency)}
                selected={a.id === accountId}
                onPress={() => setAccountId(a.id)}
              />
            ))}
          </Section>
        )}

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={note}
            onChangeText={setNote}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('common.comment')}
          />
        </Section>
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}

const styles = StyleSheet.create({
  amountBox: {
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: radius.cell,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  amount: { flex: 1, fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
