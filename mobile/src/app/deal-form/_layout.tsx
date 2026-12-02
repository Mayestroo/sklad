import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function DealFormStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('crm.new') }} />
      <Stack.Screen name="pick-customer" options={{ title: t('sales.pickCustomer') }} />
    </Stack>
  );
}
