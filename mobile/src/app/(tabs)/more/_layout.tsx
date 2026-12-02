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
      <Stack.Screen name="notifications" options={{ title: t('push.title') }} />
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
      <Stack.Screen name="analytics" options={{ title: t('an.title') }} />
      <Stack.Screen name="accounting" options={{ title: t('acc.title') }} />
      <Stack.Screen name="accounting-card/[key]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="accounting-reports" options={{ title: t('acc.reports') }} />
      <Stack.Screen name="trial-balance" options={{ title: t('acc.tb') }} />
      <Stack.Screen name="journal" options={{ title: t('acc.movements') }} />
      <Stack.Screen name="journal-entry/[id]" options={{ title: '', headerLargeTitle: false }} />
    </Stack>
  );
}
