import { router, Stack } from 'expo-router';
import { useState, useSyncExternalStore } from 'react';
import type { Counterparty } from '@shared/types/sales';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { newCounterpartyHeader } from './add-new';
import { useCreatedPick } from './created-pick';
import { useCounterparties } from './queries';
import { CounterpartyRow } from './rows';

export type PickedCounterparty = { id: string; name: string } | null;

/**
 * Counterparty chosen on a picker screen, per form (`scope`). Forms are
 * separate routes inside a sheet, so the choice travels through this store.
 */
const picks = new Map<string, PickedCounterparty>();
const listeners = new Set<() => void>();

export const counterpartyPick = {
  get: (scope: string) => picks.get(scope) ?? null,
  set(scope: string, value: PickedCounterparty) {
    picks.set(scope, value);
    listeners.forEach((l) => l());
  },
};

export function useCounterpartyPick(scope: string): PickedCounterparty {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => picks.get(scope) ?? null,
  );
}

/**
 * Searchable counterparty list for a picker route. `only` keeps customers
 * (drops pure suppliers) or suppliers (drops pure customers).
 */
export function CounterpartyPicker({
  scope,
  only,
  selectedId,
  onPick,
}: {
  scope: string;
  only?: 'customers' | 'suppliers';
  /** With onPick: the form keeps the choice itself instead of this store. */
  selectedId?: string | null;
  onPick?: (cp: { id: string; name: string }) => void;
}) {
  const { t, can } = useSession();
  const stored = useCounterpartyPick(scope);
  const pickedId = onPick ? selectedId : stored?.id;
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useCounterparties(q, 'all');
  const pick = (cp: { id: string; name: string }) => {
    if (onPick) onPick(cp);
    else counterpartyPick.set(scope, cp);
    router.back();
  };
  useCreatedPick(`${scope}:created`, pick);
  const rows = (list.data ?? []).filter((cp: Counterparty) =>
    only === 'customers' ? cp.type !== 'SUPPLIER' : only === 'suppliers' ? cp.type !== 'CUSTOMER' : true,
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('cp.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
          ...(only === 'suppliers'
            ? newCounterpartyHeader(can, t('cpForm.newSupplier'), `${scope}:created`, 'SUPPLIER')
            : newCounterpartyHeader(can, t('cpForm.newCustomer'), `${scope}:created`, 'CUSTOMER')),
        }}
      />
      <GroupedList
        data={rows}
        keyExtractor={(cp) => cp.id}
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.people} title={t('common.empty')} />
          )
        }
        renderItem={(cp) => (
          <CounterpartyRow
            cp={cp}
            selected={pickedId === cp.id}
            onPress={() => pick({ id: cp.id, name: cp.name })}
          />
        )}
      />
    </>
  );
}
