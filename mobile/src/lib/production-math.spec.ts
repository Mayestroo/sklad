/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishProblems, productionActions, statusGroup } from './production-math.ts';

const all = () => true;

test('statusGroup puts the six statuses into the four steps', () => {
  assert.equal(statusGroup('DRAFT'), 'open');
  assert.equal(statusGroup('PLANNED'), 'open');
  assert.equal(statusGroup('IN_PROGRESS'), 'running');
  assert.equal(statusGroup('READY'), 'running');
  assert.equal(statusGroup('COMPLETED'), 'completed');
  assert.equal(statusGroup('CANCELLED'), 'cancelled');
});

test('productionActions follow the lifecycle and the separate rights', () => {
  assert.deepEqual(productionActions('DRAFT', all), ['start', 'cancel', 'delete']);
  assert.deepEqual(productionActions('IN_PROGRESS', all), ['finish', 'cancel']);
  assert.deepEqual(productionActions('COMPLETED', all), ['cancel']);
  assert.deepEqual(productionActions('CANCELLED', all), []);
  // Completing and cancelling are their own permissions (TZ 9.3).
  assert.deepEqual(productionActions('READY', (p) => p === 'production:edit'), []);
  assert.deepEqual(productionActions('READY', (p) => p === 'production:complete'), ['finish']);
});

test('finishProblems: produced and actual quantities must be numbers >= 0', () => {
  assert.deepEqual(finishProblems(10, [1, 0]), []);
  assert.deepEqual(finishProblems(0, []), []);
  assert.deepEqual(finishProblems(NaN, [-1]), ['badProduced', 'badActual']);
});
