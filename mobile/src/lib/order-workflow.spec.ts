/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDispatch, isOrderEditable, lineRemaining, orderActions, orderRequest, unshippedLines } from './order-workflow.ts';

const keys = (status: string) => orderActions(status).map((a) => a.key);

describe('orderActions', () => {
  it('matches the web buttons for each status', () => {
    assert.deepEqual(keys('NEW'), ['submit', 'accept', 'cancel']);
    assert.deepEqual(keys('PENDING_APPROVAL'), ['approve', 'reject', 'cancel']);
    assert.deepEqual(keys('APPROVED'), ['sendToProduction', 'cancel']);
    assert.deepEqual(keys('ACCEPTED'), ['process', 'cancel']);
    assert.deepEqual(keys('PROCESSING'), ['readyForShipment', 'dispatch', 'cancel']);
    assert.deepEqual(keys('READY_TO_SHIP'), ['dispatch', 'cancel']);
    assert.deepEqual(keys('PARTIALLY_SHIPPED'), ['dispatch', 'cancel']);
    assert.deepEqual(keys('SHIPPED'), ['complete']);
    assert.deepEqual(keys('IN_PRODUCTION'), ['cancel']);
  });

  it('offers nothing for finished orders', () => {
    assert.deepEqual(keys('COMPLETED'), []);
    assert.deepEqual(keys('CANCELLED'), []);
  });

  it('marks one primary action and the destructive ones', () => {
    const a = orderActions('PENDING_APPROVAL');
    assert.deepEqual(a.map((x) => !!x.prominent), [true, false, false]);
    assert.deepEqual(a.map((x) => !!x.destructive), [false, true, true]);
    assert.equal(orderActions('IN_PRODUCTION')[0].prominent, false);
  });

  it('uses the permissions the backend routes require', () => {
    const perm = (status: string, key: string) => orderActions(status).find((a) => a.key === key)?.permission;
    assert.equal(perm('NEW', 'submit'), 'sales:create');
    assert.equal(perm('NEW', 'accept'), 'sales:view');
    assert.equal(perm('SHIPPED', 'complete'), 'sales:edit');
    assert.equal(perm('READY_TO_SHIP', 'dispatch'), 'inventory:create');
  });
});

describe('orderRequest', () => {
  it('maps actions to API calls', () => {
    assert.deepEqual(orderRequest('approve', null), { method: 'POST', path: 'transition', body: { action: 'APPROVE' } });
    assert.deepEqual(orderRequest('process', null), { method: 'PATCH', path: 'status', body: { status: 'PROCESSING' } });
    assert.deepEqual(orderRequest('complete', null), { method: 'POST', path: 'complete' });
    assert.deepEqual(orderRequest('dispatch', 'w1'), { method: 'POST', path: 'dispatch', body: { warehouseId: 'w1' } });
  });

  it('refuses to dispatch without a warehouse', () => {
    assert.throws(() => orderRequest('dispatch', undefined), /ORDER_NO_WAREHOUSE/);
  });
});

describe('unshippedLines', () => {
  it('counts lines with quantity left to ship', () => {
    assert.equal(unshippedLines([{ quantity: 5, shippedQty: 5 }, { quantity: '3', shippedQty: '1' }, { quantity: 2 }]), 2);
  });
});

describe('buildDispatch', () => {
  const items = [
    { id: 'a', quantity: 5, shippedQty: 2 },
    { id: 'b', quantity: '4', shippedQty: null },
  ];

  it('ships what was typed and skips zero lines', () => {
    assert.deepEqual(buildDispatch(items, { a: 3, b: 0 }), { items: [{ orderItemId: 'a', quantity: 3 }], problems: [] });
  });

  it('refuses more than the remaining quantity', () => {
    assert.deepEqual(buildDispatch(items, { a: 4, b: 1 }).problems, ['overShip']);
  });

  it('reports unparsable input and an empty dispatch', () => {
    assert.deepEqual(buildDispatch(items, { a: null }).problems, ['badQuantity']);
    assert.deepEqual(buildDispatch(items, { a: 0, b: 0 }).problems, ['noLines']);
  });

  it('remaining never goes negative', () => {
    assert.equal(lineRemaining({ quantity: 2, shippedQty: 3 }), 0);
    assert.equal(lineRemaining({ quantity: '2.5' }), 2.5);
  });
});

describe('isOrderEditable', () => {
  it('allows editing only before approval, as the backend does', () => {
    assert.equal(isOrderEditable('NEW'), true);
    assert.equal(isOrderEditable('PENDING_APPROVAL'), true);
    for (const s of ['APPROVED', 'IN_PRODUCTION', 'PROCESSING', 'PARTIALLY_SHIPPED', 'COMPLETED', 'CANCELLED']) {
      assert.equal(isOrderEditable(s), false, s);
    }
  });
});
