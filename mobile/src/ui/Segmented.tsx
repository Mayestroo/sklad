import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View, useColorScheme } from 'react-native';
import { Text } from './Text';
import { radius, type, useColors } from './theme';

/**
 * Capsule segmented control in the iOS 26 shape (rounded track, sliding
 * thumb). Pure RN so it renders the same on Android.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  /** Null: nothing chosen yet (e.g. a currency the operator must pick, ADR 0022). */
  value: T | null;
  onChange: (value: T) => void;
}) {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  const [width, setWidth] = useState(0);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const index = Math.max(0, selectedIndex);
  const segment = options.length ? (width - 4) / options.length : 0;
  const [x] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(x, { toValue: index * segment, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
  }, [index, segment, x]);

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: c.fill }]}
    >
      {width > 0 && selectedIndex >= 0 ? (
        <Animated.View
          style={[
            styles.thumb,
            { width: segment, backgroundColor: dark ? '#636366' : '#FFFFFF', transform: [{ translateX: x }] },
          ]}
        />
      ) : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              if (Platform.OS === 'ios') void Haptics.selectionAsync();
              onChange(o.value);
            }}
            style={styles.segment}
          >
            <Text
              numberOfLines={1}
              style={[type.footnote, { color: c.label, fontWeight: selected ? '600' : '500' }]}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: radius.pill, padding: 2, height: 36 },
  thumb: {
    position: 'absolute',
    top: 2,
    left: 2,
    bottom: 2,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});
