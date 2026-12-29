'use client';

import { useState, FormEvent } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { DataTable, type Column } from '@/components/ui/list/DataTable';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { toast } from '@/context/ToastContext';
import {
  UserPlus,
  AlertCircle,
  Trash2, UserCog } from 'lucide-react';
import { errorMessage } from '@/lib/utils';

interface StaffUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  preferredLanguage: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: string[];
}

interface RolePermissionItem {
  permission: {
    module: string;
    action: string;
    slug: string;
  };
}

interface RoleRecord {
  id: string;
  slug: string;
  isSystemRole: boolean;
  rolePermissions: RolePermissionItem[];
}

const CORE_ROLES = [
  'manager',
  'accountant',
  'warehouse_manager',
  'salesperson',
  'production_worker',
] as const;

const ALL_ASSIGNABLE_ROLES = [
  'company_admin',
  ...CORE_ROLES,
  'cashier',
  'viewer',
] as const;

const MATRIX_MODULES: ReadonlyArray<{ module: string; totalActions: number }> = [
  { module: 'dashboard', totalActions: 1 },
  { module: 'analytics', totalActions: 1 },
  { module: 'reports', totalActions: 4 },
  { module: 'sales', totalActions: 4 },
  { module: 'inventory', totalActions: 4 },
  { module: 'production', totalActions: 6 },
  { module: 'finance', totalActions: 4 },
  { module: 'accounting', totalActions: 6 },
  { module: 'users', totalActions: 4 },
  { module: 'settings', totalActions: 2 },
  { module: 'billing', totalActions: 2 },
];

