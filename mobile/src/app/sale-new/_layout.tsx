import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function SaleNewStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('sales.new') }} />
      <Stack.Screen name="pick-customer" options={{ title: t('sales.pickCustomer') }} />
      <Stack.Screen name="pick-product" options={{ title: t('sales.pickProduct') }} />
    </Stack>
  );
}
