/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productBody, productProblems, type ProductDraftInput } from './product-draft-math.ts';

const base: ProductDraftInput = {
  nameUz: 'Un',
  nameRu: '',
  type: 'PRODUCT',
  unit: 'kg',
  barcode: '',
  sku: '',
  categoryId: null,
  salePriceText: '',
  saleCurrency: null,
  costPriceText: '',
  costCurrency: null,
  costRateText: '',
  vatText: '12',
  minStockText: '5',
};

test('a name in either language and no prices is enough', () => {
  assert.deepEqual(productProblems(base), []);
  assert.deepEqual(productProblems({ ...base, nameUz: ' ', nameRu: 'Мука' }), []);
  assert.deepEqual(productProblems({ ...base, nameUz: ' ' }), ['noName']);
});

test('a price needs its currency; a USD cost needs a rate', () => {
  assert.deepEqual(productProblems({ ...base, salePriceText: '15 000' }), ['noSaleCurrency']);
  assert.deepEqual(productProblems({ ...base, salePriceText: 'abc' }), ['badSalePrice']);
  assert.deepEqual(productProblems({ ...base, costPriceText: '2', costCurrency: 'USD' }), ['noCostRate']);
  assert.deepEqual(productProblems({ ...base, costPriceText: '2', costCurrency: null }), ['noCostCurrency']);
  assert.deepEqual(productProblems({ ...base, costPriceText: '2', costCurrency: 'USD', costRateText: '12 800' }), []);
});

test('a service has no cost; VAT stays within 0..100', () => {
  assert.deepEqual(productProblems({ ...base, type: 'SERVICE', costPriceText: 'x' }), []);
  assert.deepEqual(productProblems({ ...base, vatText: '' }), ['badVat']);
  assert.deepEqual(productProblems({ ...base, vatText: '120' }), ['badVat']);
  assert.deepEqual(productProblems({ ...base, minStockText: '-1' }), ['badMinStock']);
});

test('productBody fills the other language and sends currencies only with a price', () => {
  assert.deepEqual(productBody({ ...base, sku: ' ', barcode: ' 4780001 ' }), {
    name: { uz: 'Un', ru: 'Un' },
    type: 'PRODUCT',
    unitOfMeasure: 'kg',
    sku: undefined,
    barcode: '4780001',
    categoryId: undefined,
    salePrice: 0,
    costPrice: 0,
    vatRate: 12,
    minStockAlert: 5,
  });
  const body = productBody({
    ...base,
    salePriceText: '18 000',
    saleCurrency: 'UZS',
    costPriceText: '1,2',
    costCurrency: 'USD',
    costRateText: '12800',
  });
  assert.equal(body.salePriceCurrency, 'UZS');
  assert.equal(body.costPrice, 1.2);
  assert.equal(body.costPriceCurrency, 'USD');
  assert.equal(body.costPriceExchangeRate, 12800);
  assert.equal(productBody({ ...base, costPriceText: '5000', costCurrency: 'UZS' }).costPriceExchangeRate, 1);
});
