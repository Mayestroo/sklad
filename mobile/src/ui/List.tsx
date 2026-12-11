import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
  type ScrollViewProps,
} from 'react-native';
import { Text } from './Text';
import * as Haptics from 'expo-haptics';
import { useRoute } from 'expo-router';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { onLargeTitleScroll } from './header-state';
import { LargeTitle } from './LargeTitle';
import { Icon, icons, type IconName } from './Icon';
import { refreshControl } from './refresh';
import { radius, type, useColors } from './theme';

/** Space kept between the keyboard and the focused field. */
export const KEYBOARD_GAP = 24;
/** The same, when a `KeyboardToolbar` sits on top of the keyboard. */
export const KEYBOARD_GAP_WITH_TOOLBAR = 72;

/**
 * Scrollable grouped screen. `contentInsetAdjustmentBehavior="automatic"`
 * lets the iOS large title collapse and content slide under the Liquid
 * Glass header and tab bar. On both platforms it scrolls the focused field
 * above the keyboard; on Android the large title is its first row and its
 * scroll offset fades in the small title of `AndroidHeader`.
 */
export function GroupedScreen({
  children,
  refreshing,
  onRefresh,
  onScroll,
  bottomOffset = KEYBOARD_GAP,
  ...rest
}: ScrollViewProps & { refreshing?: boolean; onRefresh?: () => void; bottomOffset?: number }) {
  const c = useColors();
  const route = useRoute();
  return (
    <KeyboardAwareScrollView
      bottomOffset={bottomOffset}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={(e) => {
        if (Platform.OS === 'android') onLargeTitleScroll(route.key, e);
        onScroll?.(e);
      }}
      style={{ flex: 1, backgroundColor: c.groupedBackground }}
      contentContainerStyle={styles.screenContent}
      refreshControl={refreshControl(c, refreshing, onRefresh)}
      {...rest}
    >
      <LargeTitle />
      {children}
    </KeyboardAwareScrollView>
  );
}

export function Section({
  title,
  footer,
  children,
  right,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
  right?: ReactNode;
}) {
  const c = useColors();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {title || right ? (
        <View style={styles.sectionHeader}>
          {title ? (
            <Text style={[type.headline, { color: c.label, flex: 1 }]} accessibilityRole="header">
              {title}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {right}
        </View>
      ) : null}
      {items.length > 0 ? (
        <View style={[styles.group, { backgroundColor: c.cell }]}>
          {items.map((child, i) => (
            <Fragment key={child.key ?? i}>
              {i > 0 ? <View style={[styles.separator, { backgroundColor: c.separator }]} /> : null}
              {child}
            </Fragment>
          ))}
        </View>
      ) : null}
      {footer ? (
        <Text style={[type.footnote, styles.footer, { color: c.secondaryLabel }]}>{footer}</Text>
      ) : null}
    </View>
  );
}

/** Rounded-square tinted icon, like Settings.app rows. */
export function IconTile({ name, color, size = 30 }: { name: IconName; color: ColorValue; size?: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: color }]}>
      <Icon name={name} size={size * 0.56} color="#FFFFFF" />
    </View>
  );
}

export function Row({
  title,
  subtitle,
  value,
  valueColor,
  detail,
  icon,
  iconColor,
  leading,
  trailing,
  onPress,
  chevron,
  destructive,
  tint,
  selected,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string | null;
  value?: string | null;
  valueColor?: ColorValue;
  detail?: string | null;
  icon?: IconName;
  iconColor?: ColorValue;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  tint?: boolean;
  selected?: boolean;
  accessibilityLabel?: string;
}) {
  const c = useColors();
  const titleColor = destructive ? c.red : tint ? c.tint : c.label;
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && { backgroundColor: c.fill }]}>
      {leading ?? (icon ? <IconTile name={icon} color={iconColor ?? c.gray} /> : null)}
      <View style={styles.rowText}>
        <Text style={[type.body, { color: titleColor }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.subhead, { color: c.secondaryLabel }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value || detail ? (
        <View style={styles.rowValue}>
          {value ? (
            <Text
              style={[type.body, { color: valueColor ?? c.secondaryLabel, fontVariant: ['tabular-nums'] }]}
              numberOfLines={1}
            >
              {value}
            </Text>
          ) : null}
          {detail ? (
            <Text style={[type.footnote, { color: c.secondaryLabel }]} numberOfLines={1}>
              {detail}
            </Text>
          ) : null}
        </View>
      ) : null}
      {trailing}
      {selected ? <Icon name={icons.check} size={17} color={c.tint} weight="semibold" /> : null}
      {chevron ?? (onPress && !selected && !destructive && !tint) ? (
        <Icon name={icons.chevron} size={13} color={c.tertiaryLabel} weight="semibold" />
      ) : null}
    </View>
  );

  if (!onPress) return content(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={() => {
        if (Platform.OS === 'ios') void Haptics.selectionAsync();
        onPress();
      }}
    >
      {/* iOS-style highlight on both platforms (no Material ripple). */}
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screenContent: { paddingBottom: 48, paddingTop: 8 },
  section: { marginTop: 20, marginHorizontal: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, marginBottom: 8, gap: 8 },
  group: { borderRadius: radius.cell, borderCurve: 'continuous', overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  footer: { paddingHorizontal: 16, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, paddingVertical: 11, gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowValue: { alignItems: 'flex-end', maxWidth: '55%', gap: 2 },
  tile: { borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
});
