import type { MessageKey } from './messages';

const KNOWN = ['piece', 'kg', 'liter', 'meter', 'box', 'pack'] as const;
type Known = (typeof KNOWN)[number];

/** Localized unit of measure; custom units are shown as entered. */
export function unitLabel(unit: string | null | undefined, t: (k: MessageKey) => string): string {
  if (!unit) return '';
  return (KNOWN as readonly string[]).includes(unit) ? t(`unit.${unit as Known}`) : unit;
}
