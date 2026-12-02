import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import { api } from '@/lib/api';
import { statusGroup } from '@/lib/production-math';
import { errorText, useSession } from '@/lib/session';
import { keys, useProductionDoc } from '@/features/queries';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FormKeyboardToolbar, Loading } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Cancels a production document with a reason (required by the server). A
 * running one returns its issued materials; a completed one is reversed.
 */
export default function CancelProduction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t } = useSession();
  const qc = useQueryClient();
  const q = useProductionDoc(id);
  const [reason, setReason] = useState('');

  const cancel = useMutation({
    mutationFn: () =>
      api(`/production/documents/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason: reason.trim() } }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: keys.productionDoc(id) });
      void qc.invalidateQueries({ queryKey: ['production-docs'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product'] });
      router.back();
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const group = statusGroup(q.data.status);

  const submit = () => {
    if (!reason.trim()) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), t('production.problem.noReason'));
      return;
    }
    showAlert(t('production.action.cancel'), t(`production.confirm.cancel.${group === 'cancelled' ? 'open' : group}` as const), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('production.action.cancel'), style: 'destructive', onPress: () => cancel.mutate() },
    ]);
  };

  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false, destructive = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : destructive ? c.red : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            title: q.data.docNumber,
            headerLeft: () => headerButton(t('common.back'), () => router.back()),
            headerRight: () => headerButton(t('production.action.cancel'), submit, true, cancel.isPending, true),
          }}
        />
        <Section title={t('production.cancelReason')} footer={t(`production.confirm.cancel.${group === 'cancelled' ? 'open' : group}` as const)}>
          <TextInput
            selectionColor={c.tint}
            value={reason}
            onChangeText={setReason}
            placeholder={t('production.reasonPlaceholder')}
            placeholderTextColor={c.tertiaryLabel as string}
            multiline
            autoFocus
            maxLength={500}
            style={[type.body, { color: c.label, padding: 16, minHeight: 96 }]}
            accessibilityLabel={t('production.cancelReason')}
          />
        </Section>
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}
