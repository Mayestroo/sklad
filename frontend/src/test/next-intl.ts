import { vi } from 'vitest';
import uzMessages from '../../messages/uz.json';
import ruMessages from '../../messages/ru.json';

type Locale = 'uz' | 'ru';

/**
 * A `next-intl` module for tests that translates with the real messages,
 * so a test sees the same text a user does:
 *
 *   vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz'));
 *
 * Pass a function to switch the language during a test: `mockNextIntl(() => locale)`.
 *
 * `{ keysOutside: true }` keeps the older convention of tests written against
 * keys: namespaces other than `screens.*` return the key itself.
 */
export async function mockNextIntl(
  locale: Locale | (() => Locale) = 'uz',
  { keysOutside = false }: { keysOutside?: boolean } = {},
) {
  const actual = await vi.importActual<typeof import('next-intl')>('next-intl');
  const current = typeof locale === 'function' ? locale : () => locale;
  // One translator per language and namespace, stable across renders like next-intl's own.
  const translators = new Map<string, ReturnType<typeof actual.createTranslator>>();
  const keyOnly = Object.assign((key: string) => key, { raw: (key: string) => key, has: () => true });
  const useTranslations = (namespace?: string) => {
    if (keysOutside && !namespace?.startsWith('screens')) return keyOnly as unknown as ReturnType<typeof actual.createTranslator>;
    const loc = current();
    const key = loc + ':' + (namespace ?? '');
    let t = translators.get(key);
    if (!t) {
      const messages = loc === 'ru' ? ruMessages : uzMessages;
      t = actual.createTranslator({ locale: loc, messages, namespace: namespace as never });
      translators.set(key, t);
    }
    return t;
  };
  return { ...actual, useLocale: () => current(), useTranslations };
}
