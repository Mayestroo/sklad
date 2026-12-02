import { CounterpartyPicker } from '@/features/counterparty-pick';
import { actDraft, useActDraft } from '@/features/service-act-draft';

/** Provided services go to customers, received ones come from suppliers. */
export default function PickActCounterparty() {
  const d = useActDraft();
  return (
    <CounterpartyPicker
      scope="act-form"
      only={d.type === 'PROVIDED' ? 'customers' : 'suppliers'}
      selectedId={d.counterparty?.id ?? null}
      onPick={actDraft.setCounterparty}
    />
  );
}
