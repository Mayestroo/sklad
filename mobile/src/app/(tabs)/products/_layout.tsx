import { Stack } from 'expo-router';
import { useT } from '@/lib/session';
import { largeTitleStack } from '@/ui/stack';

export default function ProductsStack() {
  const t = useT();
  return (
    <Stack screenOptions={largeTitleStack}>
      <Stack.Screen name="index" options={{ title: t('products.title') }} />
      <Stack.Screen name="[id]" options={{ title: '', headerLargeTitle: false }} />
    </Stack>
  );
}
