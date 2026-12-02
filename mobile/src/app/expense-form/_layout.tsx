import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function ExpenseFormStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('expenses.new') }} />
      <Stack.Screen name="pick-receipt" options={{ title: t('expenses.receipt') }} />
      <Stack.Screen name="pick-counterparty" options={{ title: t('expenses.provider') }} />
    </Stack>
  );
}
