/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, periodRange } from './dates.ts';

test('periodRange: week starts on Monday, month on the 1st', () => {
  const wed = new Date(2026, 11, 2); // Wed 2 Dec 2026
  assert.deepEqual(periodRange('today', wed), { from: '2026-12-02', to: '2026-12-02' });
  assert.deepEqual(periodRange('week', wed), { from: '2026-11-30', to: '2026-12-02' });
  assert.deepEqual(periodRange('month', wed), { from: '2026-12-01', to: '2026-12-02' });
  const sun = new Date(2026, 11, 6);
  assert.equal(periodRange('week', sun).from, '2026-11-30');
});

test('formatDate prints dd.mm.yyyy and a dash for nothing', () => {
  assert.equal(formatDate('2026-03-09T10:00:00'), '09.03.2026');
  assert.equal(formatDate(null), '—');
  assert.equal(formatDate('garbage'), '—');
});
