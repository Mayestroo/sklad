'use client';

import { use, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Lock, ShieldCheck } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import { formatDotDate } from '@/lib/reports-client';
import { Button } from '@/components/ui/Button';
import { ReportView } from '@/components/reports/ReportView';
import type { ReportResult } from '@shared/types';

type PublicSharePayload =
  | { requiresPassword: true }
  | {
      requiresPassword: false;
      expiresAt: string;
      summaryText: string;
      preparerNote: string | null;
      submittedAt: string;
      report: ReportResult;
    };

export default function PublicSharedReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const t = useTranslations('reports');
  const locale = (useLocale() === 'ru' ? 'ru' : 'uz') as 'uz' | 'ru';

  const [state, setState] = useState<'loading' | 'password' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<Extract<PublicSharePayload, { requiresPassword: false }> | null>(null);
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/public/share/reports/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(t('public.invalidLink'));
        return (await res.json()) as PublicSharePayload;
      })
      .then((payload) => {
        if (!active) return;
        if (payload.requiresPassword) {
          setState('password');
        } else {
          setData(payload);
          setState('ready');
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : t('public.invalidLink'));
        setState('error');
      });
    return () => {
      active = false;
    };
  }, [token, t]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await fetch(
        `${API_BASE_URL}/public/share/reports/${encodeURIComponent(token)}/unlock`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || t('public.invalidLink'));
      }
      const payload = (await res.json()) as PublicSharePayload;
      if (!payload.requiresPassword) {
        setData(payload);
        setState('ready');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('public.invalidLink'));
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        background: 'var(--color-bg-primary)',
        padding: 'var(--space-4)',
      }}
    >
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'grid', gap: 'var(--space-4)' }}>
        {state === 'loading' && (
          <div style={{ textAlign: 'center', padding: 'var(--space-8)', color: 'var(--color-text-secondary)' }}>
            ...
          </div>
        )}

        {state === 'error' && (
          <div
            role="alert"
            style={{
              padding: 'var(--space-6)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-error-200)',
              background: 'var(--color-error-50)',
              color: 'var(--color-error-700)',
              textAlign: 'center',
            }}
          >
            {errorMsg || t('public.invalidLink')}
          </div>
        )}

        {state === 'password' && (
          <form
            onSubmit={(e) => void handleUnlock(e)}
            style={{
              maxWidth: 420,
              margin: 'var(--space-8) auto',
              width: '100%',
              padding: 'var(--space-6)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              background: 'var(--color-surface)',
              display: 'grid',
              gap: 'var(--space-3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <Lock size={18} aria-hidden />
              <h1 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>{t('public.passwordTitle')}</h1>
            </div>
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              {t('public.passwordPrompt')}
            </p>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('public.passwordPlaceholder')}
              required
              style={{
                minHeight: 44,
                padding: '0 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg-input)',
                color: 'var(--color-text-primary)',
              }}
            />
            {errorMsg && (
              <div style={{ color: 'var(--color-error-700)', fontSize: 'var(--text-xs)' }}>
                {errorMsg}
              </div>
            )}
            <Button type="submit" style={{ minHeight: 44 }}>
              {t('public.unlock')}
            </Button>
          </form>
        )}

        {state === 'ready' && data && (
          <>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-secondary)',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} aria-hidden /> {t('public.readOnlyBadge')}
              </span>
              <span>
                {t('public.expiresAt')}: {formatDotDate(data.expiresAt)}
              </span>
            </div>
            <ReportView
              report={{ ...data.report, summaryText: data.summaryText }}
              locale={data.report.meta.locale || locale}
              preparerNote={data.preparerNote}
              interactiveLinks={false}
              publicDocumentMode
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
          </>
        )}
      </div>
    </main>
  );
}
