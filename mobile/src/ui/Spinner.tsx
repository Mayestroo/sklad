import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Platform, StyleSheet, View, type ColorValue } from 'react-native';
import { useColors } from './theme';

const SPOKES = 8;

/**
 * Activity indicator. iOS uses the system one; Android draws the iOS spoke
 * wheel (8 fading spokes turning in steps) instead of the Material ring.
 */
export function Spinner({ color, size = 20 }: { color?: ColorValue; size?: number }) {
  const c = useColors();
  if (Platform.OS === 'ios') return <ActivityIndicator color={color} />;
  return <SpokeWheel color={color ?? c.secondaryLabel} size={size} />;
}

function SpokeWheel({ color, size }: { color: ColorValue; size: number }) {
  const [turn] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: 800,
        // Jump one spoke at a time, like UIActivityIndicatorView.
        easing: (t) => Math.floor(t * SPOKES) / SPOKES,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);

  const spokeW = Math.max(2, size / 10);
  const spokeH = size * 0.28;
  return (
    <Animated.View
      accessibilityRole="progressbar"
      style={{
        width: size,
        height: size,
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
      }}
    >
      {Array.from({ length: SPOKES }, (_, i) => (
        <View
          key={i}
          style={[StyleSheet.absoluteFill, { alignItems: 'center', transform: [{ rotate: `${(i * 360) / SPOKES}deg` }] }]}
        >
          <View
            style={{
              width: spokeW,
              height: spokeH,
              borderRadius: spokeW / 2,
              backgroundColor: color,
              // Leading spoke is solid; the tail (counter-clockwise behind it) fades out.
              opacity: 1 - (((SPOKES - i) % SPOKES) / SPOKES) * 0.85,
            }}
          />
        </View>
      ))}
    </Animated.View>
  );
}
