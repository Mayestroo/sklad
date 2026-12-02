import type { ComponentPropsWithRef } from 'react';
import { Platform, Text as RNText, TextInput as RNTextInput } from 'react-native';

/**
 * Android draws text in Inter (closest open font to SF Pro, which Apple only
 * licenses for Apple platforms). It is linked by the expo-font plugin in
 * app.json as one XML family, so `fontWeight` picks the 400/500/600/700 face.
 * iOS keeps the system font. Import `Text` / `TextInput` from here, not from
 * react-native; an explicit `fontFamily` in `style` still wins.
 */
const inter = Platform.OS === 'android' ? ({ fontFamily: 'Inter' } as const) : null;

export function Text({ style, ...rest }: ComponentPropsWithRef<typeof RNText>) {
  return <RNText {...rest} style={inter ? [inter, style] : style} />;
}

export function TextInput({ style, ...rest }: ComponentPropsWithRef<typeof RNTextInput>) {
  return <RNTextInput {...rest} style={inter ? [inter, style] : style} />;
}
