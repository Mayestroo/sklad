import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function PurchaseNewStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('purchases.new') }} />
      <Stack.Screen name="pick-supplier" options={{ title: t('purchases.pickSupplier') }} />
      <Stack.Screen name="pick-product" options={{ title: t('sales.pickProduct') }} />
    </Stack>
  );
}
