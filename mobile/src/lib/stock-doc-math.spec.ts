/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStockable, needsPrice, stockDocProblems, stockDocTotal, stockIn, stocktakeDelta } from './stock-doc-math.ts';

const line = (quantity: number, unitPrice: number, stock: number) => ({ quantity, unitPrice, stock });

test('transfer needs two different warehouses and enough stock in the source', () => {
  assert.deepEqual(stockDocProblems({ kind: 'TRANSFER', warehouseId: null, targetWarehouseId: null, lines: [] }), [
    'noWarehouse',
    'noTarget',
    'noLines',
  ]);
  assert.deepEqual(
    stockDocProblems({ kind: 'TRANSFER', warehouseId: 'a', targetWarehouseId: 'a', lines: [line(1, NaN, 5)] }),
    ['sameWarehouse'],
  );
  assert.deepEqual(
    stockDocProblems({ kind: 'TRANSFER', warehouseId: 'a', targetWarehouseId: 'b', lines: [line(6, NaN, 5)] }),
    ['overStock'],
  );
  assert.deepEqual(stockDocProblems({ kind: 'TRANSFER', warehouseId: 'a', targetWarehouseId: 'b', lines: [line(5, NaN, 5)] }), []);
});

test('inbound requires a price on every line; write-off never asks one', () => {
  assert.deepEqual(stockDocProblems({ kind: 'INBOUND', warehouseId: 'a', lines: [line(2, NaN, 0)] }), ['badPrice']);
  assert.deepEqual(stockDocProblems({ kind: 'INBOUND', warehouseId: 'a', lines: [line(2, 0, 0)] }), []);
  assert.deepEqual(stockDocProblems({ kind: 'OUTBOUND', warehouseId: 'a', lines: [line(2, NaN, 3)] }), []);
  assert.deepEqual(stockDocProblems({ kind: 'OUTBOUND', warehouseId: 'a', lines: [line(4, NaN, 3)] }), ['overStock']);
  assert.deepEqual(stockDocProblems({ kind: 'OUTBOUND', warehouseId: 'a', lines: [line(0, NaN, 3)] }), ['badQuantity']);
});

test('stocktake asks a price only for a surplus', () => {
  assert.equal(stocktakeDelta({ quantity: 7, stock: 5 }), 2);
  assert.equal(stocktakeDelta({ quantity: 0.3, stock: 0.1 }), 0.2);
  assert.equal(needsPrice('STOCKTAKING', { quantity: 4, stock: 5 }), false);
  assert.equal(needsPrice('STOCKTAKING', { quantity: 6, stock: 5 }), true);
  assert.deepEqual(stockDocProblems({ kind: 'STOCKTAKING', warehouseId: 'a', lines: [line(4, NaN, 5)] }), []);
  assert.deepEqual(stockDocProblems({ kind: 'STOCKTAKING', warehouseId: 'a', lines: [line(6, NaN, 5)] }), ['badPrice']);
  // Everything is gone: a counted 0 is valid and writes the book stock off.
  assert.deepEqual(stockDocProblems({ kind: 'STOCKTAKING', warehouseId: 'a', lines: [line(0, NaN, 5)] }), []);
  assert.deepEqual(stockDocProblems({ kind: 'STOCKTAKING', warehouseId: 'a', lines: [line(-1, NaN, 5)] }), ['badQuantity']);
});

test('stockDocTotal sums only the new cost layers', () => {
  assert.equal(stockDocTotal('INBOUND', [line(2, 1500, 0), line(1, 0.5, 9)]), 3000.5);
  assert.equal(stockDocTotal('STOCKTAKING', [line(7, 100, 5), line(3, NaN, 5)]), 200);
  assert.equal(stockDocTotal('OUTBOUND', [line(2, NaN, 5)]), 0);
  assert.equal(stockDocTotal('INBOUND', [line(2, NaN, 0)]), null);
});

test('stockIn reads one warehouse', () => {
  const levels = [{ warehouseId: 'a', quantity: '3.5' }, { warehouseId: 'b', quantity: 1 }];
  assert.equal(stockIn(levels, 'a'), 3.5);
  assert.equal(stockIn(levels, 'c'), 0);
  assert.equal(stockIn(levels, null), 0);
  assert.equal(stockIn(undefined, 'a'), 0);
});

test('isStockable leaves out services and bundles', () => {
  assert.equal(isStockable({ type: 'PRODUCT' }), true);
  assert.equal(isStockable({ type: 'RAW_MATERIAL' }), true);
  assert.equal(isStockable({ type: 'FINISHED_PRODUCT' }), true);
  assert.equal(isStockable({ type: 'SERVICE' }), false);
  assert.equal(isStockable({ type: 'BUNDLE' }), false);
});
