import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/render-page';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
// Super-admin with no company selected: platform data must still load.
const auth = { token: 'tok', company: null, user: { roles: ['super_admin'] }, hasPermission: () => true };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('next-intl', async () => (await import('@/test/next-intl')).mockNextIntl('uz', { keysOutside: true }));
vi.mock('@/context/ToastContext', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import SuperAdminSecurityPage from './page';

const ENDPOINT = '/super-admin/audit-logs';
const rows = [{ id: 'l1', action: 'TENANT_BLOCKED', entityType: 'Company', ipAddress: '127.0.0.1', createdAt: '2026-11-01', user: { firstName: 'Ali', lastName: 'Valiyev', email: 'a@example.com' } }];
const callsTo = (url: string) => apiFetch.mock.calls.filter(([u]) => u === url).length;

describe('Super-admin Security page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  it('loads once without a company and without a tenant header', async () => {
    apiFetch.mockResolvedValue(rows);
    renderPage(<SuperAdminSecurityPage />);

    expect(await screen.findByText('TENANT_BLOCKED')).toBeTruthy();
    // The audit log once (the company list for names is a separate request).
    expect(callsTo(ENDPOINT)).toBe(1);
    expect(apiFetch).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({ token: 'tok' }));
    for (const call of apiFetch.mock.calls) expect(call[1].tenantId).toBeUndefined();
  });

  it('shows the error and reloads on retry', async () => {
    apiFetch.mockRejectedValueOnce(new Error('Server error'));
    renderPage(<SuperAdminSecurityPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Server error');

    apiFetch.mockResolvedValueOnce(rows);
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));

    expect(await screen.findByText('TENANT_BLOCKED')).toBeTruthy();
    await waitFor(() => expect(callsTo(ENDPOINT)).toBe(2));
  });
});
