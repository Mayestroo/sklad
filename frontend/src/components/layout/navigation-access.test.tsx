import { describe, expect, it } from 'vitest';
import {
  NAV_SECTIONS,
  allNavLeaves,
  canAccessHref,
  filterNavSections,
  normalizeAppPath,
} from '@/lib/navigation';

function makeAuth(roles: string[], permissions: string[]) {
  const roleSet = new Set(roles);
  const permSet = new Set(permissions);
  return {
    hasRole: (slug: string) => roleSet.has(slug),
    hasPermission: (slug: string) =>
      roleSet.has('super_admin') || roleSet.has('company_admin') || permSet.has(slug),
  };
}

describe('navigation route access', () => {
  it('normalizes locale prefix and query string', () => {
    expect(normalizeAppPath('/uz/finance?new=expense')).toBe('/finance');
    expect(normalizeAppPath('/ru/settings/security')).toBe('/settings/security');
    expect(normalizeAppPath('/uz')).toBe('/');
  });

  it('gives company_admin every route', () => {
    const auth = makeAuth(['company_admin'], []);
    for (const leaf of allNavLeaves()) {
      expect(canAccessHref(leaf.href, auth.hasPermission, auth.hasRole)).toBe(true);
    }
  });

  it('gives accountant finance, accounting, analytics, reports, Excel import, and security', () => {
    const auth = makeAuth(
      ['accountant'],
      [
        'dashboard:view',
        'analytics:view',
        'reports:view',
        'finance:view',
        'accounting:view',
        'inventory:view',
        'production:view',
        'sales:view',
      ],
    );
    expect(canAccessHref('/finance', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/accounting', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/analytics', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/purchases/import', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/settings/security', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/sales/new', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/users', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/settings/branches', auth.hasPermission, auth.hasRole)).toBe(false);
  });

  it('scopes warehouse_manager away from finance, accounting, analytics, users, and sales creation', () => {
    const auth = makeAuth(
      ['warehouse_manager'],
      ['dashboard:view', 'inventory:view', 'inventory:create', 'production:view', 'reports:view', 'sales:view'],
    );
    expect(canAccessHref('/inventory', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/purchases/new', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/production', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/settings/security', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/finance', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/accounting', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/analytics', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/users', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/sales/new', auth.hasPermission, auth.hasRole)).toBe(false);
  });

  it('scopes production_worker to dashboard, inventory view, production, and own security', () => {
    const auth = makeAuth(
      ['production_worker'],
      ['dashboard:view', 'inventory:view', 'production:view', 'production:create', 'production:edit', 'production:complete'],
    );
    expect(canAccessHref('/', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/production', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/inventory', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/settings/security', auth.hasPermission, auth.hasRole)).toBe(true);
    expect(canAccessHref('/sales', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/finance', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/accounting', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/reports', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/analytics', auth.hasPermission, auth.hasRole)).toBe(false);
    expect(canAccessHref('/users', auth.hasPermission, auth.hasRole)).toBe(false);

    const sections = filterNavSections(NAV_SECTIONS, auth.hasPermission, auth.hasRole);
    const sectionTitles = sections.map((s) => s.title);
    expect(sectionTitles).not.toContain('sectionFinance');
    expect(sectionTitles).toContain('sectionWarehouse');
  });

  it('gives manager (rahbar) access to all business sections and read-only admin sections', () => {
    const auth = makeAuth(
      ['manager'],
      [
        'dashboard:view',
        'analytics:view',
        'reports:view',
        'sales:view',
        'sales:create',
        'inventory:view',
        'inventory:create',
        'production:view',
        'finance:view',
        'accounting:view',
        'users:view',
        'settings:view',
      ],
    );
    for (const leaf of allNavLeaves()) {
      expect(canAccessHref(leaf.href, auth.hasPermission, auth.hasRole)).toBe(true);
    }
  });

  it('hides unauthorized leaves such as salesExpenses when user lacks finance:view', () => {
    const auth = makeAuth(
      ['salesperson'],
      ['dashboard:view', 'sales:view', 'sales:create', 'inventory:view', 'production:view', 'reports:view'],
    );
    const sections = filterNavSections(NAV_SECTIONS, auth.hasPermission, auth.hasRole);
    const hrefs = sections.flatMap((s) =>
      s.entries.flatMap((e) => ('items' in e ? e.items.map((i) => i.href) : [e.href])),
    );
    expect(hrefs).toContain('/sales');
    expect(hrefs).not.toContain('/finance?new=expense');
    expect(hrefs).not.toContain('/accounting');
    expect(hrefs).not.toContain('/users');
  });
});
