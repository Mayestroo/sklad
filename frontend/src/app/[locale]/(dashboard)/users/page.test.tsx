import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const auth = { token: 'tok', company: { id: 'tenant-1' }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import UsersPage from './page';

const staff = [
  {
    id: 'u1',
    email: 'kassir@example.com',
    firstName: 'Ali',
    lastName: 'Valiyev',
    preferredLanguage: 'uz',
    isActive: true,
    lastLoginAt: null,
    createdAt: '2026-11-01',
    roles: ['salesperson'],
  },
];

describe('Users page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  it('loads the staff and roles matrix', async () => {
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/users/roles'
          ? [
              {
                id: 'r1',
                slug: 'manager',
                isSystemRole: true,
                rolePermissions: [{ permission: { module: 'sales', action: 'VIEW', slug: 'sales:view' } }],
              },
            ]
          : staff,
      ),
    );
    renderPage(<UsersPage />);

    expect(await screen.findByText('kassir@example.com')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(
      '/users/staff',
      expect.objectContaining({ token: 'tok', tenantId: 'tenant-1' }),
    );
    expect(apiFetch).toHaveBeenCalledWith(
      '/users/roles',
      expect.objectContaining({ token: 'tok', tenantId: 'tenant-1' }),
    );
  });

  it('shows the error and reloads on retry', async () => {
    apiFetch.mockImplementation((url: string) =>
      url === '/users/roles' ? Promise.resolve([]) : Promise.reject(new Error('Server error')),
    );
    renderPage(<UsersPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    apiFetch.mockImplementation((url: string) => Promise.resolve(url === '/users/roles' ? [] : staff));
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('kassir@example.com')).toBeTruthy();
    await waitFor(() =>
      expect(apiFetch.mock.calls.filter(([u]) => u === '/users/staff').length).toBe(2),
    );
  });
});
