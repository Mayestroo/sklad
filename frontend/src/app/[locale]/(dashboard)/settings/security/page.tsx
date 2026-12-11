'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { formatDate, formatDateTime } from '@/lib/utils';
import { FilterBar, useFilterState, type FilterDef } from '@/components/ui/filters';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { matchesSearch } from '@/components/ui/SearchField';
import { Database, History } from 'lucide-react';
import { BACKUPS_MANAGED_BY_NEON_MESSAGE } from '@shared/types';
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS } from '@/lib/platform-labels';
import { localeText } from '@/lib/constants/statuses';

/** GET /audit-logs */
interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string | null;
  createdAt: string;
  user?: { firstName: string; lastName: string } | null;
}

// Shared words for audit codes (also used by the platform owner pages).
const ACTIONS = AUDIT_ACTION_LABELS;
const ENTITIES = AUDIT_ENTITY_LABELS;

const PAGE = 50;

const FILTER_DEFAULTS = { action: '', signIns: '' };

export default function SecurityPage() {
  const tx = useTranslations('screens.settingsSecurityPage');
  const locale = useLocale() as 'uz' | 'ru';
  const [limit, setLimit] = useState(PAGE);
  const auditQuery = useApiQuery<AuditLogRow[]>(`/audit-logs?limit=${limit}`, { keepPrevious: true });
  const auditLogs = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);
  // Filters live in the URL and are remembered per user.
  const lf = useFilterState('security.audit', FILTER_DEFAULTS);
  const search = lf.search;
  const action = lf.values.action;
  // Sign-ins are most of the log; by default the list shows what was changed.
  const changesOnly = lf.values.signIns !== '1';
  const tsec = useTranslations('rd.security');
  // Group by the local calendar day the time is shown in (not the UTC date).
  const dayKey = (iso: string) => new Date(iso).toDateString();

  const actionLabel = (a: string) => (ACTIONS[a] ? localeText(ACTIONS[a], locale) : a);
  const entityLabel = (e: string) => (ENTITIES[e] ? localeText(ENTITIES[e], locale) : e);
  const userName = (log: AuditLogRow) => (log.user ? `${log.user.firstName} ${log.user.lastName}`.trim() : tx('tizim'));

  const rows = useMemo(
    () =>
      auditLogs.filter(
        (log) => (!action || log.action === action) && (!changesOnly || action || (log.action !== 'LOGIN' && log.action !== 'LOGOUT')) && matchesSearch(search, userName(log), entityLabel(log.entityType), log.ipAddress),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auditLogs, action, search, locale, changesOnly],
  );

  const th = { padding: '12px', fontWeight: 'var(--font-medium)' } as const;

  const filterDefs: FilterDef[] = [
    { key: 'action', kind: 'select', label: tx('harakat'), options: Object.keys(ACTIONS).map((a) => ({ value: a, label: actionLabel(a), count: auditLogs.filter((l) => l.action === a).length })) },
    // Sign-ins are most of the log; by default the list shows what was changed.
    ...(action ? [] : [{ key: 'signIns', kind: 'toggle', label: tsec('withSignIns') } satisfies FilterDef]),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div style={{ marginBottom: 'calc(-1 * var(--space-5))' }}>
        <PageHeader
          title={tx('xavfsizlik')}
          subtitle={tx('tizimdaKimQachonVaNimani')}
        />
      </div>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
          <Database size={18} aria-hidden style={{ color: 'var(--color-text-secondary)' }} />
          <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>{tx('zaxiraNusxalar')}</h2>
        </div>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>{BACKUPS_MANAGED_BY_NEON_MESSAGE[locale]}</p>
      </Card>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
          <History size={18} aria-hidden style={{ color: 'var(--color-text-secondary)' }} />
          <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>{tx('harakatlarJurnali')}</h2>
        </div>

        {auditLogs.length > 0 && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <FilterBar state={lf} defs={filterDefs} searchPlaceholder={tx('foydalanuvchiObyektYokiIp')} resultCount={rows.length} />
          </div>
        )}

        {auditQuery.isError ? (
          <LoadError error={auditQuery.error} onRetry={() => void auditQuery.refetch()} retrying={auditQuery.isFetching} />
        ) : auditQuery.isPending ? (
          <SkeletonRows rows={6} columns={5} />
        ) : auditLogs.length === 0 ? (
          <EmptyState compact icon={History} title={tx('hozirchaHarakatlarYoq')} description={tx('buYerdaTizimgaKirishlarHujjat')} />
        ) : rows.length === 0 ? (
          <EmptyState compact title={tx('hechNarsaTopilmadi')} description={tx('qidiruvYokiHarakatniOzgartiring')} />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="app-table-stack" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 'var(--text-sm)' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)' }}>
                  <th scope="col" style={th}>{tx('qachon')}</th>
                  <th scope="col" style={th}>{tx('foydalanuvchi')}</th>
                  <th scope="col" style={th}>{tx('harakat')}</th>
                  <th scope="col" style={th}>{tx('obyekt')}</th>
                  <th scope="col" style={th}>{tx('ipManzil')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((log, i) => [
                  ...(i === 0 || dayKey(rows[i - 1].createdAt) !== dayKey(log.createdAt)
                    ? [
                        <tr key={`d-${log.id}`} className="jr-day">
                          <td colSpan={5}>
                            <strong>{formatDate(log.createdAt, locale)}</strong>
                            <span className="rd-sub" style={{ display: 'inline', marginLeft: 8 }}>
                              {tsec('dayLine', { count: rows.filter((r) => dayKey(r.createdAt) === dayKey(log.createdAt)).length, deleted: rows.filter((r) => dayKey(r.createdAt) === dayKey(log.createdAt) && r.action === 'DELETE').length })}
                            </span>
                          </td>
                        </tr>,
                      ]
                    : []),
                  <tr key={log.id} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                    <td data-primary style={{ padding: '12px', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }} className="tabular-nums">{formatDateTime(log.createdAt, locale)}</td>
                    <td data-label={tx('foydalanuvchi')} style={{ padding: '12px', fontWeight: 'var(--font-medium)' }}>{userName(log)}</td>
                    <td data-label={tx('harakat')} style={{ padding: '12px' }}>
                      <Badge variant={ACTIONS[log.action]?.variant ?? 'neutral'}>{actionLabel(log.action)}</Badge>
                    </td>
                    <td data-label={tx('obyekt')} style={{ padding: '12px' }} title={`${log.entityType} ${log.entityId}`}>{entityLabel(log.entityType)}</td>
                    <td data-label={tx('ipManzil')} style={{ padding: '12px', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>{log.ipAddress || '—'}</td>
                  </tr>,
                ])}
              </tbody>
            </table>
          </div>
        )}

        {auditLogs.length >= limit && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--space-4)' }}>
            <Button variant="outline" size="sm" loading={auditQuery.isFetching} loadingText={tx('yuklanmoqda')} onClick={() => setLimit((l) => l + PAGE)}>
              {tx('yanaKorsatish')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
