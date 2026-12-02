/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, formatYmd, isoToYmd, monthGrid, periodRange } from './dates.ts';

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

test('monthGrid: weeks start on Monday, blanks are null', () => {
  const dec = monthGrid(2026, 11); // 1 Dec 2026 is a Tuesday
  assert.deepEqual(dec[0].slice(0, 2), [null, '2026-12-01']);
  assert.equal(dec.flat().filter(Boolean).length, 31);
  assert.ok(dec.every((w) => w.length === 7));
  assert.equal(dec[dec.length - 1].filter(Boolean).pop(), '2026-12-31');
  const feb = monthGrid(2027, 1); // Monday 1 Feb 2027, 28 days: exactly 4 weeks
  assert.equal(feb.length, 4);
  assert.equal(feb[0][0], '2027-02-01');
});

test('isoToYmd and formatYmd', () => {
  assert.equal(isoToYmd(new Date(2026, 11, 5, 15).toISOString()), '2026-12-05');
  assert.equal(isoToYmd(null), null);
  assert.equal(isoToYmd('garbage'), null);
  assert.equal(formatYmd('2026-12-05'), '05.12.2026');
  assert.equal(formatYmd(null), '—');
});
