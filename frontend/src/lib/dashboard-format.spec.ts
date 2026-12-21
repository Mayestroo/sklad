import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_SEPARATOR } from '../../../shared/format/money.ts';
import {
  computeDelta,
  defaultDynamicsCurrency,
  fillDynamicsSeries,
  formatCompactDashboardMoney,
  formatDashboardMoney,
  formatHeaderDate,
  sortCurrencies,
} from './dashboard-format.ts';

test('formatDashboardMoney follows TZ 8.2 (UZS no decimals, USD decimals only if non-zero)', () => {
  assert.equal(formatDashboardMoney(26_513_180, 'UZS'), `26${GROUP_SEPARATOR}513${GROUP_SEPARATOR}180${GROUP_SEPARATOR}UZS`);
  assert.equal(formatDashboardMoney(26_513_180.75, 'UZS'), `26${GROUP_SEPARATOR}513${GROUP_SEPARATOR}181${GROUP_SEPARATOR}UZS`);
  assert.equal(formatDashboardMoney(4_000, 'USD'), `4${GROUP_SEPARATOR}000${GROUP_SEPARATOR}USD`);
  assert.equal(formatDashboardMoney(20_633.2, 'USD'), `20${GROUP_SEPARATOR}633,20${GROUP_SEPARATOR}USD`);
});

test('formatCompactDashboardMoney compacts >= 1M and preserves exact values below 1M', () => {
  assert.equal(formatCompactDashboardMoney(26_500_000, 'UZS', 'uz'), `26,5${GROUP_SEPARATOR}mln${GROUP_SEPARATOR}UZS`);
  assert.equal(formatCompactDashboardMoney(1_200_000_000, 'UZS', 'ru'), `1,2${GROUP_SEPARATOR}млрд${GROUP_SEPARATOR}UZS`);
  assert.equal(formatCompactDashboardMoney(4_000, 'USD', 'uz'), `4${GROUP_SEPARATOR}000${GROUP_SEPARATOR}USD`);
});

test('computeDelta handles up, down, flat and zero previous', () => {
  assert.deepEqual(computeDelta(120, 100), { direction: 'up', percent: 20, diff: 20 });
  assert.deepEqual(computeDelta(80, 100), { direction: 'down', percent: -20, diff: -20 });
  assert.deepEqual(computeDelta(100, 100), { direction: 'flat', percent: 0, diff: 0 });
  assert.deepEqual(computeDelta(50, 0), { direction: 'up', percent: null, diff: 50 });
});

test('defaultDynamicsCurrency picks the currency with higher total activity', () => {
  assert.equal(
    defaultDynamicsCurrency([
      { currency: 'UZS', points: [], totalSales: 500, totalPurchases: 100 },
      { currency: 'USD', points: [], totalSales: 900, totalPurchases: 200 },
    ]),
    'USD',
  );
  assert.equal(defaultDynamicsCurrency([]), null);
});

test('fillDynamicsSeries fills missing calendar days continuously', () => {
  const filled = fillDynamicsSeries(
    [{ date: '2026-12-02', sales: 100, purchases: 50 }],
    '2026-12-01',
    '2026-12-03',
  );
  assert.equal(filled.length, 3);
  assert.deepEqual(filled[0], { date: '2026-12-01', sales: 0, purchases: 0 });
  assert.deepEqual(filled[1], { date: '2026-12-02', sales: 100, purchases: 50 });
  assert.deepEqual(filled[2], { date: '2026-12-03', sales: 0, purchases: 0 });
});

test('sortCurrencies places UZS first, then USD, then alpha', () => {
  assert.deepEqual(
    sortCurrencies([{ currency: 'EUR' }, { currency: 'USD' }, { currency: 'UZS' }]).map((i) => i.currency),
    ['UZS', 'USD', 'EUR'],
  );
});

test('formatHeaderDate renders concise Uzbek and Russian dates', () => {
  const d = new Date(2026, 11, 17);
  assert.equal(formatHeaderDate(d, 'uz'), '17 dekabr');
  assert.equal(formatHeaderDate(d, 'ru'), '17 декабря');
});
