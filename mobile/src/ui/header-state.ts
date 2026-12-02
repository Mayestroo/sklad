import { useSyncExternalStore } from 'react';
import { Animated, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

/**
 * Android only (iOS does this natively): the iOS large-title behaviour for
 * `AndroidHeader`, keyed by route key.
 *
 * The header keeps one fixed height. The large title is the first row of the
 * screen's scroll content, so it scrolls away under the finger like any other
 * row; the header only fades its small centred title and hairline in from the
 * scroll offset. Nothing changes height while scrolling, so nothing jumps.
 */

/** Large title text of a screen, or null when the screen has none. */
const titles = new Map<string, string | null>();
const scrollY = new Map<string, Animated.Value>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The screen's scroll offset, as an Animated value the header interpolates. */
export function scrollValue(routeKey: string): Animated.Value {
  let value = scrollY.get(routeKey);
  if (!value) {
    value = new Animated.Value(0);
    scrollY.set(routeKey, value);
  }
  return value;
}

/**
 * Called by the header while rendering. The native stack renders the header
 * before the screen, so the content sees the title in the same pass (no
 * first-frame jump); `announceLargeTitle` tells already mounted content.
 */
export function primeLargeTitle(routeKey: string, title: string | null) {
  titles.set(routeKey, title);
}

export function announceLargeTitle() {
  listeners.forEach((l) => l());
}

export function forgetLargeTitle(routeKey: string) {
  titles.delete(routeKey);
  scrollY.delete(routeKey);
}

export function useLargeTitle(routeKey: string): string | null {
  return useSyncExternalStore(subscribe, () => titles.get(routeKey) ?? null);
}

export function onLargeTitleScroll(routeKey: string, e: NativeSyntheticEvent<NativeScrollEvent>) {
  // Drives the header's opacity interpolation directly, without a re-render.
  scrollValue(routeKey).setValue(Math.max(0, e.nativeEvent.contentOffset.y));
}

/** Scroll range over which the small title and hairline fade in. */
export const SMALL_TITLE_FADE: [number, number] = [26, 46];
