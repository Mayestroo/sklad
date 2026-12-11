/**
 * Shared types — Translatable field type
 * Used for bilingual (UZ/RU) fields stored as JSONB in PostgreSQL
 */

/** A field that stores values in both Uzbek and Russian */
export interface TranslatableField {
  uz: string;
  ru: string;
}

/** Supported UI locales */
export type SupportedLocale = 'uz' | 'ru';

/** Extract localized value from a translatable field */
export function getLocalizedValue(
  field: TranslatableField,
  locale: SupportedLocale,
): string {
  return field[locale] || field.uz || field.ru || '';
}


/**
 * Reads a bilingual JSON column (Prisma `JsonValue`) as a TranslatableField.
 * Throws instead of inventing a name when the stored value has the wrong
 * shape (ADR 0022).
 */
export function toTranslatableField(value: unknown, field = 'name'): TranslatableField {
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).uz === 'string' &&
    typeof (value as Record<string, unknown>).ru === 'string'
  ) {
    const { uz, ru } = value as TranslatableField;
    return { uz, ru };
  }
  throw new TypeError(`${field}: expected a { uz, ru } object, received ${JSON.stringify(value)}`);
}
