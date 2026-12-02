/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApiUrl, listOf, localized } from './api-url.ts';

test('buildApiUrl strips a duplicate /api and encodes the query', () => {
  assert.equal(buildApiUrl('http://h/api/', '/api/sales/invoices'), 'http://h/api/sales/invoices');
  assert.equal(
    buildApiUrl('http://h/api', 'inventory/products', { search: 'ко фе', type: undefined, page: 1 }),
    'http://h/api/inventory/products?search=%D0%BA%D0%BE%20%D1%84%D0%B5&page=1',
  );
});

test('listOf reads both list shapes', () => {
  assert.deepEqual(listOf([1, 2]), [1, 2]);
  assert.deepEqual(listOf({ data: [3] }), [3]);
  assert.deepEqual(listOf(null), []);
});

test('localized falls back to the other language', () => {
  assert.equal(localized({ uz: 'Non', ru: 'Хлеб' }, 'ru'), 'Хлеб');
  assert.equal(localized({ uz: 'Non', ru: '' }, 'ru'), 'Non');
  assert.equal(localized('Plain', 'uz'), 'Plain');
});
