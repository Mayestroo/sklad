/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  counterpartyBody,
  counterpartyFormFrom,
  counterpartyProblems,
  emptyCounterpartyForm,
} from './counterparty-form-math.ts';

test('a name is required', () => {
  assert.deepEqual(counterpartyProblems(emptyCounterpartyForm()), ['noName']);
  assert.deepEqual(counterpartyProblems({ ...emptyCounterpartyForm(), name: '  ' }), ['noName']);
  assert.deepEqual(counterpartyProblems({ ...emptyCounterpartyForm('SUPPLIER'), name: 'Baraka MChJ' }), []);
});

test('an email, when typed, must look like one', () => {
  const d = { ...emptyCounterpartyForm(), name: 'Ali' };
  assert.deepEqual(counterpartyProblems({ ...d, email: 'ali@' }), ['badEmail']);
  assert.deepEqual(counterpartyProblems({ ...d, email: ' ali@mail.uz ' }), []);
});

test('emptied optional fields go out as null so PATCH clears them', () => {
  const d = counterpartyFormFrom({ type: 'BOTH', name: ' Ali ', phone: '+998 90 123 45 67', inn: '123456789', address: null });
  const body = counterpartyBody({ ...d, inn: ' ' });
  assert.equal(body.name, 'Ali');
  assert.equal(body.type, 'BOTH');
  assert.equal(body.phone, '+998 90 123 45 67');
  assert.equal(body.inn, null);
  assert.equal(body.address, null);
  assert.equal('folderId' in body, false);
});
