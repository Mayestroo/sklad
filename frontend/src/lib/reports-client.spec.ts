import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAsOfTimestamp,
  formatDotDate,
  resolveReportPeriodPreset,
} from './reports-format.ts';

test('resolveReportPeriodPreset computes Asia/Tashkent calendar ranges', () => {
  // 2026-12-21T08:00:00Z = 2026-12-21 13:00 in Tashkent (Monday)
  const now = new Date('2026-12-21T08:00:00.000Z');
  assert.deepEqual(resolveReportPeriodPreset('today', now), {
    from: '2026-12-21',
    to: '2026-12-21',
  });
  assert.deepEqual(resolveReportPeriodPreset('this_month', now), {
    from: '2026-12-01',
    to: '2026-12-21',
  });
  assert.deepEqual(resolveReportPeriodPreset('last_month', now), {
    from: '2026-11-01',
    to: '2026-11-30',
  });
  assert.deepEqual(resolveReportPeriodPreset('quarter', now), {
    from: '2026-10-01',
    to: '2026-12-21',
  });
  assert.deepEqual(resolveReportPeriodPreset('year', now), {
    from: '2026-01-01',
    to: '2026-12-21',
  });
});

test('formatDotDate and formatAsOfTimestamp produce dd.mm.yyyy format', () => {
  assert.equal(formatDotDate('2026-11-05'), '05.11.2026');
  assert.equal(formatAsOfTimestamp('2026-12-19T05:43:00.000Z'), '19.12.2026, 10:43');
});
