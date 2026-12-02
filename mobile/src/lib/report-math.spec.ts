/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barShares, entryTotal, isReportPeriod, issueRoute, monthOf, reportRange, sourceDocRoute, trend } from './report-math.ts';

const now = new Date(2026, 1, 14); // 14 Feb 2026

test('report periods run from their first day to today; last month is whole', () => {
  assert.deepEqual(reportRange('month', now), { from: '2026-02-01', to: '2026-02-14' });
  assert.deepEqual(reportRange('lastMonth', now), { from: '2026-01-01', to: '2026-01-31' });
  assert.deepEqual(reportRange('quarter', now), { from: '2026-01-01', to: '2026-02-14' });
  assert.deepEqual(reportRange('year', now), { from: '2026-01-01', to: '2026-02-14' });
  // January: last month is December of the previous year.
  assert.deepEqual(reportRange('lastMonth', new Date(2026, 0, 3)), { from: '2025-12-01', to: '2025-12-31' });
});

test('isReportPeriod accepts only the presets', () => {
  assert.equal(isReportPeriod('lastMonth'), true);
  assert.equal(isReportPeriod('week'), false);
  assert.equal(isReportPeriod(undefined), false);
});

test('trend compares to the reference figure', () => {
  assert.deepEqual(trend(150, 100), { direction: 'up', amount: 50 });
  assert.deepEqual(trend(80, 100), { direction: 'down', amount: 20 });
  assert.deepEqual(trend(100, 100), { direction: 'flat', amount: 0 });
});

test('bar shares are relative to the largest absolute value', () => {
  assert.deepEqual(barShares([50, 100, -25]), [0.5, 1, 0.25]);
  assert.deepEqual(barShares([0, 0]), [0, 0]);
  assert.deepEqual(barShares([]), []);
});

test('source documents open on their own screen, others have none', () => {
  assert.equal(sourceDocRoute('SalesInvoice', 'a b'), '/sales/invoice/a%20b');
  assert.equal(sourceDocRoute('SalesReturnCancel', 'r1'), '/sales/return/r1');
  assert.equal(sourceDocRoute('PurchaseExpense', 'e1'), '/more/expense/e1');
  assert.equal(sourceDocRoute('FinanceTransaction', 'x'), null);
  assert.equal(sourceDocRoute('SalesInvoice', null), null);
});

test('issueRoute maps the web document links of health issues', () => {
  assert.equal(issueRoute('/sales/inv-1'), '/sales/invoice/inv-1');
  assert.equal(issueRoute('/purchases/r-1'), '/more/purchase/r-1');
  assert.equal(issueRoute('/inventory'), null);
  assert.equal(issueRoute(undefined), null);
});

test('monthOf reads YYYY-MM periods only', () => {
  assert.deepEqual(monthOf('2026-03'), { year: 2026, month: 2 });
  assert.equal(monthOf('2026-13'), null);
  assert.equal(monthOf('Mon'), null);
});

test('entryTotal adds the lines of an entry', () => {
  assert.equal(entryTotal([{ amount: 100.1 }, { amount: '0.2' }]), 100.3);
  assert.equal(entryTotal(undefined), 0);
});
