/**
 * Currency constants shared by the API, the web app and the mobile app.
 *
 * This file has no imports on purpose: it is loaded as-is by Node's test
 * runner (frontend `node --test`), Metro (mobile) and tsc (backend).
 */

/**
 * The ledger (functional) currency: journal lines, FIFO landed cost, COGS
 * and the accounting reports are kept in it (ADR 0006). A defined currency,
 * never a fallback for a missing one (ADR 0022).
 */
export const LEDGER_CURRENCY = 'UZS' as const;
export type LedgerCurrency = typeof LEDGER_CURRENCY;

/**
 * Currencies a document, cash account or price may carry. Changing this list
 * needs a coordinated DTO, service and database CHECK constraint update.
 */
export const SUPPORTED_CURRENCIES = ['USD', 'UZS'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return (
    typeof value === 'string' &&
    (SUPPORTED_CURRENCIES as readonly string[]).includes(value)
  );
}

/** True for the ledger currency, whose exchange rate to itself is always 1. */
export function isLedgerCurrency(value: unknown): value is LedgerCurrency {
  return value === LEDGER_CURRENCY;
}

/**
 * A document in any other currency must carry an explicit exchange rate
 * greater than zero (ADR 0022); it never defaults to 1.
 */
export function requiresExchangeRate(currency: string): boolean {
  return currency !== LEDGER_CURRENCY;
}

/** Supported currencies with the ledger currency first, for selects. */
export const CURRENCY_CODES_FOR_SELECT: readonly SupportedCurrency[] = [
  LEDGER_CURRENCY,
  ...SUPPORTED_CURRENCIES.filter((code) => code !== LEDGER_CURRENCY),
];
