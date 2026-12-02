import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { largeTitleStack } from '@/ui/stack';

export default function MoreStack() {
  const t = useT();
  return (
    <Stack screenOptions={largeTitleStack}>
      <Stack.Screen name="index" options={{ title: t('more.title') }} />
      <Stack.Screen name="counterparties" options={{ title: t('cp.title') }} />
      <Stack.Screen name="counterparty/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="purchases" options={{ title: t('purchases.title') }} />
      <Stack.Screen name="purchase/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="price-lists" options={{ title: t('prices.title') }} />
      <Stack.Screen name="price-list/[id]" options={{ title: '', headerLargeTitle: false }} />
    </Stack>
  );
}
