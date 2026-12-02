import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function PaymentNewStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('finance.newPayment') }} />
      <Stack.Screen name="pick-counterparty" options={{ title: t('finance.counterparty') }} />
    </Stack>
  );
}
