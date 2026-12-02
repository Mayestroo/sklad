import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  View,
  useColorScheme,
  type ColorValue,
  type SwitchProps,
  type TextInputProps,
} from 'react-native';
import { Text, TextInput } from './Text';
import { KeyboardToolbar } from 'react-native-keyboard-controller';
import { formatMoney } from '@shared/format/money';
import { useT, errorText } from '@/lib/session';
import { ApiError } from '@/lib/api';
import { Icon, icons, type IconName } from './Icon';
import { Spinner } from './Spinner';
import { radius, type, useColors } from './theme';

const glass = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** Shared money display (ADR 0010: the formatter already appends the code). */
export function money(amount: number | string | null | undefined, currency: string): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  return formatMoney(amount, currency);
}

export function Centered({ children }: { children: ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

export function Loading() {
  return (
    <Centered>
      <Spinner />
    </Centered>
  );
}

/** Empty / error / no-access state with an SF Symbol, iOS ContentUnavailableView style. */
export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: IconName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
}) {
  const c = useColors();
  return (
    <Centered>
      <Icon name={icon} size={44} color={c.secondaryLabel} />
      <Text style={[type.title3, { color: c.label, textAlign: 'center', marginTop: 12 }]}>{title}</Text>
      {message ? (
        <Text style={[type.subhead, { color: c.secondaryLabel, textAlign: 'center', marginTop: 4 }]}>
          {message}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: 16 }}>
          <PillButton label={action.label} onPress={action.onPress} />
        </View>
      ) : null}
    </Centered>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const offline = error instanceof ApiError && error.status === 0;
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <EmptyState
      icon={offline ? icons.wifiOff : forbidden ? icons.lock : icons.warning}
      title={forbidden ? t('common.noAccess') : t('common.error')}
      message={forbidden ? undefined : errorText(error, t)}
      action={onRetry && !forbidden ? { label: t('common.retry'), onPress: onRetry } : undefined}
    />
  );
}

/**
 * Capsule button. On iOS 26 it is interactive Liquid Glass (tinted for the
 * prominent variant); elsewhere a filled / tinted capsule.
 */
export function PillButton({
  label,
  icon,
  onPress,
  prominent,
  disabled,
  loading,
  destructive,
  large,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  prominent?: boolean;
  disabled?: boolean;
  loading?: boolean;
  destructive?: boolean;
  large?: boolean;
}) {
  const c = useColors();
  const accent = destructive ? c.red : c.tint;
  const fg = prominent ? '#FFFFFF' : accent;
  const inner = (
    <View style={[styles.pillInner, large && styles.pillLarge]}>
      {loading ? (
        <Spinner color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={large ? 18 : 16} color={fg} weight="semibold" /> : null}
          <Text style={[large ? type.headline : type.subhead, { color: fg, fontWeight: '600' }]}>{label}</Text>
        </>
      )}
    </View>
  );
  const press = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress();
  };
  return (
    <Pressable
      onPress={press}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed }) => [{ opacity: disabled ? 0.45 : pressed && !glass ? 0.7 : 1 }, large && { alignSelf: 'stretch' }]}
    >
      {glass ? (
        <GlassView
          isInteractive
          glassEffectStyle="regular"
          tintColor={prominent ? (accent as string) : undefined}
          style={styles.pill}
        >
          {inner}
        </GlassView>
      ) : (
        <View style={[styles.pill, { backgroundColor: prominent ? accent : c.fill }]}>{inner}</View>
      )}
    </Pressable>
  );
}

/** Floating glass bar pinned to the bottom of a form (total + primary action). */
export function FloatingBar({ children }: { children: ReactNode }) {
  const c = useColors();
  if (glass) {
    return (
      <View style={styles.floatingWrap} pointerEvents="box-none">
        <GlassView glassEffectStyle="regular" style={styles.floating}>
          {children}
        </GlassView>
      </View>
    );
  }
  return (
    <View style={styles.floatingWrap} pointerEvents="box-none">
      <View style={[styles.floating, styles.floatingSolid, { backgroundColor: c.cell }]}>{children}</View>
    </View>
  );
}

export function StatusPill({ label, color }: { label: string; color: ColorValue }) {
  return (
    <View style={[styles.status, { borderColor: color }]}>
      <Text style={[type.caption, { color, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

/** Big number tile for KPIs. */
export function Metric({
  label,
  values,
  icon,
  color,
  caption,
  onPress,
}: {
  label: string;
  /** One line per currency — never summed across currencies (ADR 0023). */
  values: string[];
  icon: IconName;
  color: ColorValue;
  caption?: string;
  onPress?: () => void;
}) {
  const c = useColors();
  const body = (
    <View style={[styles.metric, { backgroundColor: c.cell }]}>
      <View style={styles.metricHead}>
        <Icon name={icon} size={15} color={color} weight="semibold" />
        <Text style={[type.footnote, { color: c.secondaryLabel, fontWeight: '600', flex: 1 }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {(values.length ? values : ['—']).map((v) => (
        <Text
          key={v}
          style={[type.title3, { color: c.label, fontVariant: ['tabular-nums'] }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {v}
        </Text>
      ))}
      {caption ? <Text style={[type.caption, { color: c.secondaryLabel }]}>{caption}</Text> : null}
    </View>
  );
  if (!onPress) return <View style={{ flex: 1 }}>{body}</View>;
  return (
    <Pressable style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.75 : 1 })} onPress={onPress} accessibilityRole="button">
      {body}
    </Pressable>
  );
}

/**
 * Bar over the keyboard on form screens: previous / next field and Done.
 * Numeric keyboards have no return key, so without it there is no way to
 * close the keyboard. Pair it with `KEYBOARD_GAP_WITH_TOOLBAR`.
 */
export function FormKeyboardToolbar() {
  const t = useT();
  return (
    <KeyboardToolbar>
      <KeyboardToolbar.Prev />
      <KeyboardToolbar.Next />
      <KeyboardToolbar.Done text={t('common.done')} />
    </KeyboardToolbar>
  );
}

/** iOS-looking switch on both platforms (green track, white thumb). */
export function IosSwitch(props: SwitchProps) {
  const c = useColors();
  const off = useColorScheme() === 'dark' ? '#39393D' : '#E9E9EA';
  return (
    <Switch
      trackColor={{ false: off, true: c.green as string }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={off}
      {...props}
    />
  );
}

/** Label + text input row for grouped forms. */
export function FieldRow({
  label,
  ...input
}: TextInputProps & { label: string }) {
  const c = useColors();
  return (
    <View style={styles.field}>
      <Text style={[type.body, { color: c.label, minWidth: 96 }]}>{label}</Text>
      <TextInput
        selectionColor={c.tint}
        placeholderTextColor={c.tertiaryLabel as string}
        style={[type.body, styles.fieldInput, { color: c.label }]}
        accessibilityLabel={label}
        {...input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, minHeight: 280 },
  pill: { borderRadius: radius.pill, overflow: 'hidden' },
  pillInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, minHeight: 40 },
  pillLarge: { paddingVertical: 15, minHeight: 52 },
  floatingWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 28 },
  floating: { borderRadius: 30, borderCurve: 'continuous', padding: 12, gap: 10 },
  floatingSolid: { elevation: 8, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } },
  status: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' },
  metric: { borderRadius: radius.card, borderCurve: 'continuous', padding: 14, gap: 4, minHeight: 92 },
  metricHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  field: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, gap: 12 },
  fieldInput: { flex: 1, textAlign: 'right', paddingVertical: 12 },
});
