import { useSyncExternalStore } from 'react';
import { LayoutAnimation, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

/**
 * Android only: whether a screen's large title has collapsed into the small
 * centred title, keyed by route key. The scrollable screen writes it, the
 * custom header (`AndroidHeader`) reads it. iOS does this natively.
 */
const collapsed = new Map<string, boolean>();
const listeners = new Set<() => void>();

function set(key: string, value: boolean) {
  if ((collapsed.get(key) ?? false) === value) return;
  // Animate the header (and the content below it) into the new height.
  LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
  collapsed.set(key, value);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTitleCollapsed(routeKey: string): boolean {
  return useSyncExternalStore(subscribe, () => collapsed.get(routeKey) ?? false);
}

/** Collapse once scrolled past the large title; expand only back at the top. */
const COLLAPSE_AT = 40;
/** Collapsing grows the viewport by the large-title height, so a short list could bounce between states. */
const MIN_SCROLL_RANGE = 120;

export function onLargeTitleScroll(routeKey: string, e: NativeSyntheticEvent<NativeScrollEvent>) {
  const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
  const y = contentOffset.y;
  const isCollapsed = collapsed.get(routeKey) ?? false;
  if (!isCollapsed && y > COLLAPSE_AT && contentSize.height - layoutMeasurement.height > MIN_SCROLL_RANGE) {
    set(routeKey, true);
  } else if (isCollapsed && y <= 0) {
    set(routeKey, false);
  }
}
