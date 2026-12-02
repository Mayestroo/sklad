/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expenseProblems, includedVat } from './expense-math.ts';

const ok = {
  receiptId: 'r',
  counterpartyId: 'cp',
  amount: 1_000_000,
  currency: 'UZS',
  exchangeRate: null,
  vatRate: 0,
  isPaid: false,
  cashAccountId: null,
};

test('an expense needs a receipt, a counterparty and a positive amount', () => {
  assert.deepEqual(expenseProblems(ok), []);
  assert.deepEqual(expenseProblems({ ...ok, receiptId: null, counterpartyId: null, amount: 0 }), [
    'noReceipt',
    'noCounterparty',
    'badAmount',
  ]);
});

test('USD needs a rate, VAT stays within 0..100, paid needs a cash account', () => {
  assert.deepEqual(expenseProblems({ ...ok, currency: 'USD' }), ['noExchangeRate']);
  assert.deepEqual(expenseProblems({ ...ok, currency: 'USD', exchangeRate: 12800 }), []);
  assert.deepEqual(expenseProblems({ ...ok, vatRate: null }), ['badVat']);
  assert.deepEqual(expenseProblems({ ...ok, vatRate: 101 }), ['badVat']);
  assert.deepEqual(expenseProblems({ ...ok, isPaid: true }), ['noAccount']);
  assert.deepEqual(expenseProblems({ ...ok, isPaid: true, cashAccountId: 'acc' }), []);
});

test('includedVat takes VAT out of a VAT-inclusive amount like the backend', () => {
  assert.equal(includedVat(112, 12), 12);
  assert.equal(includedVat(1_000_000, 12), 107142.86);
  assert.equal(includedVat(100, 0), 0);
});
