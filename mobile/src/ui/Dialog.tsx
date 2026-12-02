import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native';
import { Text } from './Text';
import { useT } from '@/lib/session';
import {
  arrangeButtons,
  backButton,
  createDialogQueue,
  type DialogButton,
  type DialogRequest,
} from '@/lib/dialog-queue';
import { radius, type, useColors } from './theme';

export type { DialogButton } from '@/lib/dialog-queue';

const queue = createDialogQueue();

/**
 * Drop-in for `Alert.alert`. iOS shows the system alert; Android shows an
 * iOS 26 style alert from `<DialogHost />` instead of the Material dialog.
 */
export function showAlert(title: string, message?: string, buttons?: DialogButton[]): void {
  if (Platform.OS === 'ios') {
    Alert.alert(title, message, buttons);
    return;
  }
  queue.push(title, message, buttons);
}

/** Mount once in the root layout (inside the session provider, for the OK label). */
export function DialogHost() {
  const current = useSyncExternalStore(queue.subscribe, queue.current, queue.current);
  if (Platform.OS === 'ios' || !current) return null;
  // Keyed by id so each alert gets its own entrance animation.
  return <AlertModal key={current.id} request={current} />;
}

function AlertModal({ request }: { request: DialogRequest }) {
  const c = useColors();
  const t = useT();
  const dark = useColorScheme() === 'dark';
  const layout = arrangeButtons(request.buttons, t('common.ok'));
  const [appear] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(appear, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [appear]);

  const press = (button: DialogButton) => {
    // Close first, so an alert opened from onPress queues behind nothing.
    queue.dismiss(request.id);
    button.onPress?.();
  };

  const onBack = () => {
    const b = backButton(request.buttons);
    if (b) press(b);
  };

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onBack}
    >
      <View style={[styles.backdrop, { backgroundColor: dark ? 'rgba(0,0,0,0.48)' : 'rgba(0,0,0,0.2)' }]}>
        <Animated.View
          accessibilityViewIsModal
          accessibilityRole="alert"
          style={[
            styles.card,
            { backgroundColor: dark ? '#2C2C2E' : '#FFFFFF' },
            {
              opacity: appear,
              transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] }) }],
            },
          ]}
        >
          <Text accessibilityRole="header" style={[type.headline, { color: c.label }]}>
            {request.title}
          </Text>
          {request.message ? (
            <Text style={[type.subhead, styles.message, { color: c.label }]}>{request.message}</Text>
          ) : null}
          <View style={[styles.buttons, layout.direction === 'row' ? styles.row : styles.column]}>
            {layout.buttons.map((b, i) => (
              <AlertButton
                key={`${i}-${b.text ?? ''}`}
                button={b}
                label={b.text ?? t('common.ok')}
                grow={layout.direction === 'row'}
                onPress={() => press(b)}
              />
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function AlertButton({
  button,
  label,
  grow,
  onPress,
}: {
  button: DialogButton;
  label: string;
  grow: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  const prominent = (button.style ?? 'default') === 'default';
  const bg = prominent ? c.tint : c.fill;
  const fg = prominent ? '#FFFFFF' : button.style === 'destructive' ? c.red : c.label;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.button, grow && styles.grow, { backgroundColor: bg, opacity: pressed ? 0.7 : 1 }]}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit style={[type.body, { color: fg, fontWeight: '600' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 34,
    borderCurve: 'continuous',
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 16,
    elevation: 24,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 10 },
  },
  message: { marginTop: 6 },
  buttons: { marginTop: 18, gap: 8 },
  row: { flexDirection: 'row' },
  column: { flexDirection: 'column' },
  button: {
    minHeight: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  grow: { flex: 1 },
});
