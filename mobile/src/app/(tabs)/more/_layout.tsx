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
      <Stack.Screen name="transfers" options={{ title: t('stock.transfers') }} />
      <Stack.Screen name="sessions" options={{ title: t('sessions.title') }} />
      <Stack.Screen name="deals" options={{ title: t('crm.title') }} />
      <Stack.Screen name="service-acts" options={{ title: t('acts.title') }} />
      <Stack.Screen name="production" options={{ title: t('production.title') }} />
      <Stack.Screen name="expenses" options={{ title: t('expenses.title') }} />
      <Stack.Screen name="expense/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="production-doc/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="service-act/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="deal/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="transfer/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="inventory-docs" options={{ title: t('stock.docs') }} />
      <Stack.Screen name="inventory-doc/[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="price-list/[id]" options={{ title: '', headerLargeTitle: false }} />
    </Stack>
  );
}
