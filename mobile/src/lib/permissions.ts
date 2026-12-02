/** Same rule as the web AuthContext.hasPermission. */
export interface PermissionSubject {
  roles: string[];
  permissions: string[];
}

export type Permission =
  | 'analytics:view'
  | 'inventory:view'
  | 'inventory:create'
  | 'inventory:edit'
  | 'inventory:delete'
  | 'sales:view'
  | 'sales:create'
  | 'sales:edit'
  | 'sales:delete'
  | 'finance:view'
  | 'finance:create'
  | 'production:view'
  | 'production:create'
  | 'production:edit'
  | 'production:delete'
  | 'production:complete'
  | 'production:cancel'
  | 'accounting:view';

export function can(user: PermissionSubject | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  if (user.roles.includes('super_admin') || user.roles.includes('company_admin')) return true;
  return user.permissions.includes(permission);
}
