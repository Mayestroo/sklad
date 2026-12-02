import { Platform, PlatformColor, useColorScheme, type ColorValue } from 'react-native';

/**
 * Semantic colours. On iOS these are the system dynamic colours, so light /
 * dark, increased contrast and tinting follow the OS exactly. Android gets a
 * matching static palette for the current scheme.
 */
export interface Colors {
  tint: ColorValue;
  background: ColorValue;
  groupedBackground: ColorValue;
  cell: ColorValue;
  label: ColorValue;
  secondaryLabel: ColorValue;
  tertiaryLabel: ColorValue;
  separator: ColorValue;
  fill: ColorValue;
  green: ColorValue;
  red: ColorValue;
  orange: ColorValue;
  blue: ColorValue;
  indigo: ColorValue;
  teal: ColorValue;
  purple: ColorValue;
  gray: ColorValue;
}

const ios: Colors = {
  tint: PlatformColor('systemBlue'),
  background: PlatformColor('systemBackground'),
  groupedBackground: PlatformColor('systemGroupedBackground'),
  cell: PlatformColor('secondarySystemGroupedBackground'),
  label: PlatformColor('label'),
  secondaryLabel: PlatformColor('secondaryLabel'),
  tertiaryLabel: PlatformColor('tertiaryLabel'),
  separator: PlatformColor('separator'),
  fill: PlatformColor('tertiarySystemFill'),
  green: PlatformColor('systemGreen'),
  red: PlatformColor('systemRed'),
  orange: PlatformColor('systemOrange'),
  blue: PlatformColor('systemBlue'),
  indigo: PlatformColor('systemIndigo'),
  teal: PlatformColor('systemTeal'),
  purple: PlatformColor('systemPurple'),
  gray: PlatformColor('systemGray'),
};

const light: Colors = {
  tint: '#007AFF',
  background: '#FFFFFF',
  groupedBackground: '#F2F2F7',
  cell: '#FFFFFF',
  label: '#000000',
  secondaryLabel: 'rgba(60,60,67,0.6)',
  tertiaryLabel: 'rgba(60,60,67,0.3)',
  separator: 'rgba(60,60,67,0.29)',
  fill: 'rgba(118,118,128,0.12)',
  green: '#34C759',
  red: '#FF3B30',
  orange: '#FF9500',
  blue: '#007AFF',
  indigo: '#5856D6',
  teal: '#30B0C7',
  purple: '#AF52DE',
  gray: '#8E8E93',
};

const dark: Colors = {
  tint: '#0A84FF',
  background: '#000000',
  groupedBackground: '#000000',
  cell: '#1C1C1E',
  label: '#FFFFFF',
  secondaryLabel: 'rgba(235,235,245,0.6)',
  tertiaryLabel: 'rgba(235,235,245,0.3)',
  separator: 'rgba(84,84,88,0.6)',
  fill: 'rgba(118,118,128,0.24)',
  green: '#30D158',
  red: '#FF453A',
  orange: '#FF9F0A',
  blue: '#0A84FF',
  indigo: '#5E5CE6',
  teal: '#40C8E0',
  purple: '#BF5AF2',
  gray: '#8E8E93',
};

export function useColors(): Colors {
  const scheme = useColorScheme();
  if (Platform.OS === 'ios') return ios;
  return scheme === 'dark' ? dark : light;
}

/** iOS 26 type ramp (SF Pro sizes; Android falls back to Roboto at the same sizes). */
export const type = {
  largeTitle: { fontSize: 34, fontWeight: '700' as const, letterSpacing: 0.4 },
  title1: { fontSize: 28, fontWeight: '700' as const },
  title2: { fontSize: 22, fontWeight: '700' as const },
  title3: { fontSize: 20, fontWeight: '600' as const },
  headline: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 17, fontWeight: '400' as const },
  callout: { fontSize: 16, fontWeight: '400' as const },
  subhead: { fontSize: 15, fontWeight: '400' as const },
  footnote: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '400' as const },
};

/** iOS 26 inset-grouped sections use larger, continuous corners. */
export const radius = { cell: 26, card: 22, control: 14, pill: 999 };
