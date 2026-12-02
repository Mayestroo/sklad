/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealAmount, dealProblems, isClosed, nextStage } from './deal-math.ts';

test('nextStage walks the pipeline and ends at WON', () => {
  assert.equal(nextStage('LEAD'), 'QUALIFICATION');
  assert.equal(nextStage('PROPOSAL'), 'NEGOTIATION');
  assert.equal(nextStage('NEGOTIATION'), 'WON');
  assert.equal(nextStage('WON'), undefined);
  assert.equal(nextStage('LOST'), undefined);
  assert.equal(isClosed('LOST'), true);
  assert.equal(isClosed('PROPOSAL'), false);
});

test('a deal needs a title and a customer; an amount needs its currency', () => {
  const ok = { title: 'Opt', counterpartyId: 'cp', amountText: '', currency: null };
  assert.deepEqual(dealProblems(ok), []);
  assert.deepEqual(dealProblems({ ...ok, title: ' ', counterpartyId: null }), ['noTitle', 'noCustomer']);
  assert.deepEqual(dealProblems({ ...ok, amountText: '1 500 000' }), ['noCurrency']);
  assert.deepEqual(dealProblems({ ...ok, amountText: '1 500 000', currency: 'UZS' }), []);
  assert.deepEqual(dealProblems({ ...ok, amountText: 'abc', currency: 'UZS' }), ['badAmount']);
  assert.deepEqual(dealProblems({ ...ok, amountText: '-5', currency: 'UZS' }), ['badAmount']);
});

test('dealAmount: empty is 0, decimals with a comma are accepted', () => {
  assert.equal(dealAmount(''), 0);
  assert.equal(dealAmount('12,5'), 12.5);
  assert.equal(dealAmount('x'), null);
});
