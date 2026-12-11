import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Counterparty } from '@shared/types/sales';
import { Text } from '@/ui/Text';
import { api } from '@/lib/api';
import {
  COUNTERPARTY_TYPES,
  counterpartyBody,
  counterpartyFormFrom,
  counterpartyProblems,
  emptyCounterpartyForm,
  type CounterpartyFormInput,
  type CounterpartyKind,
} from '@/lib/counterparty-form-math';
import { errorText, useSession } from '@/lib/session';
import { createdPick } from '@/features/created-pick';
import { keys, useCounterparty } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FormKeyboardToolbar, Loading } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { type, useColors } from '@/ui/theme';

type Params = { id?: string; type?: CounterpartyKind; scope?: string };

/**
 * New customer or supplier, or with `id` edits one: kind, name, phone, STIR,
 * address, email and bank details. Folder, price list and discount stay on
 * the web. With `scope` (opened from a picker) the new card is handed back
 * to that picker, which selects it.
 */
export default function CounterpartyForm() {
  const { id, type: typeParam, scope } = useLocalSearchParams<Params>();
  const existing = useCounterparty(id ?? '');

  if (id && existing.isPending) return <Loading />;
  if (id && (existing.isError || !existing.data)) {
    return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  }
  const initialType = typeParam && (COUNTERPARTY_TYPES as readonly string[]).includes(typeParam) ? typeParam : 'CUSTOMER';
  const initial = existing.data ? counterpartyFormFrom(existing.data) : emptyCounterpartyForm(initialType);
  return <CounterpartyFormBody id={id ?? null} initial={initial} scope={scope ?? null} />;
}

function CounterpartyFormBody({ id, initial, scope }: { id: string | null; initial: CounterpartyFormInput; scope: string | null }) {
  const c = useColors();
  const { t } = useSession();
  const qc = useQueryClient();
  const [d, setD] = useState(initial);
  const set = (patch: Partial<CounterpartyFormInput>) => setD((prev) => ({ ...prev, ...patch }));

  const save = useMutation({
    mutationFn: () => {
      const body = counterpartyBody(d);
      return id
        ? api<Counterparty>(`/sales/counterparties/${encodeURIComponent(id)}`, { method: 'PATCH', body })
        : api<Counterparty>('/sales/counterparties', { method: 'POST', body });
    },
    onSuccess: (cp) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: ['counterparties'] });
      void qc.invalidateQueries({ queryKey: keys.counterparty(cp.id) });
      if (scope) createdPick.set(scope, { id: cp.id, name: cp.name });
      router.back();
      if (!id && !scope) router.push(`/more/counterparty/${cp.id}`);
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  const submit = () => {
    const problems = counterpartyProblems(d);
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${t(`cpForm.problem.${p}` as const)}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR} contentContainerStyle={{ paddingBottom: 60 }}>
        <Stack.Screen
          options={{
            title: id ? t('cpForm.editTitle') : t('cpForm.title'),
            headerLeft: () => headerButton(t('common.cancel'), () => router.back()),
            headerRight: () => headerButton(id ? t('common.save') : t('productNew.create'), submit, true, save.isPending),
          }}
        />

        <Section title={t('cpForm.kind')}>
          <View style={{ padding: 10 }}>
            <Segmented
              options={COUNTERPARTY_TYPES.map((k) => ({ value: k, label: t(`cpForm.kindOf.${k}` as const) }))}
              value={d.type}
              onChange={(v) => set({ type: v })}
            />
          </View>
        </Section>

        <Section footer={t('cpForm.nameHint')}>
          <FieldRow
            label={t('cpForm.name')}
            value={d.name}
            onChangeText={(v) => set({ name: v })}
            placeholder={t('cpForm.namePlaceholder')}
            autoFocus={!id}
          />
          <FieldRow
            label={t('cp.phone')}
            value={d.phone}
            onChangeText={(v) => set({ phone: v })}
            placeholder="+998 90 123 45 67"
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
          />
        </Section>

        <Section>
          <FieldRow
            label={t('cp.inn')}
            value={d.inn}
            onChangeText={(v) => set({ inn: v })}
            placeholder={t('common.optional')}
            keyboardType="number-pad"
          />
          <FieldRow
            label={t('cp.address')}
            value={d.address}
            onChangeText={(v) => set({ address: v })}
            placeholder={t('common.optional')}
          />
          <FieldRow
            label={t('cpForm.email')}
            value={d.email}
            onChangeText={(v) => set({ email: v })}
            placeholder={t('common.optional')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
        </Section>

        <Section title={t('cpForm.bank')}>
          <FieldRow
            label={t('cpForm.bankName')}
            value={d.bankName}
            onChangeText={(v) => set({ bankName: v })}
            placeholder={t('common.optional')}
          />
          <FieldRow
            label={t('cpForm.bankAccount')}
            value={d.bankAccount}
            onChangeText={(v) => set({ bankAccount: v })}
            placeholder={t('common.optional')}
            keyboardType="number-pad"
          />
          <FieldRow
            label={t('cpForm.mfo')}
            value={d.mfo}
            onChangeText={(v) => set({ mfo: v })}
            placeholder={t('common.optional')}
            keyboardType="number-pad"
          />
        </Section>
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}
