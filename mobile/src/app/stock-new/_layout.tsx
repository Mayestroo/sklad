import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function StockNewStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('stock.newTransfer') }} />
      <Stack.Screen name="pick-product" options={{ title: t('sales.pickProduct') }} />
    </Stack>
  );
}
