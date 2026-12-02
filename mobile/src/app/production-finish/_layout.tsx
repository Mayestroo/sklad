import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { sheetStack } from '@/ui/stack';

export default function ProductionFinishStack() {
  const t = useT();
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" options={{ title: t('production.action.finish') }} />
    </Stack>
  );
}
