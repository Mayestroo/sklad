/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDefectWarehouseId, returnProblems, returnTotal, type ReturnableItem } from './sales-return-math.ts';

const items: ReturnableItem[] = [
  { productId: 'a', productName: 'A', soldQuantity: 5, returnedQuantity: 2, returnableQuantity: 3, unitPrice: 100, unitTotalPrice: 112 },
  { productId: 'b', productName: 'B', soldQuantity: 1, returnedQuantity: 0, returnableQuantity: 1, unitPrice: 50, unitTotalPrice: 50 },
];

test('total is VAT-inclusive and skips zero lines', () => {
  assert.equal(
    returnTotal(items, [
      { productId: 'a', quantity: 2, isDefective: false },
      { productId: 'b', quantity: 0, isDefective: false },
    ]),
    224,
  );
});

test('nothing typed blocks saving', () => {
  assert.deepEqual(
    returnProblems({ items, lines: [{ productId: 'a', quantity: 0, isDefective: false }], defectWarehouseId: null }),
    ['noLines'],
  );
});

test('more than the returnable quantity is refused', () => {
  assert.deepEqual(
    returnProblems({ items, lines: [{ productId: 'a', quantity: 4, isDefective: false }], defectWarehouseId: null }),
    ['overReturn'],
  );
});

test('a defective line needs a defect warehouse', () => {
  const lines = [{ productId: 'b', quantity: 1, isDefective: true }];
  assert.deepEqual(returnProblems({ items, lines, defectWarehouseId: null }), ['noDefectWarehouse']);
  assert.deepEqual(returnProblems({ items, lines, defectWarehouseId: 'w2' }), []);
});

test('unparsable quantity is reported', () => {
  assert.deepEqual(
    returnProblems({
      items,
      lines: [
        { productId: 'a', quantity: NaN, isDefective: false },
        { productId: 'b', quantity: 1, isDefective: false },
      ],
      defectWarehouseId: null,
    }),
    ['badQuantity'],
  );
});

test('defect warehouse default is only the marked one', () => {
  assert.equal(defaultDefectWarehouseId([{ id: 'w1' }, { id: 'w2' }]), null);
  assert.equal(defaultDefectWarehouseId([{ id: 'w1' }, { id: 'w2', isDefect: true }]), 'w2');
  assert.equal(defaultDefectWarehouseId([{ id: 'w2', isDefect: true, isActive: false }]), null);
});
