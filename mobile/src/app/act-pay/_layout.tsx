import { Stack } from 'expo-router';
import { sheetStack } from '@/ui/stack';

export default function ActPayStack() {
  return (
    <Stack screenOptions={sheetStack}>
      <Stack.Screen name="index" />
    </Stack>
  );
}
