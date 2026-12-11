import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { receiptRemaining } from '@/lib/purchase-draft-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { keys, useCashAccounts, usePurchase } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FormKeyboardToolbar, Loading, money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { radius, type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

/**
 * Pays a posted purchase receipt from a cash account in the receipt's
 * currency (POST /purchases/receipts/:id/pay). Cash accounts are isolated by
 * currency, so only matching accounts are offered.
 */
export default function PayPurchase() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const { receiptId } = useLocalSearchParams<{ receiptId: string }>();
  const receipt = usePurchase(receiptId);
  const accounts = useCashAccounts();
  const [chosenAccountId, setAccountId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [rateText, setRateText] = useState('');
  const [note, setNote] = useState('');

  const r = receipt.data;
  const remaining = r ? receiptRemaining(r) : 0;

  // Start with the whole remainder; the operator can lower it.
  const prefilled = useRef(false);
  useEffect(() => {
    if (r && !prefilled.current) {
      prefilled.current = true;
      setAmountText(String(remaining));
    }
  }, [r, remaining]);

  const list = (accounts.data ?? []).filter(
    (a) => a.isActive && !!r && a.currency === r.currency && isCashAccountCurrencyValid(a),
  );
  const accountId = chosenAccountId || (list.length === 1 ? list[0].id : '');
  const account = list.find((a) => a.id === accountId);
  const amount = parseDecimal(amountText);
  const rate = parseDecimal(rateText);
  const needsRate = !!r && r.currency !== LEDGER_CURRENCY;

  const pay = useMutation({
    mutationFn: () =>
      api(`/purchases/receipts/${encodeURIComponent(receiptId)}/pay`, {
        method: 'POST',
        body: {
          amount: amount!,
          cashAccountId: account!.id,
          ...(needsRate ? { exchangeRate: rate! } : {}),
          note: note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: keys.purchase(receiptId) });
      void qc.invalidateQueries({ queryKey: ['purchases'] });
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
    else if (amount > remaining + 0.005) problems.push(t('purchases.overpay', { due: money(remaining, r!.currency) }));
    else if (account && Number(account.balance) < amount) {
      problems.push(t('purchases.lowBalance', { balance: money(account.balance, account.currency) }));
    }
    if (needsRate && !(rate && rate > 0)) problems.push(t('sales.problem.noExchangeRate'));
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

  if (receipt.isPending) return <Loading />;
  if (receipt.isError || !r) return <ErrorState error={receipt.error} onRetry={() => void receipt.refetch()} />;

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            headerLeft: () => headerButton(t('common.cancel'), () => router.back()),
            headerRight: () => headerButton(t('common.save'), submit, true, pay.isPending),
          }}
        />

        <Section>
          <Row title={r.docNumber} subtitle={r.counterparty?.name} />
          <Row title={t('sales.total')} value={money(r.totalAmount, r.currency)} />
          <Row title={t('sales.paid')} value={money(r.paidAmount, r.currency)} valueColor={c.green} />
          <Row title={t('purchases.due')} value={money(remaining, r.currency)} valueColor={c.red} />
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
          <Text style={[type.title3, { color: c.secondaryLabel }]}>{r.currency}</Text>
        </View>

        {accounts.isPending ? (
          <Loading />
        ) : accounts.isError ? (
          <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : (
          <Section
            title={t('finance.account')}
            footer={list.length === 0 ? t('purchases.noAccountInCurrency', { currency: r.currency }) : undefined}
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

        {needsRate ? (
          <Section footer={t('purchases.payRateHint')}>
            <FieldRow
              label={t('sales.rate', { currency: r.currency })}
              value={rateText}
              onChangeText={setRateText}
              keyboardType="decimal-pad"
              placeholder="12 800"
            />
          </Section>
        ) : null}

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
