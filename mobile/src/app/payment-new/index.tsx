import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { keys, useCashAccounts, useCounterparty } from '@/features/queries';
import { paymentCounterparty, usePaymentCounterparty } from '@/features/payment-draft';
import { showAlert } from '@/ui/Dialog';
import { FieldRow, FormKeyboardToolbar, IosSwitch, Loading, ErrorState } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { radius, type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

type Direction = 'INCOME' | 'EXPENSE';

export default function NewPayment() {
  const c = useColors();
  const { t, locale } = useSession();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{
    accountId?: string;
    counterpartyId?: string;
    currency?: string;
    direction?: Direction;
  }>();

  const [direction, setDirection] = useState<Direction>(params.direction ?? 'INCOME');
  const [chosenAccountId, setAccountId] = useState(params.accountId ?? '');
  const [amountText, setAmountText] = useState('');
  const [rateText, setRateText] = useState('');
  const [comment, setComment] = useState('');
  const [isAdvance, setIsAdvance] = useState(false);
  const counterparty = usePaymentCounterparty();

  const accounts = useCashAccounts();
  const preset = useCounterparty(params.counterpartyId ?? '');

  // Start clean; take the counterparty the caller passed in.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      paymentCounterparty.set(null);
    }
  }, []);
  const presetApplied = useRef(false);
  useEffect(() => {
    if (params.counterpartyId && preset.data && !presetApplied.current) {
      presetApplied.current = true;
      paymentCounterparty.set({ id: preset.data.id, name: preset.data.name });
    }
  }, [params.counterpartyId, preset.data]);

  const list = (accounts.data ?? []).filter((a) => !params.currency || a.currency === params.currency);
  // A single matching account needs no choice.
  const accountId = chosenAccountId || (list.length === 1 ? list[0].id : '');

  const account = accounts.data?.find((a) => a.id === accountId);
  const amount = parseDecimal(amountText);
  const rate = parseDecimal(rateText);
  const needsRate = !!account && account.currency !== LEDGER_CURRENCY;

  const save = useMutation({
    mutationFn: () =>
      api(direction === 'INCOME' ? '/finance/income' : '/finance/expense', {
        method: 'POST',
        body: {
          accountId: account!.id,
          amount: amount!,
          // Cash accounts are isolated by currency: the money is in the account's currency.
          currency: account!.currency,
          ...(needsRate ? { exchangeRate: rate! } : {}),
          ...(counterparty
            ? {
                counterpartyId: counterparty.id,
                settlementSide: direction === 'INCOME' ? 'CUSTOMER' : 'SUPPLIER',
                ...(isAdvance ? { isAdvance: true } : {}),
              }
            : {}),
          comment: comment.trim() || undefined,
        },
      }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: keys.accounts });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: ['counterparty'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['invoice'] });
      paymentCounterparty.set(null);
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
    if (needsRate && !(rate && rate > 0)) problems.push(t('sales.problem.noExchangeRate'));
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${p}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text
        style={[
          type.body,
          {
            color: disabled ? c.tertiaryLabel : c.tint,
            fontWeight: bold ? '600' : '400',
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            headerLeft: () =>
              headerButton(t('common.cancel'), () => {
                paymentCounterparty.set(null);
                router.back();
              }),
            headerRight: () => headerButton(t('common.save'), submit, true, save.isPending),
          }}
        />

        <View style={{ marginHorizontal: 16, marginTop: 8 }}>
          <Segmented
            options={[
              { value: 'INCOME', label: t('finance.income') },
              { value: 'EXPENSE', label: t('finance.expense') },
            ]}
            value={direction}
            onChange={setDirection}
          />
        </View>

        <View style={[styles.amountBox, { backgroundColor: c.cell }]}>
          <TextInput
            selectionColor={c.tint}
            value={amountText}
            onChangeText={setAmountText}
            placeholder="0"
            placeholderTextColor={c.tertiaryLabel as string}
            keyboardType="decimal-pad"
            autoFocus
            style={[styles.amount, { color: direction === 'INCOME' ? c.green : c.label }]}
            accessibilityLabel={t('finance.amount')}
          />
          <Text style={[type.title3, { color: c.secondaryLabel }]}>{account?.currency ?? ''}</Text>
        </View>

        {accounts.isPending ? (
          <Loading />
        ) : accounts.isError ? (
          <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : (
          <Section title={t('finance.account')}>
            {list.map((a) => (
              <Row
                key={a.id}
                icon={a.accountType === 'BANK' ? icons.building : icons.banknote}
                iconColor={a.accountType === 'BANK' ? c.indigo : c.green}
                title={localized(a.name, locale)}
                subtitle={a.currency}
                selected={a.id === accountId}
                onPress={() => setAccountId(a.id)}
              />
            ))}
          </Section>
        )}

        {needsRate ? (
          <Section>
            <FieldRow
              label={t('sales.rate', { currency: account!.currency })}
              value={rateText}
              onChangeText={setRateText}
              keyboardType="decimal-pad"
              placeholder="12 800"
            />
          </Section>
        ) : null}

        <Section footer={counterparty && isAdvance ? t('finance.advanceHint') : undefined}>
          <Row
            icon={icons.person}
            iconColor={c.indigo}
            title={t('finance.counterparty')}
            value={counterparty?.name ?? t('finance.noCounterparty')}
            valueColor={counterparty ? c.label : undefined}
            onPress={() => router.push('/payment-new/pick-counterparty')}
          />
          {counterparty ? (
            <Row
              title={t('finance.advance')}
              trailing={
                <IosSwitch value={isAdvance} onValueChange={setIsAdvance} accessibilityLabel={t('finance.advance')} />
              }
            />
          ) : null}
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={comment}
            onChangeText={setComment}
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
  amount: {
    flex: 1,
    fontSize: 40,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
