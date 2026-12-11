import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { isCashAccountCurrencyValid } from '@shared/types/cash-account-policy';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { ALLOCATION_METHODS, EXPENSE_TYPES, expenseProblems, includedVat } from '@/lib/expense-math';
import { parseDecimal } from '@/lib/sale-draft-math';
import { errorText, useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { keys, useCashAccounts, usePurchaseExpense, type ExpenseAllocationPreview, type PurchaseExpense } from '@/features/queries';
import { expenseDraft, useExpenseDraft } from '@/features/expense-draft';
import { CURRENCIES } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { EmptyState, ErrorState, FieldRow, FloatingBar, FormKeyboardToolbar, IosSwitch, Loading, money, PillButton } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';
import { requiresExchangeRate } from '@shared/constants/currency';

/**
 * New additional expense for a posted receipt, or with `?id=` a draft being
 * edited. The allocation preview (the same calculation the server posts)
 * shows how the amount spreads over the receipt lines before saving.
 */
export default function ExpenseForm() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;
  const existing = usePurchaseExpense(id ?? '');
  const accounts = useCashAccounts();
  const d = useExpenseDraft();

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (!isEdit) {
      started.current = true;
      expenseDraft.reset();
    } else if (existing.data) {
      started.current = true;
      expenseDraft.load(existing.data);
    }
  }, [isEdit, existing.data]);

  const amount = parseDecimal(d.amountText);
  const rate = parseDecimal(d.rateText);
  const vat = parseDecimal(d.vatText);
  const payAccounts = (accounts.data ?? []).filter(
    (a) => a.isActive && a.currency === d.currency && isCashAccountCurrencyValid(a),
  );

  // Preview once the inputs it needs are valid; debounced while typing.
  const previewInput = useDebounced(
    JSON.stringify({ receiptId: d.receipt?.id, amount, currency: d.currency, rate, method: d.method }),
  );
  const pi = JSON.parse(previewInput) as { receiptId?: string; amount: number | null; currency: string; rate: number | null; method: string };
  const previewReady = !!pi.receiptId && pi.amount !== null && pi.amount > 0 && !!pi.currency && (!requiresExchangeRate(pi.currency) || (pi.rate !== null && pi.rate > 0));
  const preview = useQuery({
    queryKey: ['expense-preview', previewInput],
    queryFn: () =>
      api<ExpenseAllocationPreview>('/purchases/additional-expenses/preview-allocation', {
        method: 'POST',
        body: {
          receiptId: pi.receiptId,
          amount: pi.amount,
          currency: pi.currency,
          ...(pi.currency && requiresExchangeRate(pi.currency) ? { exchangeRate: pi.rate } : {}),
          allocationMethod: pi.method,
        },
      }),
    enabled: previewReady,
    placeholderData: (prev) => prev,
  });

  const save = useMutation({
    mutationFn: async (post: boolean) => {
      const body = {
        expenseType: d.expenseType,
        counterpartyId: d.counterparty!.id,
        receiptId: d.receipt!.id,
        amount: amount!,
        currency: d.currency,
        ...(d.currency && requiresExchangeRate(d.currency) ? { exchangeRate: rate! } : {}),
        vatRate: vat!,
        allocationMethod: d.method,
        isPaid: d.isPaid,
        ...(d.isPaid ? { cashAccountId: d.cashAccountId! } : {}),
        comment: d.comment.trim() || undefined,
      };
      const saved = d.expenseId
        ? await api<PurchaseExpense>(`/purchases/additional-expenses/${encodeURIComponent(d.expenseId)}`, { method: 'PUT', body })
        : await api<PurchaseExpense>('/purchases/additional-expenses', { method: 'POST', body });
      if (post) await api(`/purchases/additional-expenses/${encodeURIComponent(saved.id)}/post`, { method: 'POST' });
      return saved;
    },
    onSuccess: (saved) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['purchase-expenses'] });
      void qc.invalidateQueries({ queryKey: keys.expense(saved.id) });
      void qc.invalidateQueries({ queryKey: ['purchase'] });
      void qc.invalidateQueries({ queryKey: keys.accounts });
      const wasEdit = !!d.expenseId;
      expenseDraft.reset();
      if (wasEdit) {
        router.back();
        return;
      }
      router.dismissAll();
      router.push(`/more/expense/${saved.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
      void qc.invalidateQueries({ queryKey: ['purchase-expenses'] });
    },
  });

  const submit = (post: boolean) => {
    const problems = expenseProblems({
      receiptId: d.receipt?.id ?? null,
      counterpartyId: d.counterparty?.id ?? null,
      amount,
      currency: d.currency,
      exchangeRate: rate,
      vatRate: vat,
      isPaid: d.isPaid,
      cashAccountId: d.cashAccountId && payAccounts.some((a) => a.id === d.cashAccountId) ? d.cashAccountId : null,
    });
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`expenses.problem.${p}` as const)}`).join('\n'));
      return;
    }
    if (post) {
      showAlert(t('expenses.action.post'), t('expenses.confirm.post'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('acts.saveAndPost'), onPress: () => save.mutate(true) },
      ]);
    } else save.mutate(false);
  };

  const close = () => {
    expenseDraft.reset();
    router.back();
  };

  if (isEdit && existing.isPending) return <Loading />;
  if (isEdit && (existing.isError || !existing.data)) return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  if (isEdit && existing.data && existing.data.status !== 'DRAFT') return <EmptyState icon={icons.lock} title={t('expenses.onlyDraft')} />;

  const receiptCurrency = preview.data?.receiptCurrency ?? d.receipt?.currency ?? d.currency ?? '';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: isEdit ? t('expenses.edit') : t('expenses.new'),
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
            icon={icons.truck}
            iconColor={c.orange}
            title={t('expenses.receipt')}
            value={d.receipt ? d.receipt.docNumber : t('common.select')}
            detail={d.receipt?.supplier}
            valueColor={d.receipt ? c.label : c.tint}
            onPress={() => router.push('/expense-form/pick-receipt')}
          />
          <Row
            icon={icons.person}
            iconColor={c.indigo}
            title={t('expenses.provider')}
            value={d.counterparty?.name ?? t('common.select')}
            valueColor={d.counterparty ? c.label : c.tint}
            onPress={() => router.push('/expense-form/pick-counterparty')}
          />
        </Section>

        <Section title={t('expenses.typeTitle')}>
          {EXPENSE_TYPES.map((ty) => (
            <Row key={ty} title={t(`expenses.type.${ty}` as const)} selected={d.expenseType === ty} onPress={() => expenseDraft.set({ expenseType: ty })} />
          ))}
        </Section>

        <Section title={t('expenses.amountTitle')} footer={vat && vat > 0 && amount && d.currency ? t('expenses.vatFooter', { vat: money(includedVat(amount, vat), d.currency) }) : undefined}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={CURRENCIES.map((cur) => ({ value: cur, label: cur }))}
              value={d.currency}
              onChange={(cur) => expenseDraft.set({ currency: cur, cashAccountId: null })}
            />
          </View>
          <FieldRow label={`${t('crm.amount')}, ${d.currency ?? ''}`} value={d.amountText} onChangeText={(v) => expenseDraft.set({ amountText: v })} keyboardType="decimal-pad" placeholder="0" />
          {d.currency && requiresExchangeRate(d.currency) ? (
            <FieldRow label={t('sales.rate', { currency: d.currency ?? '' })} value={d.rateText} onChangeText={(v) => expenseDraft.set({ rateText: v })} keyboardType="decimal-pad" placeholder="12 800" />
          ) : null}
          <FieldRow label={t('expenses.vatRate')} value={d.vatText} onChangeText={(v) => expenseDraft.set({ vatText: v })} keyboardType="decimal-pad" />
        </Section>

        <Section title={t('expenses.method')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={ALLOCATION_METHODS.map((m) => ({ value: m, label: t(`expenses.methodOf.${m}` as const) }))}
              value={d.method}
              onChange={(m) => expenseDraft.set({ method: m })}
            />
          </View>
        </Section>

        {preview.data ? (
          <Section title={t('expenses.allocation')} footer={t('expenses.allocationFooter', { currency: receiptCurrency })}>
            {preview.data.items.map((it) => (
              <Row
                key={it.receiptItemId}
                title={localized(it.productName as never, locale) || '—'}
                subtitle={`${money(it.initialLandedCost, receiptCurrency)} → ${money(it.newLandedCost, receiptCurrency)} (+${it.costIncreasePercent}%)`}
                value={money(it.allocatedAmount, preview.data!.currency)}
                valueColor={c.label}
              />
            ))}
          </Section>
        ) : preview.isError && previewReady ? (
          <Section title={t('expenses.allocation')}>
            <Row title={errorText(preview.error, t)} />
          </Section>
        ) : null}

        <Section title={t('expenses.payment')} footer={d.isPaid ? undefined : t('expenses.creditHint')}>
          <Row title={t('expenses.paidNow')} trailing={<IosSwitch value={d.isPaid} onValueChange={(v) => expenseDraft.set({ isPaid: v })} />} />
          {d.isPaid
            ? payAccounts.map((a) => (
                <Row
                  key={a.id}
                  icon={a.accountType === 'BANK' ? icons.building : icons.banknote}
                  iconColor={a.accountType === 'BANK' ? c.indigo : c.green}
                  title={localized(a.name, locale)}
                  subtitle={money(a.balance, a.currency)}
                  selected={d.cashAccountId === a.id}
                  onPress={() => expenseDraft.set({ cashAccountId: a.id })}
                />
              ))
            : null}
          {d.isPaid && payAccounts.length === 0 ? <Row title={t('purchases.noAccountInCurrency', { currency: d.currency ?? '' })} /> : null}
        </Section>

        <Section title={t('common.comment')}>
          <TextInput
            selectionColor={c.tint}
            value={d.comment}
            onChangeText={(v) => expenseDraft.set({ comment: v })}
            placeholder={t('common.optional')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            style={[type.body, { color: c.label, padding: 16, minHeight: 64 }]}
            accessibilityLabel={t('common.comment')}
          />
        </Section>
      </GroupedScreen>

      <FloatingBar>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <PillButton large label={t('sales.saveDraft')} onPress={() => submit(false)} disabled={save.isPending} />
          </View>
          {can('inventory:edit') ? (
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
