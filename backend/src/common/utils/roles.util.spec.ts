import { isAdmin, isManagerOrAbove, isWarehouseOrAbove } from './roles.util';

describe('roles.util', () => {
  it('treats the company admin slug as an admin (it is what JWTs carry)', () => {
    expect(isAdmin(['company_admin'])).toBe(true);
    expect(isManagerOrAbove(['company_admin'])).toBe(true);
    expect(isWarehouseOrAbove(['company_admin'])).toBe(true);
  });

  it('keeps super admin and legacy upper-case names working', () => {
    expect(isAdmin(['super_admin'])).toBe(true);
    expect(isAdmin(['ADMIN'])).toBe(true);
    expect(isManagerOrAbove(['MANAGER'])).toBe(true);
  });

  it('lets a warehouse manager run warehouse steps but not approvals', () => {
    expect(isWarehouseOrAbove(['warehouse_manager'])).toBe(true);
    expect(isManagerOrAbove(['warehouse_manager'])).toBe(false);
    expect(isAdmin(['warehouse_manager'])).toBe(false);
  });

  it('lets a manager (rahbar) approve orders and run warehouse steps, without admin', () => {
    expect(isManagerOrAbove(['manager'])).toBe(true);
    expect(isWarehouseOrAbove(['manager'])).toBe(true);
    expect(isAdmin(['manager'])).toBe(false);
  });

  it('gives sellers, cashiers, production workers and viewers none of these', () => {
    for (const role of [
      'salesperson',
      'cashier',
      'viewer',
      'accountant',
      'production_worker',
    ]) {
      expect(isAdmin([role])).toBe(false);
      expect(isManagerOrAbove([role])).toBe(false);
      expect(isWarehouseOrAbove([role])).toBe(false);
    }
  });

  it('handles missing or malformed role lists', () => {
    expect(isAdmin(undefined as unknown as string[])).toBe(false);
    expect(isManagerOrAbove([])).toBe(false);
    expect(isWarehouseOrAbove([null as unknown as string])).toBe(false);
  });
});
