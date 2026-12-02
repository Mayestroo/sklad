import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function ActFormStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('acts.new') }} />
      <Stack.Screen name="pick-counterparty" options={{ title: t('acts.counterparty') }} />
      <Stack.Screen name="pick-service" options={{ title: t('acts.addService') }} />
    </Stack>
  );
}
