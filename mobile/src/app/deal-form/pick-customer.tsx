import { CounterpartyPicker } from '@/features/counterparty-pick';

export default function PickDealCustomer() {
  return <CounterpartyPicker scope="deal-form" only="customers" />;
}
