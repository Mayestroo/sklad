'use client';

import { use, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import {
  Archive,
  ArrowLeft,
  Download,
  Eye,
  Link2,
  Printer,
  X,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { API_BASE_URL, apiFetch } from '@/lib/api';
import { apiQueryKey } from '@/lib/query/useApiQuery';
import {
  exportReportFile,
  REPORT_PERIOD_PRESETS,
  resolveReportPeriodPreset,
  triggerBlobDownload,
  type ReportPeriodPreset,
} from '@/lib/reports-client';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button, buttonStyle } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LoadError } from '@/components/ui/LoadError';
import { Skeleton } from '@/components/ui/Skeleton';
import { Select } from '@/components/ui/Select';
import { ReportView } from '@/components/reports/ReportView';
import type {
  ReportArchiveDetail,
  ReportCurrencyMode,
  ReportResult,
  ReportShareLinkInfo,
} from '@shared/types';

export default function ReportDetailPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const t = useTranslations('reports');
  const locale = (useLocale() === 'ru' ? 'ru' : 'uz') as 'uz' | 'ru';
  const { token, company, hasPermission } = useAuth();
  const toast = useToast();

  const defaultPreset =
    code === 'executive-weekly' ? 'this_week' : 'this_month';
  const [preset, setPreset] = useState<ReportPeriodPreset>(defaultPreset);
  const initialRange = resolveReportPeriodPreset(defaultPreset);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [currencyMode, setCurrencyMode] =
    useState<ReportCurrencyMode>('ALL_SEPARATED');
  const [preparerNote, setPreparerNote] = useState('');
  const [submittedTo, setSubmittedTo] = useState('');
  const [busyExport, setBusyExport] = useState(false);
  const [busySubmit, setBusySubmit] = useState(false);
  const [busyPreview, setBusyPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);

  const canCreate = hasPermission('reports:create');

  const reportQuery = useQuery<ReportResult, Error>({
    queryKey: apiQueryKey(
      company?.id,
      `/reports/${code}/run?from=${from}&to=${to}&currencyMode=${currencyMode}&locale=${locale}`,
      locale,
    ),
    queryFn: ({ signal }) =>
      apiFetch<ReportResult>(`/reports/${code}/run`, {
        method: 'POST',
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
        signal,
        body: JSON.stringify({ from, to, currencyMode, locale }),
      }),
    enabled: Boolean(token && company?.id),
    placeholderData: keepPreviousData,
  });

  function applyPreset(next: Exclude<ReportPeriodPreset, 'custom'>) {
    setPreset(next);
    const r = resolveReportPeriodPreset(next);
    setFrom(r.from);
    setTo(r.to);
  }

  async function handleExport(format: 'XLSX' | 'CSV' | 'PDF') {
    setBusyExport(true);
    try {
      const res = await exportReportFile({
        code,
        format,
        body: {
          from,
          to,
          currencyMode,
          locale,
          preparerNote: preparerNote.trim() || undefined,
        },
        token: token ?? undefined,
        tenantId: company?.id,
        locale,
      });
      if (res.mode === 'sync') {
        triggerBlobDownload(res.blob, res.fileName);
      } else {
        toast.success(`${res.job.status}: ${res.job.id}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyExport(false);
    }
  }

  async function handlePreview() {
    setBusyPreview(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept-Language': locale,
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (company?.id) headers['X-Tenant-Id'] = company.id;
      const res = await fetch(`${API_BASE_URL}/reports/${code}/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from,
          to,
          currencyMode,
          locale,
          preparerNote: preparerNote.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error(`Preview failed: ${res.status}`);
      setPreviewHtml(await res.text());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyPreview(false);
    }
  }

  async function handleSubmit() {
    setBusySubmit(true);
    try {
      const archived = await apiFetch<ReportArchiveDetail>(
        `/reports/${code}/submit`,
        {
          method: 'POST',
          token: token ?? undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify({
            from,
            to,
            currencyMode,
            locale,
            preparerNote: preparerNote.trim() || undefined,
            submittedTo: submittedTo.trim() || undefined,
          }),
        },
      );
      toast.success(t('submittedOk'));

      const share = await apiFetch<ReportShareLinkInfo>(
        `/reports/archive/${archived.id}/share-links`,
        {
          method: 'POST',
          token: token ?? undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify({ expiresInDays: 7 }),
        },
      );
      const url = `${window.location.origin}/${locale}${share.urlPath}`;
      setLastShareUrl(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySubmit(false);
    }
  }

  return (
    <div className="rd-page">
      <div className="no-print" style={{ marginBottom: 'var(--space-2)' }}>
        <Link
          href="/reports"
          style={{ ...buttonStyle('ghost', 'sm'), textDecoration: 'none' }}
        >
          <ArrowLeft size={16} aria-hidden /> {t('backToCenter')}
        </Link>
      </div>

      <PageHeader
        title={reportQuery.data?.meta.title[locale] ?? t('title')}
        subtitle={reportQuery.data?.meta.question[locale]}
        actions={
          <div className="no-print" style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              loading={busyExport}
              onClick={() => void handleExport('XLSX')}
              style={{ minHeight: 44 }}
            >
              <Download size={16} aria-hidden /> {t('downloadExcel')}
            </Button>
            <Button
              variant="outline"
              loading={busyExport}
              onClick={() => void handleExport('PDF')}
              style={{ minHeight: 44 }}
            >
              <Download size={16} aria-hidden /> {t('downloadPdf')}
            </Button>
            <Button
              variant="outline"
              loading={busyExport}
              onClick={() => void handleExport('CSV')}
              style={{ minHeight: 44 }}
            >
              <Download size={16} aria-hidden /> {t('downloadCsv')}
            </Button>
            <Button
              variant="outline"
              loading={busyPreview}
              onClick={() => void handlePreview()}
              style={{ minHeight: 44 }}
            >
              <Eye size={16} aria-hidden /> {t('preview')}
            </Button>
            <Button
              variant="outline"
              onClick={() => window.print()}
              style={{ minHeight: 44 }}
            >
              <Printer size={16} aria-hidden /> {t('print')}
            </Button>
          </div>
        }
      />

      {/* Filters bar */}
      <div className="no-print">
      <Card>
        <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
            {REPORT_PERIOD_PRESETS.map((p) => (
              <Button
                key={p}
                size="sm"
                variant={preset === p ? 'primary' : 'outline'}
                onClick={() => applyPreset(p as Exclude<ReportPeriodPreset, 'custom'>)}
                style={{ minHeight: 40 }}
              >
                {t(`periodPresets.${p}`)}
              </Button>
            ))}
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setPreset('custom');
                setFrom(e.target.value);
              }}
              aria-label="from"
              style={{
                minHeight: 40,
                padding: '0 8px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg-input)',
                color: 'var(--color-text-primary)',
              }}
            />
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setPreset('custom');
                setTo(e.target.value);
              }}
              aria-label="to"
              style={{
                minHeight: 40,
                padding: '0 8px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg-input)',
                color: 'var(--color-text-primary)',
              }}
            />
            <div style={{ minWidth: 210 }}>
              <Select
                size="sm"
                value={currencyMode}
                onChange={(val) => setCurrencyMode(val as ReportCurrencyMode)}
                options={[
                  { value: 'ALL_SEPARATED', label: t('currencyModes.ALL_SEPARATED') },
                  { value: 'UZS', label: t('currencyModes.UZS') },
                  { value: 'USD', label: t('currencyModes.USD') },
                ]}
              />
            </div>
          </div>

          {canCreate && (
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                value={preparerNote}
                onChange={(e) => setPreparerNote(e.target.value)}
                placeholder={t('preparerNotePlaceholder')}
                aria-label={t('preparerNoteLabel')}
                style={{
                  flex: '1 1 260px',
                  minHeight: 42,
                  padding: '0 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-bg-input)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <input
                type="text"
                value={submittedTo}
                onChange={(e) => setSubmittedTo(e.target.value)}
                placeholder={t('submittedToPlaceholder')}
                aria-label={t('submittedToLabel')}
                style={{
                  flex: '0 1 200px',
                  minHeight: 42,
                  padding: '0 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-bg-input)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <Button
                loading={busySubmit}
                onClick={() => void handleSubmit()}
                style={{ minHeight: 44 }}
              >
                <Archive size={16} aria-hidden /> {t('submit')}
              </Button>
            </div>
          )}

          {lastShareUrl && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 'var(--space-2)',
                flexWrap: 'wrap',
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--color-success-50)',
                color: 'var(--color-success-700)',
                fontSize: 'var(--text-xs)',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, wordBreak: 'break-all' }}>
                <Link2 size={14} aria-hidden /> {lastShareUrl}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(lastShareUrl);
                  toast.success(t('copied'));
                }}
              >
                {t('copyLink')}
              </Button>
            </div>
          )}
        </div>
      </Card>
      </div>

      {/* Main Report Document */}
      {reportQuery.isError ? (
        <LoadError error={reportQuery.error} onRetry={() => void reportQuery.refetch()} />
      ) : reportQuery.isPending || !reportQuery.data ? (
        <Card>
          <Skeleton height={28} width="60%" />
          <Skeleton height={160} style={{ marginTop: 'var(--space-4)' }} />
        </Card>
      ) : (
        <ReportView
          report={reportQuery.data}
          locale={locale}
          preparerNote={preparerNote.trim() || null}
          labels={{
            asOf: t('asOf'),
            summaryTitle: t('summaryTitle'),
            emptyData: t('emptyData'),
            total: t('total'),
            attentionTitle: t('attentionTitle'),
            preparedBy: t('preparedBy'),
            approvedBy: t('approvedBy'),
            poweredBy: t('poweredBy'),
            preparerNoteLabel: t('preparerNoteLabel'),
          }}
        />
      )}

      {previewHtml && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('preview')}
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            flexDirection: 'column',
            padding: 'var(--space-4)',
          }}
        >
          <div
            style={{
              background: 'var(--color-surface)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              overflow: 'hidden',
              maxWidth: 960,
              width: '100%',
              margin: '0 auto',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: 'var(--space-3) var(--space-4)',
                borderBottom: '1px solid var(--color-border)',
              }}
            >
              <strong>{t('preview')}</strong>
              <Button variant="ghost" size="sm" onClick={() => setPreviewHtml(null)}>
                <X size={16} aria-hidden /> {t('closePreview')}
              </Button>
            </div>
            <iframe
              title={t('preview')}
              sandbox=""
              srcDoc={previewHtml}
              style={{ flex: 1, width: '100%', border: 'none', background: '#ffffff' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
