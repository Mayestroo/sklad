import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

/**
 * A card created from inside a picker ("+ new customer" over the customer
 * list). The create form is its own sheet: it leaves the new record here
 * under the picker's scope and closes; when the picker is back in focus it
 * takes the record, applies it to its form and closes as if it had been
 * tapped in the list.
 */
const pending = new Map<string, unknown>();

export const createdPick = {
  set(scope: string, value: unknown) {
    pending.set(scope, value);
  },
};

export function useCreatedPick<T>(scope: string, apply: (value: T) => void) {
  useFocusEffect(
    useCallback(() => {
      if (!pending.has(scope)) return;
      const value = pending.get(scope) as T;
      pending.delete(scope);
      apply(value);
    }, [scope, apply]),
  );
}
