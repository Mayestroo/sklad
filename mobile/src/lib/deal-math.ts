import { parseDecimal } from './sale-draft-math.ts';
import { type SupportedCurrency } from '../../../shared/constants/currency.ts';

/**
 * CRM deal rules shared by the deal card and form. Same pipeline as the web
 * board (frontend/src/app/[locale]/(dashboard)/sales/crm/page.tsx) and the
 * backend: a nonzero amount needs its currency (ADR 0022).
 */
export const PIPELINE = ['LEAD', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION'] as const;
export type Stage = (typeof PIPELINE)[number] | 'WON' | 'LOST';

/** The stage a deal moves forward to; undefined for won or lost deals. */
export function nextStage(stage: Stage): Stage | undefined {
  if (stage === 'WON' || stage === 'LOST') return undefined;
  const i = PIPELINE.indexOf(stage);
  return i === PIPELINE.length - 1 ? 'WON' : PIPELINE[i + 1];
}

export function isClosed(stage: Stage): boolean {
  return stage === 'WON' || stage === 'LOST';
}

export type DealProblem = 'noTitle' | 'noCustomer' | 'badAmount' | 'noCurrency';

export interface DealFormInput {
  title: string;
  counterpartyId: string | null;
  amountText: string;
  currency: SupportedCurrency | null;
}

/** Empty amount means 0 (no amount yet); anything typed must be a number >= 0. */
export function dealAmount(text: string): number | null {
  if (!text.trim()) return 0;
  const n = parseDecimal(text);
  return n !== null && n >= 0 ? n : null;
}

export function dealProblems(d: DealFormInput): DealProblem[] {
  const problems: DealProblem[] = [];
  if (!d.title.trim()) problems.push('noTitle');
  if (!d.counterpartyId) problems.push('noCustomer');
  const amount = dealAmount(d.amountText);
  if (amount === null) problems.push('badAmount');
  else if (amount > 0 && !d.currency) problems.push('noCurrency');
  return problems;
}
