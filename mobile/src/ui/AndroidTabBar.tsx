import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, useColorScheme } from 'react-native';
import { Text } from './Text';
import { radius, useColors } from './theme';

const PAD = 4;

/**
 * iOS 26-style floating capsule tab bar for Android, in place of the Material
 * bottom navigation. One tinted selection capsule sits behind the tabs and
 * slides to the selected one, like the Liquid Glass bar. Routes named in
 * `hidden` (no permission) are left out.
 */
export function AndroidTabBar({ state, descriptors, emitter, navigateToTab, insets, hidden }: BottomTabBarProps & { hidden: ReadonlySet<string> }) {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  const visible = state.routes.filter((r) => !hidden.has(r.name));
  const selected = Math.max(0, visible.findIndex((r) => r.key === state.routes[state.index]?.key));

  const [width, setWidth] = useState(0);
  const itemWidth = visible.length ? (width - PAD * 2) / visible.length : 0;
  const [x] = useState(() => new Animated.Value(0));
  const placed = useRef(false);

  useEffect(() => {
    if (!itemWidth) return;
    const to = selected * itemWidth;
    if (!placed.current) {
      // First layout: put the capsule in place without sliding in from the left.
      placed.current = true;
      x.setValue(to);
      return;
    }
    Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 18, bounciness: 6 }).start();
  }, [selected, itemWidth, x]);

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 8) + 4, backgroundColor: c.groupedBackground }]}>
      <View
        style={[styles.capsule, { backgroundColor: c.cell }]}
        accessibilityRole="tablist"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {itemWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.selection,
              {
                width: itemWidth,
                // Tinted, translucent selection like the iOS 26 tab bar.
                backgroundColor: dark ? 'rgba(10,132,255,0.24)' : 'rgba(0,122,255,0.12)',
                transform: [{ translateX: x }],
              },
            ]}
          />
        ) : null}
        {visible.map((route) => {
          const { options } = descriptors[route.key];
          const focused = route.key === state.routes[state.index]?.key;
          const color = (focused ? c.tint : c.label) as string;
          const label = options.title ?? route.name;
          const press = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            // Tapping the current tab lets its stack pop to the top (the stack listens for tabPress).
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };
          return (
            <Pressable
              key={route.key}
              onPress={press}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={({ pressed }) => [styles.item, pressed && !focused && { opacity: 0.55 }]}
            >
              {options.tabBarIcon?.({ focused, color, size: 24 })}
              <Text style={[styles.label, { color, fontWeight: focused ? '700' : '500' }]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingTop: 6 },
  capsule: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: PAD,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  selection: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: radius.pill },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, height: 54 },
  label: { fontSize: 10, letterSpacing: 0.1 },
});
