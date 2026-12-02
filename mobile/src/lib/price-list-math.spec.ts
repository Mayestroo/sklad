/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPriceOf, priceDiff } from './price-list-math.ts';

test('priceDiff: discount, markup and equal prices in the same currency', () => {
  assert.deepEqual(priceDiff(90, 'UZS', 100, 'UZS'), { kind: 'discount', percent: 10 });
  assert.deepEqual(priceDiff(112.5, 'USD', 100, 'USD'), { kind: 'markup', percent: 12.5 });
  assert.deepEqual(priceDiff(100, 'UZS', 100, 'UZS'), { kind: 'same', percent: 0 });
});

test('priceDiff: never compares across currencies or against nothing', () => {
  assert.equal(priceDiff(90, 'USD', 100, 'UZS'), null);
  assert.equal(priceDiff(90, 'UZS', 100, null), null);
  assert.equal(priceDiff(90, 'UZS', 0, 'UZS'), null);
  assert.equal(priceDiff(null, 'UZS', 100, 'UZS'), null);
});

test('listPriceOf reads the price of one product', () => {
  const prices = [{ productId: 'a', price: '1500.50' }, { productId: 'b', price: 0 }];
  assert.equal(listPriceOf(prices, 'a'), 1500.5);
  assert.equal(listPriceOf(prices, 'b'), 0);
  assert.equal(listPriceOf(prices, 'c'), null);
  assert.equal(listPriceOf(undefined, 'a'), null);
});
