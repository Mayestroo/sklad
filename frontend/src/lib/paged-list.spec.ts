import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOCUMENT_PAGE_SIZE, listPageOf, pageFor, pageInfo, withPage } from './paged-list.ts';

test('withPage adds page and limit and keeps the filters', () => {
  assert.equal(withPage('/sales/invoices', 1, 50), '/sales/invoices?page=1&limit=50');
  assert.equal(
    withPage('/sales/invoices?status=POSTED&search=a+b', 3, 50),
    '/sales/invoices?status=POSTED&search=a+b&page=3&limit=50',
  );
  assert.equal(withPage('/x?page=9&limit=1', 2, 20), '/x?page=2&limit=20');
});

test('the page size stays within the API maximum', () => {
  assert.ok(DOCUMENT_PAGE_SIZE <= 200);
});

test('pageInfo numbers the rows shown and the pages', () => {
  assert.deepEqual(pageInfo(312, 1, 50, 50), { from: 1, to: 50, pageCount: 7, hasPrev: false, hasNext: true });
  assert.deepEqual(pageInfo(312, 7, 50, 12), { from: 301, to: 312, pageCount: 7, hasPrev: true, hasNext: false });
  assert.deepEqual(pageInfo(0, 1, 50, 0), { from: 0, to: 0, pageCount: 1, hasPrev: false, hasNext: false });
  assert.deepEqual(pageInfo(50, 1, 50, 50), { from: 1, to: 50, pageCount: 1, hasPrev: false, hasNext: false });
});

test('pageFor goes back to page 1 when the filters change', () => {
  assert.equal(pageFor({ filters: 'status=POSTED', page: 4 }, 'status=POSTED'), 4);
  assert.equal(pageFor({ filters: 'status=POSTED', page: 4 }, 'status=DRAFT'), 1);
});

test('listPageOf unwraps both paged responses and plain arrays', () => {
  assert.deepEqual(listPageOf(undefined), { rows: [], total: 0 });
  assert.deepEqual(listPageOf({ data: ['a', 'b'], total: 12, page: 1, limit: 2 }), {
    rows: ['a', 'b'],
    total: 12,
  });
  assert.deepEqual(listPageOf(['a', 'b', 'c', 'd', 'e'], 2, 2), {
    rows: ['c', 'd'],
    total: 5,
  });
});
