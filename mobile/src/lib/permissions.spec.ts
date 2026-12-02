/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can } from './permissions.ts';

test('admins can do everything, others only what they were granted', () => {
  assert.equal(can({ roles: ['company_admin'], permissions: [] }, 'finance:create'), true);
  assert.equal(can({ roles: ['cashier'], permissions: ['sales:view'] }, 'sales:view'), true);
  assert.equal(can({ roles: ['cashier'], permissions: ['sales:view'] }, 'finance:view'), false);
  assert.equal(can(null, 'sales:view'), false);
});
