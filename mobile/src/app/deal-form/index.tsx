import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { Text } from '@/ui/Text';
import { api } from '@/lib/api';
import { dealAmount, dealProblems } from '@/lib/deal-math';
import { errorText, useSession } from '@/lib/session';
import { counterpartyPick, useCounterpartyPick } from '@/features/counterparty-pick';
import { DEAL_STAGES, keys, useDeal, type Deal, type DealStage } from '@/features/queries';
import { CURRENCIES, type Currency } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FormKeyboardToolbar, Loading } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

const SCOPE = 'deal-form';

/** New deal, or with `id` edits one (title, customer, amount and currency, stage). */
export default function DealForm() {
  const { id, stage: stageParam } = useLocalSearchParams<{ id?: string; stage?: DealStage }>();
  const existing = useDeal(id ?? '');
  // The picker store starts from the deal being edited, or empty.
  const [seeded, setSeeded] = useState<string | null>(null);
  const seedKey = id ? (existing.data ? id : null) : 'new';
  if (seedKey && seeded !== seedKey) {
    setSeeded(seedKey);
    const cp = existing.data?.counterparty;
    counterpartyPick.set(SCOPE, id && cp ? { id: cp.id, name: cp.name } : null);
  }

  if (id && existing.isPending) return <Loading />;
  if (id && (existing.isError || !existing.data)) {
    return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  }
  const initialStage =
    stageParam && (DEAL_STAGES as readonly string[]).includes(stageParam) ? stageParam : 'LEAD';
  return <DealFormBody deal={existing.data ?? null} initialStage={initialStage} />;
}

function DealFormBody({ deal, initialStage }: { deal: Deal | null; initialStage: DealStage }) {
  const c = useColors();
  const { t } = useSession();
  const qc = useQueryClient();
  const isEdit = !!deal;
  const id = deal?.id ?? '';
  const customer = useCounterpartyPick(SCOPE);

  const [title, setTitle] = useState(deal?.title ?? '');
  const [amountText, setAmountText] = useState(deal && Number(deal.amount) > 0 ? String(deal.amount) : '');
  // No currency until chosen: a nonzero amount needs one (ADR 0022).
  const [currency, setCurrency] = useState<Currency | null>(deal?.currency ?? null);
  const [stage, setStage] = useState<DealStage>(deal?.stage ?? initialStage);

  const save = useMutation({
    mutationFn: () => {
      const amount = dealAmount(amountText)!;
      const body = {
        title: title.trim(),
        counterpartyId: customer!.id,
        amount,
        ...(currency ? { currency } : {}),
        ...(isEdit ? {} : { stage }),
      };
      return isEdit
        ? api<Deal>(`/sales/deals/${encodeURIComponent(id)}`, { method: 'PATCH', body })
        : api<Deal>('/sales/deals', { method: 'POST', body });
    },
    onSuccess: (deal) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['deals'] });
      void qc.invalidateQueries({ queryKey: keys.deal(deal.id) });
      counterpartyPick.set(SCOPE, null);
      router.back();
      if (!isEdit) router.push(`/more/deal/${deal.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    const problems = dealProblems({ title, counterpartyId: customer?.id ?? null, amountText, currency });
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`crm.problem.${p}` as const)}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const close = () => {
    counterpartyPick.set(SCOPE, null);
    router.back();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            title: isEdit ? t('crm.edit') : t('crm.new'),
            headerLeft: () => headerButton(t('common.cancel'), close),
            headerRight: () => headerButton(t('common.save'), submit, true, save.isPending),
          }}
        />

        <Section>
          <FieldRow label={t('crm.dealTitle')} value={title} onChangeText={setTitle} placeholder={t('crm.titlePlaceholder')} autoFocus={!isEdit} />
          <Row
            icon={icons.person}
            iconColor={c.indigo}
            title={t('sales.customer')}
            value={customer?.name ?? t('common.select')}
            valueColor={customer ? c.label : c.tint}
            onPress={() => router.push('/deal-form/pick-customer')}
          />
        </Section>

        <Section title={t('crm.amount')} footer={t('crm.amountHint')}>
          <FieldRow label={t('crm.amount')} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" />
          {CURRENCIES.map((cur) => (
            <Row key={cur} title={cur} selected={currency === cur} onPress={() => setCurrency(cur)} />
          ))}
        </Section>

        {!isEdit ? (
          <Section title={t('crm.stageTitle')}>
            {DEAL_STAGES.map((s) => (
              <Row key={s} title={t(`crm.stage.${s}` as const)} selected={stage === s} onPress={() => setStage(s)} />
            ))}
          </Section>
        ) : null}
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}
