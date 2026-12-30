/**
 * Counterparty (customer / supplier) card typed on the phone: checks and the
 * request body for POST and PATCH /sales/counterparties. Same body as the web
 * form (frontend/src/lib/counterparty-form.ts): on PATCH the API treats
 * `undefined` as "leave unchanged" and `null` as "clear", so an emptied
 * optional field goes out as null.
 */

export const COUNTERPARTY_TYPES = ['CUSTOMER', 'SUPPLIER', 'BOTH', 'SALES_AGENT', 'DEALER'] as const;
export type CounterpartyKind = (typeof COUNTERPARTY_TYPES)[number];

export interface CounterpartyFormInput {
  type: CounterpartyKind;
  name: string;
  phone: string;
  inn: string;
  address: string;
  email: string;
  bankName: string;
  bankAccount: string;
  mfo: string;
}

export type CounterpartyProblem = 'noName' | 'badEmail';

/** What the stored card already holds, as the form starts from it. */
export interface CounterpartyLike {
  type: CounterpartyKind;
  name: string;
  phone?: string | null;
  inn?: string | null;
  address?: string | null;
  email?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  mfo?: string | null;
}

export function emptyCounterpartyForm(type: CounterpartyKind = 'CUSTOMER'): CounterpartyFormInput {
  return { type, name: '', phone: '', inn: '', address: '', email: '', bankName: '', bankAccount: '', mfo: '' };
}

export function counterpartyFormFrom(cp: CounterpartyLike): CounterpartyFormInput {
  return {
    type: cp.type,
    name: cp.name ?? '',
    phone: cp.phone ?? '',
    inn: cp.inn ?? '',
    address: cp.address ?? '',
    email: cp.email ?? '',
    bankName: cp.bankName ?? '',
    bankAccount: cp.bankAccount ?? '',
    mfo: cp.mfo ?? '',
  };
}

/** Loose check, like the browser's type="email": the API validates it again. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function counterpartyProblems(d: CounterpartyFormInput): CounterpartyProblem[] {
  const problems: CounterpartyProblem[] = [];
  if (!d.name.trim()) problems.push('noName');
  const email = d.email.trim();
  if (email && !EMAIL.test(email)) problems.push('badEmail');
  return problems;
}

const textOrNull = (value: string): string | null => value.trim() || null;

/** Request body; call only when counterpartyProblems() is empty. Folder, price list and discount stay as they are. */
export function counterpartyBody(d: CounterpartyFormInput) {
  return {
    type: d.type,
    name: d.name.trim(),
    phone: textOrNull(d.phone),
    inn: textOrNull(d.inn),
    address: textOrNull(d.address),
    email: textOrNull(d.email),
    bankName: textOrNull(d.bankName),
    bankAccount: textOrNull(d.bankAccount),
    mfo: textOrNull(d.mfo),
  };
}
