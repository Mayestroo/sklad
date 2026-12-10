import { router } from 'expo-router';
import { Pressable } from 'react-native';
import type { CounterpartyKind } from '@/lib/counterparty-form-math';
import { useSession } from '@/lib/session';
import { Icon, icons } from '@/ui/Icon';
import { useColors } from '@/ui/theme';

/** "+" in a navigation bar. */
export function HeaderAddButton({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      style={{ paddingHorizontal: 6 }}
    >
      <Icon name={icons.plus} size={22} color={c.tint} weight="semibold" />
    </Pressable>
  );
}

/**
 * Header "+" on a counterparty picker: opens the new-counterparty form, which
 * hands the new card back under `scope` (see useCreatedPick). Hidden without
 * the right to create counterparties.
 */
export function newCounterpartyHeader(
  can: ReturnType<typeof useSession>['can'],
  label: string,
  scope: string,
  type: CounterpartyKind,
) {
  if (!can('sales:create')) return {};
  return {
    headerRight: () => (
      <HeaderAddButton
        label={label}
        onPress={() => router.push({ pathname: '/counterparty-form', params: { scope, type } })}
      />
    ),
  };
}
