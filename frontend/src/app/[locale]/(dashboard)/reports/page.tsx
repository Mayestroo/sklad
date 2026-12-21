'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  Clock,
  EyeOff,
  FileSpreadsheet,
  Link2,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmContext';
import { useToast } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { formatAsOfTimestamp, formatDotDate } from '@/lib/reports-client';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadError } from '@/components/ui/LoadError';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import type {
  ReportArchiveSummary,
  ReportCatalogItem,
  ReportDepartment,
  ReportShareLinkInfo,
} from '@shared/types';

type HubTab = 'catalog' | 'archive' | 'schedules';

const DEPARTMENTS: ReportDepartment[] = [
  'sales',
  'purchases',
  'inventory',
  'production',
  'finance',
  'accounting',
  'counterparties',
];

export default function ReportsCenterPage() {
  const t = useTranslations('reports');
  const locale = (useLocale() === 'ru' ? 'ru' : 'uz') as 'uz' | 'ru';
  const searchParams = useSearchParams();
  const initialDept = searchParams.get('department') || '';

  const { token, company, hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();

  const [tab, setTab] = useState<HubTab>('catalog');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState(initialDept);
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const catalogUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (department) qs.set('department', department);
    if (search.trim()) qs.set('search', search.trim());
    if (favoritesOnly) qs.set('favoritesOnly', 'true');
    const s = qs.toString();
    return `/reports/catalog${s ? `?${s}` : ''}`;
  }, [department, search, favoritesOnly]);

  const catalogQuery = useApiQuery<ReportCatalogItem[]>(catalogUrl, {
    keepPrevious: true,
  });
  const archiveQuery = useApiQuery<ReportArchiveSummary[]>('/reports/archive', {
    enabled: tab === 'archive',
  });
  const schedulesQuery = useApiQuery<
    Array<{
      id: string;
      reportCode: string;
      cronRule: string;
      periodRule: string;
      format: string;
      locale: 'uz' | 'ru';
      isActive: boolean;
      nextRunAt: string;
      lastRunAt: string | null;
      lastStatus: string | null;
      lastError: string | null;
      recipients: Array<{ name: string; channel: 'TELEGRAM' | 'EMAIL'; address: string }>;
    }>
  >('/reports/schedules', { enabled: tab === 'schedules' });
  const channelsQuery = useApiQuery<{
    telegramConfigured: boolean;
    emailConfigured: boolean;
    schedulerEnabled: boolean;
  }>('/reports/schedules/status', { enabled: tab === 'schedules' });

  const canCreate = hasPermission('reports:create');
  const canEdit = hasPermission('reports:edit');
  const canDelete = hasPermission('reports:delete');

  const [schedCode, setSchedCode] = useState('executive-weekly');
  const [schedCron, setSchedCron] = useState('WEEKLY_MON_08');
  const [schedPeriod, setSchedPeriod] = useState('PREV_WEEK');
  const [schedFormat, setSchedFormat] = useState<'PDF' | 'XLSX'>('XLSX');
  const [schedChannel, setSchedChannel] = useState<'TELEGRAM' | 'EMAIL'>('TELEGRAM');
  const [schedName, setSchedName] = useState('');
  const [schedAddress, setSchedAddress] = useState('');
  const [schedBusy, setSchedBusy] = useState(false);

  const executiveReports = useMemo(
    () => (catalogQuery.data ?? []).filter((r) => r.department === 'executive'),
    [catalogQuery.data],
  );
  const departmentReports = useMemo(
    () => (catalogQuery.data ?? []).filter((r) => r.department !== 'executive'),
    [catalogQuery.data],
  );
  const recentReports = useMemo(
    () =>
      (catalogQuery.data ?? [])
        .filter((r) => r.lastOpenedAt)
        .sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''))
        .slice(0, 4),
    [catalogQuery.data],
  );

  async function toggleFavorite(item: ReportCatalogItem) {
    try {
      await apiFetch(`/reports/favorites/${item.code}`, {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({ isFavorite: !item.isFavorite }),
      });
      await catalogQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRegenerate(id: string) {
    try {
      await apiFetch(`/reports/archive/${id}/regenerate`, {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(t('regeneratedOk'));
      await archiveQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleHide(id: string) {
    const ok = await confirm({
      title: t('hide'),
      description: t('hideConfirm'),
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/reports/archive/${id}/hide`, {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
      });
      toast.success(t('hiddenOk'));
      await archiveQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleQuickShare(id: string) {
    try {
      const link = await apiFetch<ReportShareLinkInfo>(
        `/reports/archive/${id}/share-links`,
        {
          method: 'POST',
          token: token ?? undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify({ expiresInDays: 7 }),
        },
      );
      const fullUrl = `${window.location.origin}/${locale}${link.urlPath}`;
      await navigator.clipboard.writeText(fullUrl).catch(() => undefined);
      toast.success(`${t('copied')}: ${fullUrl}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!schedName.trim() || !schedAddress.trim()) return;
    setSchedBusy(true);
    try {
      await apiFetch('/reports/schedules', {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({
          reportCode: schedCode,
          cronRule: schedCron,
          periodRule: schedPeriod,
          format: schedFormat,
          locale,
          recipients: [{ name: schedName.trim(), channel: schedChannel, address: schedAddress.trim() }],
        }),
      });
      setSchedName('');
      setSchedAddress('');
      toast.success(t('scheduleCreatedOk'));
      await schedulesQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSchedBusy(false);
    }
  }

  async function handleToggleSchedule(id: string, isActive: boolean) {
    try {
      await apiFetch(`/reports/schedules/${id}`, {
        method: 'PATCH',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
        body: JSON.stringify({ isActive: !isActive }),
      });
      await schedulesQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRunScheduleNow(id: string) {
    try {
      const res = await apiFetch<{ status: string; error?: string }>(
        `/reports/schedules/${id}/run-now`,
        {
          method: 'POST',
          token: token ?? undefined,
          tenantId: company?.id,
          locale,
        },
      );
      if (res.status === 'OK') toast.success(t('scheduleRunOk'));
      else toast.error(res.error || 'Failed');
      await schedulesQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDeleteSchedule(id: string) {
    const ok = await confirm({
      title: t('scheduleDelete'),
      description: t('scheduleDeleteConfirm'),
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/reports/schedules/${id}`, {
        method: 'DELETE',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
      });
      await schedulesQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="rd-page">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      {/* Top Tabs */}
      <nav className="sec-tabs no-print" aria-label={t('title')}>
        <button
          type="button"
          className="sec-tab"
          aria-current={tab === 'catalog' ? 'page' : undefined}
          onClick={() => setTab('catalog')}
        >
          <FileSpreadsheet size={16} aria-hidden />
          <span>{t('tabCatalog')}</span>
        </button>
        <button
          type="button"
          className="sec-tab"
          aria-current={tab === 'archive' ? 'page' : undefined}
          onClick={() => setTab('archive')}
        >
          <Archive size={16} aria-hidden />
          <span>{t('tabArchive')}</span>
        </button>
        <button
          type="button"
          className="sec-tab"
          aria-current={tab === 'schedules' ? 'page' : undefined}
          onClick={() => setTab('schedules')}
        >
          <Clock size={16} aria-hidden />
          <span>{t('tabSchedules')}</span>
        </button>
      </nav>

      {tab === 'catalog' && (
        <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
          {/* Highlighted Executive Block (TZ §3.1, §6) */}
          {executiveReports.length > 0 && (
            <section
              aria-label={t('executiveTitle')}
              style={{
                padding: 'var(--space-5)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--color-info-100)',
                background: 'var(--color-info-50)',
                display: 'grid',
                gap: 'var(--space-4)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Sparkles size={20} style={{ color: 'var(--color-info-700)' }} aria-hidden />
                <div>
                  <h2 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)' }}>
                    {t('executiveTitle')}
                  </h2>
                  <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                    {t('executiveSubtitle')}
                  </p>
                </div>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: 'var(--space-3)',
                }}
              >
                {executiveReports.map((item) => (
                  <Card key={item.code}>
                    <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                        <h3 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>
                          {item.title[locale]}
                        </h3>
                        {item.isConfidential && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 'var(--text-xs)',
                              color: 'var(--color-warning-700)',
                              background: 'var(--color-warning-50)',
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-sm)',
                            }}
                          >
                            <Lock size={12} aria-hidden /> {t('confidential')}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                        {item.question[locale]}
                      </p>
                      <div>
                        <Link
                          href={`/reports/${item.code}`}
                          style={{ ...buttonStyle('primary', 'md'), textDecoration: 'none', minHeight: 44 }}
                        >
                          {item.code === 'executive-monthly'
                            ? t('prepareMonthly')
                            : t('prepareWeekly')}
                        </Link>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Search & Department Filters */}
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
                <Search
                  size={16}
                  aria-hidden
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--color-text-tertiary)',
                  }}
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchPlaceholder')}
                  style={{
                    width: '100%',
                    minHeight: 44,
                    paddingLeft: 38,
                    paddingRight: 12,
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg-input)',
                    color: 'var(--color-text-primary)',
                    fontSize: 'var(--text-sm)',
                  }}
                />
              </div>
              <Button
                variant={favoritesOnly ? 'primary' : 'outline'}
                onClick={() => setFavoritesOnly((prev) => !prev)}
                style={{ minHeight: 44 }}
              >
                <Star size={16} aria-hidden /> {t('favoritesOnly')}
              </Button>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <Button
                size="sm"
                variant={department === '' ? 'primary' : 'outline'}
                onClick={() => setDepartment('')}
              >
                {t('allDepartments')}
              </Button>
              {DEPARTMENTS.map((dept) => (
                <Button
                  key={dept}
                  size="sm"
                  variant={department === dept ? 'primary' : 'outline'}
                  onClick={() => setDepartment(dept)}
                >
                  {t(`departments.${dept}`)}
                </Button>
              ))}
            </div>
          </div>

          {/* Recently opened */}
          {recentReports.length > 0 && !search && !department && !favoritesOnly && (
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-semibold)' }}>
                {t('recentTitle')}:
              </span>
              {recentReports.map((r) => (
                <Link
                  key={r.code}
                  href={`/reports/${r.code}`}
                  style={{
                    fontSize: 'var(--text-xs)',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface)',
                    color: 'var(--color-text-primary)',
                    textDecoration: 'none',
                  }}
                >
                  {r.title[locale]}
                </Link>
              ))}
            </div>
          )}

          {/* Report Cards Grid */}
          {catalogQuery.isError ? (
            <LoadError error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />
          ) : catalogQuery.isPending ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 'var(--space-3)' }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} height={140} />
              ))}
            </div>
          ) : departmentReports.length === 0 && executiveReports.length === 0 ? (
            <EmptyState title={t('noReportsFound')} description={t('searchPlaceholder')} />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 'var(--space-3)',
              }}
            >
              {departmentReports.map((item) => (
                <Card key={item.code}>
                  <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 'var(--space-3)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
                      <div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                          {t(`departments.${item.department}`)}
                        </div>
                        <h3 style={{ margin: '2px 0 0', fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>
                          {item.title[locale]}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(item)}
                        aria-label={t('favoritesOnly')}
                        aria-pressed={item.isFavorite}
                        style={{
                          minWidth: 36,
                          minHeight: 36,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--color-border)',
                          background: 'var(--color-surface)',
                          cursor: 'pointer',
                          color: item.isFavorite ? 'var(--color-warning-600)' : 'var(--color-text-tertiary)',
                        }}
                      >
                        <Star size={16} fill={item.isFavorite ? 'currentColor' : 'none'} aria-hidden />
                      </button>
                    </div>
                    <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', flex: 1 }}>
                      {item.question[locale]}
                    </p>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <div style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                        {item.isConfidential && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-warning-700)', background: 'var(--color-warning-50)', padding: '2px 6px', borderRadius: 'var(--radius-sm)' }}>
                            {t('confidential')}
                          </span>
                        )}
                        {item.requiresSignature && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-info-700)', background: 'var(--color-info-50)', padding: '2px 6px', borderRadius: 'var(--radius-sm)' }}>
                            {t('signature')}
                          </span>
                        )}
                      </div>
                      <Link
                        href={`/reports/${item.code}`}
                        style={{ ...buttonStyle('outline', 'sm'), textDecoration: 'none', minHeight: 40 }}
                      >
                        {t('open')}
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'archive' && (
        <Card>
          {archiveQuery.isError ? (
            <LoadError error={archiveQuery.error} onRetry={() => void archiveQuery.refetch()} />
          ) : archiveQuery.isPending ? (
            <Skeleton height={160} />
          ) : !archiveQuery.data?.length ? (
            <EmptyState title={t('noArchive')} description={t('executiveSubtitle')} />
          ) : (
            <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
              {archiveQuery.data.map((arch) => (
                <div
                  key={arch.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 'var(--space-3)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      <strong>{arch.title[locale]}</strong>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                        {t('versionLabel')} v{arch.version}
                      </span>
                      {arch.isStale && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 'var(--text-xs)',
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--color-warning-50)',
                            color: 'var(--color-warning-800)',
                          }}
                        >
                          <AlertTriangle size={12} aria-hidden /> {t('staleBadge')}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                      {formatDotDate(arch.periodFrom)} – {formatDotDate(arch.periodTo)}
                      {arch.preparedByName ? ` · ${arch.preparedByName}` : ''}
                      {arch.submittedTo ? ` → ${arch.submittedTo}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {canCreate && arch.isStale && (
                      <Button size="sm" variant="outline" onClick={() => void handleRegenerate(arch.id)}>
                        <RefreshCw size={14} aria-hidden /> {t('regenerate')}
                      </Button>
                    )}
                    {canCreate && (
                      <Button size="sm" variant="outline" onClick={() => void handleQuickShare(arch.id)}>
                        <Link2 size={14} aria-hidden /> {t('share')}
                      </Button>
                    )}
                    {canDelete && (
                      <Button size="sm" variant="danger-outline" onClick={() => void handleHide(arch.id)}>
                        <EyeOff size={14} aria-hidden /> {t('hide')}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'schedules' && (
        <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
          {channelsQuery.data && (
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', fontSize: 'var(--text-xs)' }}>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: channelsQuery.data.telegramConfigured ? 'var(--color-success-50)' : 'var(--color-warning-50)',
                  color: channelsQuery.data.telegramConfigured ? 'var(--color-success-700)' : 'var(--color-warning-800)',
                }}
              >
                {t('scheduleChannelTelegram')}: {channelsQuery.data.telegramConfigured ? t('scheduleConfigured') : t('scheduleNotConfigured')}
              </span>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: channelsQuery.data.emailConfigured ? 'var(--color-success-50)' : 'var(--color-warning-50)',
                  color: channelsQuery.data.emailConfigured ? 'var(--color-success-700)' : 'var(--color-warning-800)',
                }}
              >
                {t('scheduleChannelEmail')}: {channelsQuery.data.emailConfigured ? t('scheduleConfigured') : t('scheduleNotConfigured')}
              </span>
            </div>
          )}

          {canEdit && (
            <Card>
              <form onSubmit={(e) => void handleCreateSchedule(e)} style={{ display: 'grid', gap: 'var(--space-3)' }}>
                <strong style={{ fontSize: 'var(--text-sm)' }}>{t('scheduleAdd')}</strong>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 'var(--space-2)' }}>
                  <Select
                    size="sm"
                    value={schedCode}
                    onChange={setSchedCode}
                    options={(catalogQuery.data ?? []).map((r) => ({ value: r.code, label: r.title[locale] }))}
                  />
                  <Select
                    size="sm"
                    value={schedCron}
                    onChange={setSchedCron}
                    options={[
                      { value: 'WEEKLY_MON_08', label: t('scheduleCron.WEEKLY_MON_08') },
                      { value: 'MONTHLY_1_08', label: t('scheduleCron.MONTHLY_1_08') },
                      { value: 'DAILY_08', label: t('scheduleCron.DAILY_08') },
                    ]}
                  />
                  <Select
                    size="sm"
                    value={schedPeriod}
                    onChange={setSchedPeriod}
                    options={[
                      { value: 'PREV_WEEK', label: t('schedulePeriod.PREV_WEEK') },
                      { value: 'PREV_MONTH', label: t('schedulePeriod.PREV_MONTH') },
                      { value: 'PREV_DAY', label: t('schedulePeriod.PREV_DAY') },
                    ]}
                  />
                  <Select
                    size="sm"
                    value={schedFormat}
                    onChange={(v) => setSchedFormat(v as 'PDF' | 'XLSX')}
                    options={[
                      { value: 'XLSX', label: 'Excel (.xlsx)' },
                      { value: 'PDF', label: 'PDF' },
                    ]}
                  />
                  <Select
                    size="sm"
                    value={schedChannel}
                    onChange={(v) => setSchedChannel(v as 'TELEGRAM' | 'EMAIL')}
                    options={[
                      { value: 'TELEGRAM', label: t('scheduleChannelTelegram') },
                      { value: 'EMAIL', label: t('scheduleChannelEmail') },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    required
                    value={schedName}
                    onChange={(e) => setSchedName(e.target.value)}
                    placeholder={t('scheduleRecipientName')}
                    aria-label={t('scheduleRecipientName')}
                    style={{
                      flex: '1 1 180px',
                      minHeight: 40,
                      padding: '0 10px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg-input)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                  <input
                    type="text"
                    required
                    value={schedAddress}
                    onChange={(e) => setSchedAddress(e.target.value)}
                    placeholder={t('scheduleRecipientAddress')}
                    aria-label={t('scheduleRecipientAddress')}
                    style={{
                      flex: '1 1 220px',
                      minHeight: 40,
                      padding: '0 10px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg-input)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                  <Button type="submit" loading={schedBusy}>
                    {t('scheduleAdd')}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <Card>
            {schedulesQuery.isError ? (
              <LoadError error={schedulesQuery.error} onRetry={() => void schedulesQuery.refetch()} />
            ) : schedulesQuery.isPending ? (
              <Skeleton height={120} />
            ) : !schedulesQuery.data?.length ? (
              <EmptyState title={t('scheduleEmpty')} description={t('schedulesSoonDesc')} />
            ) : (
              <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
                {schedulesQuery.data.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 'var(--space-3)',
                      padding: 'var(--space-3) var(--space-4)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <div style={{ display: 'grid', gap: 4 }}>
                      <strong>{s.reportCode} · {s.format}</strong>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                        {t(`scheduleCron.${s.cronRule}`)} · {t(`schedulePeriod.${s.periodRule}`)} · {t('scheduleNextRun')}: {formatAsOfTimestamp(s.nextRunAt)}
                      </div>
                      {s.lastError && (
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error-700)' }}>
                          {s.lastError}
                        </div>
                      )}
                    </div>
                    {canEdit && (
                      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <Button size="sm" variant="outline" onClick={() => void handleRunScheduleNow(s.id)}>
                          {t('scheduleRunNow')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleToggleSchedule(s.id, s.isActive)}>
                          {s.isActive ? t('schedulePause') : t('scheduleResume')}
                        </Button>
                        <Button size="sm" variant="danger-outline" onClick={() => void handleDeleteSchedule(s.id)}>
                          {t('scheduleDelete')}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
