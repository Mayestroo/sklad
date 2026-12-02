/**
 * Role checking utilities for authorization invariants.
 *
 * JWT roles are system role slugs (`super_admin`, `company_admin`,
 * `warehouse_manager`, ... — see SYSTEM_ROLES in permission-catalog.ts) or
 * tenant-defined role names, compared case-insensitively.
 */

/**
 * `company_admin` is the tenant's top role (it also bypasses
 * PermissionsGuard), so it counts as an admin here.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN'];
const MANAGER_ROLES = [...ADMIN_ROLES, 'MANAGER'];
const WAREHOUSE_ROLES = [
  ...MANAGER_ROLES,
  'WAREHOUSE',
  'WAREHOUSE_MANAGER',
  'STOREKEEPER',
  'OMBORCHI',
];

function hasAny(roles: string[], allowed: string[]): boolean {
  if (!roles || !Array.isArray(roles)) return false;
  return roles.some(
    (r) => typeof r === 'string' && allowed.includes(r.toUpperCase()),
  );
}

export function isAdmin(roles: string[]): boolean {
  return hasAny(roles, ADMIN_ROLES);
}

export function isManagerOrAbove(roles: string[]): boolean {
  return hasAny(roles, MANAGER_ROLES);
}

export function isWarehouseOrAbove(roles: string[]): boolean {
  return hasAny(roles, WAREHOUSE_ROLES);
}
