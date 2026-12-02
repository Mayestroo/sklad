/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actLineTotal, actProblems, actRemaining, actTotals } from './service-act-math.ts';

test('line total adds VAT at the line rate, like the backend', () => {
  assert.deepEqual(actLineTotal({ quantity: 2, unitPrice: 150_000, vatRate: 12 }), {
    subtotal: 300_000,
    vat: 36_000,
    total: 336_000,
  });
  assert.deepEqual(actTotals([
    { quantity: 1, unitPrice: 100, vatRate: 0 },
    { quantity: 3, unitPrice: 10.5, vatRate: 12 },
  ]), { subtotal: 131.5, vat: 3.78, total: 135.28 });
});

test('an act needs a counterparty, lines with a name, quantity and price; USD needs a rate', () => {
  const line = { name: 'Montaj', quantity: 1, unitPrice: 100, vatRate: 0 };
  assert.deepEqual(actProblems({ counterpartyId: 'cp', currency: 'UZS', exchangeRate: null, lines: [line] }), []);
  assert.deepEqual(actProblems({ counterpartyId: null, currency: 'USD', exchangeRate: null, lines: [] }), [
    'noCounterparty',
    'noExchangeRate',
    'noLines',
  ]);
  assert.deepEqual(
    actProblems({
      counterpartyId: 'cp',
      currency: 'UZS',
      exchangeRate: null,
      lines: [{ name: ' ', quantity: 0, unitPrice: NaN, vatRate: 120 }],
    }),
    ['noName', 'badQuantity', 'badPrice', 'badVat'],
  );
  assert.deepEqual(actProblems({ counterpartyId: 'cp', currency: 'USD', exchangeRate: 12800, lines: [line] }), []);
});

test('actRemaining never goes below zero', () => {
  assert.equal(actRemaining({ totalAmount: '336000', paidAmount: 100000 }), 236000);
  assert.equal(actRemaining({ totalAmount: 100, paidAmount: 120 }), 0);
});