export default function UsersPage() {
  const tr = useTranslations('screens.usersPage');
  const tCommon = useTranslations('common');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const { token, company, hasPermission } = useAuth();

  const usersQuery = useApiQuery<StaffUser[]>('/users/staff');
  const rolesQuery = useApiQuery<RoleRecord[]>('/users/roles');
  const users = usersQuery.data ?? [];
  const roleRecords = rolesQuery.data ?? [];
  const loading = usersQuery.isPending;

  // Modal State - Create
  const [showModal, setShowModal] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [roleSlug, setRoleSlug] = useState('salesperson');
  const [preferredLanguage, setPreferredLanguage] = useState<'uz' | 'ru'>('uz');
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Modal State - Edit
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editRoleSlug, setEditRoleSlug] = useState('salesperson');
  const [editPreferredLanguage, setEditPreferredLanguage] = useState<'uz' | 'ru'>('uz');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Modal State - Delete
  const [deletingUser, setDeletingUser] = useState<StaffUser | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchUsers = () => void usersQuery.refetch();

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !company) return;
    setCreateLoading(true);
    setCreateError(null);

    try {
      await apiFetch('/users/invite', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          email,
          password,
          firstName,
          lastName,
          roleSlug,
          preferredLanguage,
        }),
      });

      setShowModal(false);
      setEmail('');
      setPassword('');
      setFirstName('');
      setLastName('');
      fetchUsers();
    } catch (err) {
      setCreateError(errorMessage(err) || (tr('xodimQoshishdaXatolik')));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleOpenEdit = (u: StaffUser) => {
    setEditingUser(u);
    setEditFirstName(u.firstName);
    setEditLastName(u.lastName);
    setEditRoleSlug(u.roles?.[0] || 'salesperson');
    setEditPreferredLanguage((u.preferredLanguage as 'uz' | 'ru') || 'uz');
    setEditError(null);
  };

  const handleUpdateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !company || !editingUser) return;
    setEditLoading(true);
    setEditError(null);
    try {
      await apiFetch(`/users/${editingUser.id}`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          firstName: editFirstName,
          lastName: editLastName,
          roleSlug: editRoleSlug,
          preferredLanguage: editPreferredLanguage,
        }),
      });
      setEditingUser(null);
      fetchUsers();
      toast.success(tr('foydalanuvchiMuvaffaqiyatliYangilandi'));
    } catch (err) {
      setEditError(errorMessage(err) || (tr('yangilashdaXatolik')));
    } finally {
      setEditLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!token || !company || !deletingUser) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/users/${deletingUser.id}`, {
        method: 'DELETE',
        token,
        tenantId: company.id,
        locale,
      });
      setDeletingUser(null);
      fetchUsers();
      toast.success(tr('foydalanuvchiMuvaffaqiyatliOchirildi'));
    } catch (err) {
      setDeleteError(errorMessage(err) || (tr('ochirishdaXatolik')));
    } finally {
      setDeleteLoading(false);
    }
  };

  const toggleUserStatus = async (userId: string, currentStatus: boolean) => {
    if (!token || !company) return;
    try {
      await apiFetch(`/users/${userId}/status`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          isActive: !currentStatus,
        }),
      });
      fetchUsers();
      toast.success(
        tr('foydalanuvchiHolatiMuvaffaqiyatliOzgarti')
      );
    } catch (err) {
      toast.error(errorMessage(err) || (tr('holatniYangilabBolmadi')));
    }
  };

  const getRoleBadgeVariant = (role: string) => {
    switch (role) {
      case 'company_admin':
      case 'super_admin':
        return 'error';
      case 'manager':
        return 'warning';
      case 'accountant':
        return 'info';
      case 'warehouse_manager':
        return 'info';
      case 'salesperson':
        return 'success';
      case 'production_worker':
        return 'success';
      case 'cashier':
        return 'neutral';
      default:
        return 'neutral';
    }
  };

  const tu = useTranslations('rd.users');
  const tl = useTranslations('rd.list');
  const roleName = (r: string) => ((ALL_ASSIGNABLE_ROLES as readonly string[]).includes(r) ? tu(`role_${r}`) : r);
  const roleOptions = ALL_ASSIGNABLE_ROLES.map((r) => ({
    value: r,
    label: roleName(r),
    description: tu(`roleDesc_${r}`),
  }));
  const matrixRoles = [...CORE_ROLES, 'company_admin'] as const;
  const permissionsByRole = new Map<string, Map<string, string[]>>();
  for (const rec of roleRecords) {
    const byModule = new Map<string, string[]>();
    for (const rp of rec.rolePermissions ?? []) {
      const list = byModule.get(rp.permission.module) ?? [];
      list.push(rp.permission.action);
      byModule.set(rp.permission.module, list);
    }
    permissionsByRole.set(rec.slug, byModule);
  }
  const formatCell = (slug: string, mod: string, totalActions: number) => {
    const actions = permissionsByRole.get(slug)?.get(mod) ?? [];
    if (actions.length === 0) return { label: '—', variant: 'neutral' as const, title: tu('matrixNone') };
    const title = actions.map((a) => tu(`act_${a}`)).join(', ');
    if (actions.length >= totalActions) return { label: tu('matrixFull'), variant: 'success' as const, title };
    if (actions.length === 1 && actions[0] === 'VIEW') {
      return { label: tu('matrixView'), variant: 'neutral' as const, title };
    }
    return {
      label: actions.map((a) => tu(`act_${a}`)).join(' · '),
      variant: 'info' as const,
      title,
    };
  };
  const inviteAs = (role: string) => {
    setRoleSlug(role);
    setCreateError(null);
    setShowModal(true);
  };
  const initials = (u: StaffUser) => `${u.firstName?.[0] ?? ''}${u.lastName?.[0] ?? ''}`.toUpperCase() || u.email[0]?.toUpperCase();
  const columns: Column<StaffUser>[] = [
    {
      key: 'name',
      label: tr('xodim'),
      primary: true,
      locked: true,
      sortValue: (u) => `${u.firstName} ${u.lastName}`,
      render: (u) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, opacity: u.isActive ? 1 : 0.6 }}>
          <span className="auth-avatar" style={{ width: 34, height: 34, fontSize: 'var(--text-xs)' }} aria-hidden>{initials(u)}</span>
          <div>
            <div style={{ fontWeight: 'var(--font-semibold)' }}>{u.firstName} {u.lastName}</div>
            <div className="rd-sub">{u.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: tIn('roli'),
      sortValue: (u) => u.roles.join(','),
      render: (u) => (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {u.roles.map((r) => (
            <Badge key={r} variant={getRoleBadgeVariant(r)}>{roleName(r)}</Badge>
          ))}
        </div>
      ),
    },
    { key: 'lang', label: tIn('til'), render: (u) => (u.preferredLanguage === 'ru' ? 'Русский' : 'O‘zbekcha') },
    { key: 'status', label: tl('status'), sortValue: (u) => (u.isActive ? 0 : 1), render: (u) => (u.isActive ? <Badge variant="success">{tr('faol')}</Badge> : <Badge variant="neutral">{tr('nofaol')}</Badge>) },
    {
      key: 'actions',
      label: tIn('amallar'),
      locked: true,
      render: (u) => (
        <div className="rd-row-actions">
          <ActionsMenu
            label={tl('rowActions')}
            actions={[
              { label: tl('edit'), onSelect: () => handleOpenEdit(u), hidden: !hasPermission('users:edit') },
              { label: u.isActive ? (tr('deaktivatsiya')) : tr('aktivlashtirish'), onSelect: () => void toggleUserStatus(u.id, u.isActive), hidden: !hasPermission('users:edit') },
              { label: tl('delete'), onSelect: () => { setDeletingUser(u); setDeleteError(null); }, danger: true, hidden: !hasPermission('users:delete') },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="rd-page">
      <PageHeader
        title={tIn('foydalanuvchilar_va_rollar')}
        subtitle={tu('subtitle')}
        actions={
          hasPermission('users:create') ? (
            <Button variant="primary" onClick={() => inviteAs('salesperson')}>
              <UserPlus size={16} aria-hidden /> {tr('xodimQoshish')}
            </Button>
          ) : undefined
        }
      />

      {/* Roles explained in words, with who has them and "invite as …" */}
      <section aria-labelledby="roles-title">
        <h2 id="roles-title" className="dash-section-title">{tu('rolesTitle')}</h2>
        <ul className="role-grid">
          {[...CORE_ROLES, 'company_admin'].map((r) => {
            const count = users.filter((u) => u.roles.includes(r)).length;
            return (
              <li key={r} className="stat-card">
                <span className="stat-label" style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
                  <Badge variant={getRoleBadgeVariant(r)}>{roleName(r)}</Badge>
                  <span className="tabular-nums">{tu('people', { count })}</span>
                </span>
                <span className="stat-secondary" style={{ marginTop: 4 }}>{tu(`roleDesc_${r}`)}</span>
                {hasPermission('users:create') && (
                  <button type="button" className="rd-linkbtn" style={{ paddingLeft: 0, marginTop: 4 }} onClick={() => inviteAs(r)}>
                    {tu('inviteAs')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Role × Module permission matrix loaded from /users/roles */}
      {roleRecords.length > 0 && (
        <section aria-labelledby="role-matrix-title">
          <h2 id="role-matrix-title" className="dash-section-title">{tu('matrixTitle')}</h2>
          <div className="rd-table-card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-xs)' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '10px 12px', borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-semibold)' }}>
                    {tu('matrixModule')}
                  </th>
                  {matrixRoles.map((slug) => (
                    <th key={slug} style={{ textAlign: 'left', padding: '10px 12px', borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-semibold)' }}>
                      {roleName(slug)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MATRIX_MODULES.map(({ module, totalActions }) => (
                  <tr key={module}>
                    <td style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-light)', fontWeight: 'var(--font-medium)', whiteSpace: 'nowrap' }}>
                      {tu(`mod_${module}`)}
                    </td>
                    {matrixRoles.map((slug) => {
                      const cell = formatCell(slug, module, totalActions);
                      return (
                        <td key={slug} title={cell.title} style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-light)', verticalAlign: 'middle' }}>
                          {cell.label === '—' ? (
                            <span style={{ color: 'var(--color-text-tertiary)' }}>—</span>
                          ) : (
                            <Badge variant={cell.variant}>{cell.label}</Badge>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="rd-table-card">
        {usersQuery.isError ? (
          <LoadError error={usersQuery.error} onRetry={fetchUsers} retrying={usersQuery.isFetching} />
        ) : (
          <DataTable
            rows={users}
            columns={columns}
            rowKey={(u) => u.id}
            onRowClick={hasPermission('users:edit') ? (u) => handleOpenEdit(u) : undefined}
            loading={loading}
            empty={<EmptyState title={tr('hozirchaXodimlarYoq')} description={tu('emptyHint')} />}
          />
        )}
      </div>

      {/* Invite User Modal */}
      <Modal icon={<UserPlus size={20} />} description={tr('xodimShuEPochtaVa')} isOpen={Boolean(showModal)} onClose={() => setShowModal(false)} title={tr('yangiXodimBiriktirish')} size="md"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={() => setShowModal(false)}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" form="page-form" variant="primary" disabled={createLoading}>
            {createLoading ? tCommon('loading') : (tr('biriktirish'))}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('page-form') as HTMLFormElement | null)?.requestSubmit()}
    >

        {createError && (
          <div style={{ padding: '10px', backgroundColor: 'var(--color-error-50)', color: 'var(--color-error-700)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-xs)', marginBottom: 'var(--space-3)' }}>
            {createError}
          </div>
        )}

        <form id="page-form" onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>
                {tr('ism')}
              </label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jasur"
                style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>
                {tr('familiya')}
              </label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Karimov"
                style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jasur@company.uz"
              style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>
              {tr('vaqtinchalikParol')}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <Select
              label={tr('tizimRoli')}
              options={roleOptions}
              value={roleSlug}
              onChange={(val) => setRoleSlug(val)}
            />

            <Select
              label={tr('afzalTil')}
              options={[
                { value: 'uz', label: 'O\'zbekcha (UZ)' },
                { value: 'ru', label: 'Русский (RU)' },
              ]}
              value={preferredLanguage}
              onChange={(val) => setPreferredLanguage(val as typeof preferredLanguage)}
            />
          </div>
      </form>
    </Modal>

      {/* Edit User Modal */}
      {editingUser && (
      <Modal icon={<UserCog size={20} />} isOpen={Boolean(editingUser)} onClose={() => setEditingUser(null)} title={tr('xodimniTahrirlash')} size="md"
      footer={
        <>
          <Button data-dialog-cancel type="button" variant="secondary" onClick={() => setEditingUser(null)}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" form="page-form-2" variant="primary" disabled={editLoading}>
            {editLoading ? tCommon('loading') : (tr('ozgarishlarniSaqlash'))}
          </Button>
        </>
      }
      onSubmitShortcut={() => (document.getElementById('page-form-2') as HTMLFormElement | null)?.requestSubmit()}
    >

        {editError && (
          <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-error-50)', color: 'var(--color-error-700)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
            <AlertCircle size={16} />
            <span>{editError}</span>
          </div>
        )}

        <form id="page-form-2" onSubmit={handleUpdateUser} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>
                {tr('ism')}
              </label>
              <input
                type="text"
                required
                value={editFirstName}
                onChange={(e) => setEditFirstName(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>
                {tr('familiya')}
              </label>
              <input
                type="text"
                required
                value={editLastName}
                onChange={(e) => setEditLastName(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', outline: 'none' }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', marginBottom: '4px' }}>Email</label>
            <input
              type="email"
              disabled
              value={editingUser.email}
              style={{ width: '100%', padding: '8px 12px', fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)', color: 'var(--color-text-tertiary)', outline: 'none' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <Select
              label={tr('tizimRoli')}
              options={roleOptions}
              value={editRoleSlug}
              onChange={(val) => setEditRoleSlug(val)}
            />

            <Select
              label={tr('afzalTil')}
              options={[
                { value: 'uz', label: 'O\'zbekcha (UZ)' },
                { value: 'ru', label: 'Русский (RU)' },
              ]}
              value={editPreferredLanguage}
              onChange={(val) => setEditPreferredLanguage(val as typeof editPreferredLanguage)}
            />
          </div>
      </form>
    </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {deletingUser && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 60,
            padding: 'var(--space-4)',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-bg-primary)',
              borderRadius: 'var(--radius-lg)',
              maxWidth: '440px',
              width: '100%',
              padding: 'var(--space-6)',
              boxShadow: 'var(--shadow-xl)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: 'var(--space-4)', color: 'var(--color-error-700)' }}>
              <Trash2 size={24} />
              <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
                {tr('foydalanuvchiniOchirish')}
              </h2>
            </div>

            {deleteError && (
              <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-error-50)', color: 'var(--color-error-700)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                <AlertCircle size={16} />
                <span>{deleteError}</span>
              </div>
            )}

            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginBottom: 'var(--space-6)', lineHeight: 1.5 }}>
              {tr('haqiqatanHamFoydalanuvchisiniOchirmoqchi', { firstName: String(deletingUser.firstName), lastName: String(deletingUser.lastName), email: String(deletingUser.email) })}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <Button type="button" variant="secondary" onClick={() => setDeletingUser(null)} disabled={deleteLoading}>
                {tCommon('cancel')}
              </Button>
              <Button variant="danger"
                type="button"
                onClick={handleDeleteUser}
                disabled={deleteLoading}
              >
                {deleteLoading ? tCommon('loading') : (tr('haOchirish'))}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
