import { CounterpartyPicker } from '@/features/counterparty-pick';
import { expenseDraft, useExpenseDraft } from '@/features/expense-draft';

/** Who provided the service (carrier, broker, customs agent): a supplier. */
export default function PickExpenseProvider() {
  const d = useExpenseDraft();
  return (
    <CounterpartyPicker
      scope="expense-form"
      only="suppliers"
      selectedId={d.counterparty?.id ?? null}
      onPick={(cp) => expenseDraft.set({ counterparty: cp })}
    />
  );
}
