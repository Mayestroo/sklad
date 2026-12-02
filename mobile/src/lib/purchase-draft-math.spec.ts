/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  costInDocumentCurrency,
  isPurchasable,
  purchaseLineAmounts,
  purchaseProblems,
  purchaseTotals,
  receiptRemaining,
} from './purchase-draft-math.ts';

test('line discount is an amount, VAT applies after it (backend createReceipt)', () => {
  assert.deepEqual(purchaseLineAmounts({ quantity: 3, unitPrice: 10_000, discount: 2_000, vatRate: 12 }), {
    subtotal: 30_000,
    discountAmount: 2_000,
    vatAmount: 3_360,
    total: 31_360,
  });
});

test('totals add the lines like the backend header', () => {
  const t = purchaseTotals([
    { quantity: 2, unitPrice: 1.5, discount: 0, vatRate: 0 },
    { quantity: 1, unitPrice: 10, discount: 1, vatRate: 10 },
  ]);
  assert.deepEqual(t, { subtotal: 13, discountAmount: 1, vatAmount: 0.9, total: 12.9 });
});

test('cost converts into the document currency, or null when a rate is missing', () => {
  assert.equal(costInDocumentCurrency({ costPrice: 5000, costPriceCurrency: 'UZS' }, 'UZS', null), 5000);
  assert.equal(
    costInDocumentCurrency({ costPrice: 2, costPriceCurrency: 'USD', costPriceExchangeRate: 12_500 }, 'UZS', null),
    25_000,
  );
  assert.equal(costInDocumentCurrency({ costPrice: 25_600, costPriceCurrency: 'UZS' }, 'USD', 12_800), 2);
  assert.equal(costInDocumentCurrency({ costPrice: 25_600, costPriceCurrency: 'UZS' }, 'USD', null), null);
  assert.equal(costInDocumentCurrency({ costPrice: 2, costPriceCurrency: 'USD' }, 'UZS', null), null);
  assert.equal(costInDocumentCurrency({ costPrice: 0, costPriceCurrency: 'UZS' }, 'UZS', null), null);
  assert.equal(costInDocumentCurrency({ costPrice: 10, costPriceCurrency: null }, 'UZS', null), null);
});

test('problems list what blocks saving', () => {
  assert.deepEqual(
    purchaseProblems({ counterpartyId: null, warehouseId: null, currency: 'USD', exchangeRate: null, lines: [] }),
    ['noSupplier', 'noWarehouse', 'noExchangeRate', 'noLines'],
  );
  assert.deepEqual(
    purchaseProblems({
      counterpartyId: 's',
      warehouseId: 'w',
      currency: 'UZS',
      exchangeRate: null,
      lines: [
        { quantity: 0, unitPrice: NaN, discount: 0, vatRate: 0 },
        { quantity: 1, unitPrice: 100, discount: 150, vatRate: 0 },
      ],
    }),
    ['badQuantity', 'badPrice', 'badDiscount'],
  );
  assert.deepEqual(
    purchaseProblems({
      counterpartyId: 's',
      warehouseId: 'w',
      currency: 'USD',
      exchangeRate: 12_800,
      lines: [{ quantity: 1, unitPrice: 0, discount: 0, vatRate: 12 }],
    }),
    [],
  );
});

test('remaining never goes negative', () => {
  assert.equal(receiptRemaining({ totalAmount: 100, paidAmount: 40.5 }), 59.5);
  assert.equal(receiptRemaining({ totalAmount: '100', paidAmount: '120' }), 0);
});

test('services and finished products cannot be purchased', () => {
  assert.equal(isPurchasable({ type: 'PRODUCT' }), true);
  assert.equal(isPurchasable({ type: 'RAW_MATERIAL' }), true);
  assert.equal(isPurchasable({ type: 'SERVICE' }), false);
  assert.equal(isPurchasable({ type: 'FINISHED_PRODUCT' }), false);
});
