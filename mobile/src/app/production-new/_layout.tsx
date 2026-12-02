import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function ProductionNewStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('production.new') }} />
      <Stack.Screen name="pick-recipe" options={{ title: t('production.recipe') }} />
    </Stack>
  );
}
