/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isEditableOnPhone,
  productBody,
  productDraftFrom,
  productProblems,
  productUpdateBody,
  type ProductDraftInput,
} from './product-draft-math.ts';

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

const stored = {
  name: { uz: 'Un', ru: 'Мука' },
  type: 'PRODUCT',
  unitOfMeasure: 'kg',
  barcode: '4780001',
  sku: 'P-001',
  categoryId: 'cat-1',
  salePrice: 15000,
  salePriceCurrency: 'UZS' as const,
  costPrice: 1.5,
  costPriceCurrency: 'USD' as const,
  costPriceExchangeRate: 12800,
  vatRate: 12,
  minStockAlert: 5,
};

test('the edit form starts from the stored card', () => {
  const d = productDraftFrom(stored);
  assert.equal(d.nameRu, 'Мука');
  assert.equal(d.salePriceText, '15000');
  assert.equal(d.costCurrency, 'USD');
  assert.equal(d.costRateText, '12800');
  assert.deepEqual(productProblems(d), []);
});

test('a zero cost starts with no currency chosen and an empty price', () => {
  const d = productDraftFrom({ ...stored, costPrice: 0, costPriceCurrency: 'UZS' });
  assert.equal(d.costPriceText, '');
  assert.equal(d.costCurrency, null);
});

test('an unresolved sale price must get a currency before saving', () => {
  const d = productDraftFrom({ ...stored, salePriceCurrency: null });
  assert.deepEqual(productProblems(d), ['noSaleCurrency']);
});

test('the update body clears an emptied barcode and category, keeps the SKU and the type', () => {
  const d = { ...productDraftFrom(stored), barcode: ' ', categoryId: null, sku: '' };
  const body = productUpdateBody(d, 'PRODUCT');
  assert.equal(body.barcode, null);
  assert.equal(body.categoryId, null);
  assert.equal('sku' in body, false);
  assert.equal('type' in body, false);
  assert.equal(body.costPriceExchangeRate, 12800);
});

test('a changed type goes out in the update body', () => {
  const d = { ...productDraftFrom(stored), type: 'RAW_MATERIAL' as const };
  assert.equal(productUpdateBody(d, 'PRODUCT').type, 'RAW_MATERIAL');
});

test('finished products and bundles are not edited on the phone', () => {
  assert.equal(isEditableOnPhone('SERVICE'), true);
  assert.equal(isEditableOnPhone('FINISHED_PRODUCT'), false);
  assert.equal(isEditableOnPhone('BUNDLE'), false);
});
