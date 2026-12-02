/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeEvents, DEFAULT_PREFS, notificationRoute, offeredEvents, parsePrefs } from './push-prefs.ts';

test('stored prefs are read defensively; garbage means off', () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{oops'), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{"enabled":"yes","muted":["order.approval","nope"]}'), {
    enabled: false,
    muted: ['order.approval'],
  });
  assert.deepEqual(parsePrefs('{"enabled":true}'), { enabled: true, muted: [] });
});

test('kinds are offered by role and permission', () => {
  const all = () => true;
  assert.deepEqual(offeredEvents({ roles: ['company_admin'] }, all), ['order.approval', 'order.decision', 'payment.received']);
  assert.deepEqual(offeredEvents({ roles: ['seller'] }, (p) => p === 'sales:view'), ['order.decision']);
  assert.deepEqual(offeredEvents({ roles: ['cashier'] }, (p) => p === 'finance:view'), ['payment.received']);
});

test('active kinds: none when off, offered minus muted when on', () => {
  const offered = ['order.decision', 'payment.received'] as const;
  assert.deepEqual(activeEvents({ enabled: false, muted: [] }, [...offered]), []);
  assert.deepEqual(activeEvents({ enabled: true, muted: ['payment.received'] }, [...offered]), ['order.decision']);
});

test('a notification opens only in-app paths', () => {
  assert.equal(notificationRoute({ url: '/sales/order/abc-1' }), '/sales/order/abc-1');
  assert.equal(notificationRoute({ url: '/finance' }), '/finance');
  assert.equal(notificationRoute({ url: 'https://evil.example' }), null);
  assert.equal(notificationRoute({ url: '//evil.example' }), null);
  assert.equal(notificationRoute({ url: 5 }), null);
  assert.equal(notificationRoute(undefined), null);
});
