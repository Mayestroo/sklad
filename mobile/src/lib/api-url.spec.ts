/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApiUrl, listOf, localized, resolveApiBase } from './api-url.ts';

test('resolveApiBase: development falls back to this machine', () => {
  assert.deepEqual(resolveApiBase(undefined, { dev: true, platform: 'ios' }), { ok: true, url: 'http://localhost:3001/api' });
  assert.deepEqual(resolveApiBase('', { dev: true, platform: 'android' }), { ok: true, url: 'http://10.0.2.2:3001/api' });
  assert.deepEqual(resolveApiBase('http://192.168.1.5:3001/api/', { dev: true, platform: 'ios' }), {
    ok: true,
    url: 'http://192.168.1.5:3001/api',
  });
});

test('resolveApiBase: a release build needs an explicit https …/api URL', () => {
  const release = { dev: false, platform: 'ios' };
  assert.deepEqual(resolveApiBase(undefined, release), { ok: false, reason: 'missing' });
  assert.deepEqual(resolveApiBase('http://api.example.uz/api', release), {
    ok: false,
    reason: 'insecure',
    value: 'http://api.example.uz/api',
  });
  assert.deepEqual(resolveApiBase('https://api.example.uz', release), { ok: false, reason: 'invalid', value: 'https://api.example.uz' });
  assert.deepEqual(resolveApiBase(' https://api.example.uz/api ', release), { ok: true, url: 'https://api.example.uz/api' });
});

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
