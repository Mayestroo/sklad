import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { largeTitleStack } from '@/ui/stack';

export default function SalesStack() {
  const t = useT();
  return (
    <Stack screenOptions={largeTitleStack}>
      <Stack.Screen name="index" options={{ title: t('sales.title') }} />
      <Stack.Screen name="invoice/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="order/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="return/[id]" options={{ title: '', headerLargeTitle: false }} />
    </Stack>
  );
}
