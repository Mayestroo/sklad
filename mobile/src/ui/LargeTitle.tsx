import { useRoute } from 'expo-router';
import { Platform, StyleSheet } from 'react-native';
import { useLargeTitle } from './header-state';
import { Text } from './Text';
import { type, useColors } from './theme';

/**
 * Android: the iOS large title as the first row of the scroll content, so it
 * scrolls away with the list (iOS draws it natively in the navigation bar).
 * Renders nothing on iOS or on screens without a large title.
 */
export function LargeTitle() {
  const route = useRoute();
  const title = useLargeTitle(route.key);
  const c = useColors();
  if (Platform.OS !== 'android' || !title) return null;
  return (
    <Text style={[type.largeTitle, styles.title, { color: c.label }]} numberOfLines={1} accessibilityRole="header">
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 6 },
});
