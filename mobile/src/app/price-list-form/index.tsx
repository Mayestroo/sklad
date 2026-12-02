import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable } from 'react-native';
import { Text } from '@/ui/Text';
import { api } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import { keys, usePriceLists, type PriceList } from '@/features/queries';
import { CURRENCIES, type Currency } from '@/features/sale-draft';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, FieldRow, FormKeyboardToolbar, IosSwitch, Loading } from '@/ui/Bits';
import { GroupedScreen, KEYBOARD_GAP_WITH_TOOLBAR, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/**
 * Creates a price list, or with `id` edits its name, currency and the
 * default flag, and deletes it. Same fields and endpoints as the web page.
 */
export default function PriceListForm() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;
  const lists = usePriceLists(isEdit);
  const pl = isEdit ? (lists.data ?? []).find((x) => x.id === id) : undefined;

  const [nameUz, setNameUz] = useState('');
  const [nameRu, setNameRu] = useState('');
  // No currency is preselected for a new list: the operator picks it (ADR 0022).
  const [currency, setCurrency] = useState<Currency | null>(null);
  const [isDefault, setDefault] = useState(false);

  const filled = useRef(false);
  useEffect(() => {
    if (pl && !filled.current) {
      filled.current = true;
      const name = typeof pl.name === 'string' ? { uz: pl.name, ru: pl.name } : pl.name;
      setNameUz(name.uz || name.ru || '');
      setNameRu(name.ru || name.uz || '');
      setCurrency((CURRENCIES as readonly string[]).includes(pl.currency) ? (pl.currency as Currency) : null);
      setDefault(Boolean(pl.isDefault));
    }
  }, [pl]);

  const done = async (created?: PriceList) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await qc.invalidateQueries({ queryKey: keys.priceLists });
    router.back();
    if (created?.id) router.push(`/more/price-list/${created.id}`);
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showAlert(t('common.error'), errorText(e, t));
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: { uz: nameUz.trim(), ru: nameRu.trim() || nameUz.trim() },
        currency: currency!,
        isDefault,
      };
      return isEdit
        ? api<PriceList>(`/sales/price-lists/${encodeURIComponent(id)}`, { method: 'PATCH', body })
        : api<PriceList>('/sales/price-lists', { method: 'POST', body });
    },
    onSuccess: (res) => void done(isEdit ? undefined : res),
    onError: failed,
  });

  const remove = useMutation({
    mutationFn: () => api(`/sales/price-lists/${encodeURIComponent(id!)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await qc.invalidateQueries({ queryKey: keys.priceLists });
      router.back();
      // The list screen behind this sheet no longer exists.
      if (router.canGoBack()) router.back();
    },
    onError: failed,
  });

  const submit = () => {
    const problems: string[] = [];
    if (!nameUz.trim()) problems.push(t('prices.problem.name'));
    if (!currency) problems.push(t('prices.problem.currency'));
    if (problems.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showAlert(t('common.error'), problems.map((p) => `• ${p}`).join('\n'));
      return;
    }
    save.mutate();
  };

  const confirmDelete = () => {
    if (!pl) return;
    showAlert(t('prices.deleteTitle'), t('prices.deleteConfirm', { name: localized(pl.name, locale) }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => remove.mutate() },
    ]);
  };

  const busy = save.isPending || remove.isPending;
  const headerButton = (label: string, onPress: () => void, bold = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[type.body, { color: disabled ? c.tertiaryLabel : c.tint, fontWeight: bold ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );

  if (isEdit && lists.isPending) return <Loading />;
  if (isEdit && (lists.isError || !pl)) return <ErrorState error={lists.error} onRetry={() => void lists.refetch()} />;

  return (
    <>
      <GroupedScreen bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}>
        <Stack.Screen
          options={{
            title: isEdit ? t('prices.edit') : t('prices.new'),
            headerLeft: () => headerButton(t('common.cancel'), () => router.back()),
            headerRight: () => headerButton(isEdit ? t('common.save') : t('prices.create'), submit, true, busy),
          }}
        />

        <Section>
          <FieldRow
            label={t('prices.nameUz')}
            value={nameUz}
            onChangeText={setNameUz}
            placeholder={t('prices.namePlaceholder')}
            autoFocus={!isEdit}
          />
          <FieldRow label={t('prices.nameRu')} value={nameRu} onChangeText={setNameRu} placeholder={t('common.optional')} />
        </Section>

        <Section title={t('sales.currency')}>
          {CURRENCIES.map((cur) => (
            <Row key={cur} title={cur} selected={currency === cur} onPress={() => setCurrency(cur)} />
          ))}
        </Section>

        <Section footer={t('prices.defaultHint')}>
          <Row title={t('prices.defaultLabel')} trailing={<IosSwitch value={isDefault} onValueChange={setDefault} />} />
        </Section>

        {isEdit && pl && !pl.isDefault && can('sales:delete') ? (
          <Section footer={t('prices.deleteHint')}>
            <Row destructive title={t('common.delete')} onPress={confirmDelete} />
          </Section>
        ) : null}
      </GroupedScreen>
      <FormKeyboardToolbar />
    </>
  );
}
