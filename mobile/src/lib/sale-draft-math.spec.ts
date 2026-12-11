/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftProblems, draftTotals, lineAmounts, parseDecimal } from './sale-draft-math.ts';

test('line amounts match the backend formula (discount, then VAT)', () => {
  assert.deepEqual(lineAmounts({ quantity: 3, unitPrice: 10_000, discount: 10, vatRate: 12 }), {
    subtotal: 30_000,
    discountAmount: 3_000,
    vatAmount: 3_240,
    total: 30_240,
  });
});

test('draft totals add the lines', () => {
  const t = draftTotals([
    { quantity: 2, unitPrice: 1.5, discount: 0, vatRate: 0 },
    { quantity: 1, unitPrice: 0.1, discount: 0, vatRate: 0 },
  ]);
  assert.equal(t.total, 3.1);
});

test('parseDecimal accepts comma decimals and grouping spaces, rejects junk', () => {
  assert.equal(parseDecimal('12 500,5'), 12500.5);
  assert.equal(parseDecimal('0.25'), 0.25);
  assert.equal(parseDecimal(''), null);
  assert.equal(parseDecimal('abc'), null);
  assert.equal(parseDecimal('1,2,3'), null);
});

test('a foreign-currency draft needs an exchange rate — no silent 1', () => {
  const base = { counterpartyId: 'c', warehouseId: 'w', lines: [{ quantity: 1, unitPrice: 1, discount: 0, vatRate: 0 }] };
  assert.deepEqual(draftProblems({ ...base, currency: 'USD', exchangeRate: null }), ['noExchangeRate']);
  assert.deepEqual(draftProblems({ ...base, currency: 'UZS', exchangeRate: null }), []);
});

test('an empty draft lists every missing piece', () => {
  assert.deepEqual(
    draftProblems({ counterpartyId: null, warehouseId: null, currency: 'UZS', exchangeRate: null, lines: [] }),
    ['noCustomer', 'noWarehouse', 'noLines'],
  );
});

test('discount must stay within 0..100 percent', () => {
  const base = { counterpartyId: 'c', warehouseId: 'w', currency: 'UZS', exchangeRate: null };
  assert.deepEqual(draftProblems({ ...base, lines: [{ quantity: 1, unitPrice: 1, discount: 120, vatRate: 0 }] }), ['badDiscount']);
  assert.deepEqual(draftProblems({ ...base, lines: [{ quantity: 1, unitPrice: NaN, discount: NaN, vatRate: 0 }] }), ['badPrice', 'badDiscount']);
});

test('a draft without a chosen currency cannot be saved (no default currency, ADR 0022)', () => {
  const problems = draftProblems({ counterpartyId: 'c', warehouseId: 'w', currency: null, exchangeRate: null, lines: [] });
  assert.ok(problems.includes('noCurrency'));
  assert.ok(!problems.includes('noExchangeRate'));
});
