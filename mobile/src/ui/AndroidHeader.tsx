import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
  type TextStyle,
} from 'react-native';
import { Text, TextInput } from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackHeaderProps } from 'expo-router';
import { useT } from '@/lib/session';
import { useTitleCollapsed } from './header-state';
import { Icon, icons } from './Icon';
import { radius, type, useColors } from './theme';

type SearchOptions = NonNullable<NativeStackHeaderProps['options']['headerSearchBarOptions']>;
type SearchEvent = Parameters<NonNullable<SearchOptions['onChangeText']>>[0];

/**
 * iOS-style navigation bar for Android, used as the native stack's `header`.
 * The system Android toolbar is Material (left-aligned title, arrow, no large
 * titles); this draws the iOS layout instead: chevron back button, centred
 * title, an optional large title that collapses on scroll, and a search
 * field under it.
 */
export function AndroidHeader({ options, route, navigation, back }: NativeStackHeaderProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const collapsed = useTitleCollapsed(route.key);

  const transparent = !!options.headerTransparent;
  const tint = (options.headerTintColor ?? c.tint) as ColorValue;
  const titleColor = (StyleSheet.flatten(options.headerTitleStyle as TextStyle)?.color ?? c.label) as ColorValue;
  const title = typeof options.headerTitle === 'string' ? options.headerTitle : (options.title ?? '');
  const large = !!(options.headerLargeTitleEnabled ?? options.headerLargeTitle);
  const showLarge = large && !collapsed;
  const canGoBack = !!back;

  const left = options.headerLeft
    ? options.headerLeft({ tintColor: tint, canGoBack })
    : canGoBack
      ? <BackButton tint={tint} onPress={() => navigation.goBack()} />
      : null;
  const right = options.headerRight?.({ tintColor: tint, canGoBack });

  return (
    <View
      style={[
        { paddingTop: insets.top, backgroundColor: transparent ? 'transparent' : c.groupedBackground },
        transparent && StyleSheet.absoluteFill,
        transparent && { bottom: undefined },
      ]}
    >
      <View style={styles.bar}>
        <Text
          style={[type.headline, styles.title, { color: titleColor, opacity: showLarge ? 0 : 1 }]}
          numberOfLines={1}
          accessibilityRole="header"
        >
          {title}
        </Text>
        <View style={styles.side}>{left}</View>
        <View style={[styles.side, styles.right]}>{right}</View>
      </View>
      {showLarge ? (
        <Text style={[type.largeTitle, styles.largeTitle, { color: c.label }]} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {options.headerSearchBarOptions ? <SearchField options={options.headerSearchBarOptions} /> : null}
      {large && collapsed && !transparent ? <View style={[styles.hairline, { backgroundColor: c.separator }]} /> : null}
    </View>
  );
}

function BackButton({ tint, onPress }: { tint: ColorValue; onPress: () => void }) {
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={t('common.back')}
      style={({ pressed }) => [styles.back, { opacity: pressed ? 0.4 : 1 }]}
    >
      <Icon name={icons.back} size={22} color={tint} weight="semibold" />
    </Pressable>
  );
}

function SearchField({ options }: { options: SearchOptions }) {
  const c = useColors();
  const t = useT();
  const [text, setText] = useState('');
  const emit = (value: string) => ({ nativeEvent: { text: value } }) as unknown as SearchEvent;
  const change = (value: string) => {
    setText(value);
    options.onChangeText?.(emit(value));
  };
  return (
    <View style={[styles.search, { backgroundColor: c.fill }]}>
      <Icon name={icons.search} size={18} color={c.secondaryLabel} />
      <TextInput
        selectionColor={c.tint}
        value={text}
        onChangeText={change}
        placeholder={options.placeholder ?? t('common.search')}
        placeholderTextColor={c.secondaryLabel as string}
        autoCapitalize={options.autoCapitalize === 'systemDefault' ? undefined : options.autoCapitalize}
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={() => options.onSearchButtonPress?.(emit(text))}
        style={[type.body, styles.searchInput, { color: c.label }]}
        accessibilityLabel={options.placeholder ?? t('common.search')}
      />
      {text ? (
        <Pressable onPress={() => change('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.clear')}>
          <Icon name={icons.clear} size={18} color={c.tertiaryLabel} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  side: { minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8 },
  right: { justifyContent: 'flex-end' },
  title: { position: 'absolute', left: 88, right: 88, textAlign: 'center' },
  back: { height: 44, justifyContent: 'center', paddingRight: 8 },
  largeTitle: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
    paddingHorizontal: 10,
    height: 38,
    borderRadius: radius.pill,
  },
  searchInput: { flex: 1, paddingVertical: 0 },
  hairline: { height: StyleSheet.hairlineWidth },
});
