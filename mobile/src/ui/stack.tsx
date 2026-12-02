import { Platform } from 'react-native';
import type { NativeStackNavigationOptions } from 'expo-router';
import { AndroidHeader } from './AndroidHeader';

const android = Platform.OS === 'android';

/**
 * Android gets the iOS look too: our own navigation bar instead of the
 * Material toolbar, and the iOS push transition.
 */
const androidStack: NativeStackNavigationOptions = android
  ? { header: (props) => <AndroidHeader {...props} />, animation: 'ios_from_right' }
  : {};

/**
 * Header options shared by every tab's stack: iOS large titles over a
 * transparent Liquid Glass header (the SDK 58 default on iOS 26).
 */
export const largeTitleStack: NativeStackNavigationOptions = {
  headerLargeTitle: true,
  headerLargeTitleShadowVisible: false,
  headerShadowVisible: false,
  headerBackButtonDisplayMode: 'minimal',
  ...androidStack,
};

/** Stacks inside a sheet (new sale, new payment): small titles. */
export const sheetStack: NativeStackNavigationOptions = {
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  ...androidStack,
};

/** A sheet over the tabs: iOS page sheet, slides up from the bottom on Android. */
export const sheetScreen: NativeStackNavigationOptions = {
  presentation: 'modal',
  ...(android ? { animation: 'slide_from_bottom' } : {}),
};

/** A single screen with a header in a stack that hides headers by default. */
export const headerScreen: NativeStackNavigationOptions = { headerShown: true, ...androidStack };
