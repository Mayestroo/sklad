'use client';

import { useState } from 'react';
import { useApiQuery, useInvalidateApi } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { formatDate, errorMessage } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { Plus, Bell, Calendar, Megaphone } from 'lucide-react';
import { toast } from '@/context/ToastContext';

interface SystemAnnouncement {
  id: string;
  title: { uz: string; ru: string };
  message: { uz: string; ru: string };
  isActive: boolean;
  createdAt: string;
}

export default function SuperAdminAnnouncementsPage() {
  const tr = useTranslations('screens.adminAnnouncementsPage');
  const locale = useLocale() as 'uz' | 'ru';
  const { token } = useAuth();

  const invalidateApi = useInvalidateApi();
  const announcementsQuery = useApiQuery<SystemAnnouncement[]>('/super-admin/announcements', { scope: 'platform' });
  const announcements = announcementsQuery.data ?? [];

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [titleUz, setTitleUz] = useState('');
  const [titleRu, setTitleRu] = useState('');
  const [msgUz, setMsgUz] = useState('');
  const [msgRu, setMsgRu] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);
  const ta = useTranslations('rd.announcements');


  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmitLoading(true);
    try {
      await apiFetch('/super-admin/announcements', {
        token,
        locale,
        method: 'POST',
        body: JSON.stringify({
          title: { uz: titleUz, ru: titleRu || titleUz },
          message: { uz: msgUz, ru: msgRu || msgUz },
        }),
      });

      toast.success(tr('elonChopEtildi'));
      setModalOpen(false);
      setTitleUz('');
      setTitleRu('');
      setMsgUz('');
      setMsgRu('');
      void invalidateApi('/super-admin/announcements');
    } catch (err) {
      toast.error(errorMessage(err) || (tr('elonniChopEtibBolmadi')));
    } finally {
      setSubmitLoading(false);
    }
  };

  const fieldStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    backgroundColor: 'var(--color-bg-input)',
    border: '1px solid var(--color-border)',
    borderRadius: 'var(--radius-md)',
    color: 'var(--color-text-primary)',
    fontSize: 'var(--text-sm)',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
    resize: 'vertical',
  };
  const labelStyle: React.CSSProperties = { display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', color: 'var(--color-text-secondary)', marginBottom: 4 };
  const newButton = (
    <Button onClick={() => setModalOpen(true)} variant="primary">
      <Plus size={16} aria-hidden /> {tr('yangiElon')}
    </Button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div style={{ marginBottom: 'calc(-1 * var(--space-5))' }}>
        <PageHeader
          showBreadcrumbs={false}
          title={tr('elonlar')}
          subtitle={tr('barchaKorxonalarFoydalanuvchilariKoradig')}
          actions={newButton}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {announcementsQuery.isError ? (
          <Card>
            <LoadError error={announcementsQuery.error} onRetry={() => void announcementsQuery.refetch()} retrying={announcementsQuery.isFetching} />
          </Card>
        ) : announcementsQuery.isPending ? (
          <Card><SkeletonRows rows={3} columns={2} /></Card>
        ) : announcements.length === 0 ? (
          <Card>
            <EmptyState icon={Bell} title={tr('hozirchaElonlarYoq')} description={tr('elonYozingUBarchaKorxonalar')} action={newButton} />
          </Card>
        ) : (
          announcements.map((item) => {
            const title = typeof item.title === 'string' ? item.title : item.title?.[locale] || item.title?.uz;
            const message = typeof item.message === 'string' ? item.message : item.message?.[locale] || item.message?.uz;
            return (
              <Card key={item.id} style={{ padding: 'var(--space-5)' }}>
                <article style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)' }}>
                  <div aria-hidden style={{ width: 40, height: 40, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Bell size={20} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      <h2 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)' }}>{title}</h2>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                        <Badge variant={item.isActive ? 'success' : 'neutral'}>{item.isActive ? ta('active') : ta('hidden')}</Badge>
                        <Calendar size={13} aria-hidden /> {formatDate(item.createdAt, locale)}
                      </span>
                    </div>
                    <p style={{ margin: '8px 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{message}</p>
                    {typeof item.title !== 'string' && (
                      <details style={{ marginTop: 8 }}>
                        <summary className="rd-linkbtn" style={{ paddingLeft: 0, display: 'inline' }}>{locale === 'ru' ? ta('showUz') : ta('showRu')}</summary>
                        <div className="ann-preview" style={{ marginTop: 6 }}>
                          <strong>{item.title?.[locale === 'ru' ? 'uz' : 'ru'] || '—'}</strong>
                          <span style={{ whiteSpace: 'pre-wrap', color: 'var(--color-text-secondary)' }}>{item.message?.[locale === 'ru' ? 'uz' : 'ru'] || '—'}</span>
                        </div>
                      </details>
                    )}
                  </div>
                </article>
              </Card>
            );
          })
        )}
      </div>

      <Modal onSubmitShortcut={() => (document.getElementById('sa-announcement') as HTMLFormElement | null)?.requestSubmit()} icon={<Megaphone size={20} />}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={tr('yangiElon')}
        size="lg"
        footer={
          <>
            <Button data-dialog-cancel variant="outline" onClick={() => setModalOpen(false)}>{tr('bekorQilish')}</Button>
            <Button variant="primary" type="submit" form="sa-announcement" loading={submitLoading} loadingText={tr('elonQilinmoqda')}>
              {tr('hammagaElonQilish')}
            </Button>
          </>
        }
      >
        <form id="sa-announcement" onSubmit={handleCreateAnnouncement} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Input autoFocus required label={tr('sarlavhaOzbekcha')} value={titleUz} onChange={(e) => setTitleUz(e.target.value)} />
          <Input label={tr('sarlavhaRuscha')} value={titleRu} onChange={(e) => setTitleRu(e.target.value)} />
          <div>
            <label htmlFor="sa-ann-msg-uz" style={labelStyle}>{tr('matnOzbekcha')}</label>
            <textarea id="sa-ann-msg-uz" required rows={3} value={msgUz} onChange={(e) => setMsgUz(e.target.value)} style={fieldStyle} />
          </div>
          <div>
            <label htmlFor="sa-ann-msg-ru" style={labelStyle}>{tr('matnRuscha')}</label>
            <textarea id="sa-ann-msg-ru" rows={3} value={msgRu} onChange={(e) => setMsgRu(e.target.value)} style={fieldStyle} />
          </div>
          <section aria-label={ta('preview')} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <h3 style={{ margin: 0, fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{ta('preview')}</h3>
            {(['uz', 'ru'] as const).map((lang) => {
              const t = lang === 'uz' ? titleUz : titleRu || titleUz;
              const m = lang === 'uz' ? msgUz : msgRu || msgUz;
              const fallback = lang === 'ru' && (!titleRu.trim() || !msgRu.trim()) && (titleUz.trim() || msgUz.trim());
              return (
                <div key={lang} className="ann-preview">
                  <span className="rd-sub">{lang === 'uz' ? ta('seenUz') : ta('seenRu')}</span>
                  <strong>{t || '—'}</strong>
                  <span style={{ whiteSpace: 'pre-wrap', color: 'var(--color-text-secondary)' }}>{m || '—'}</span>
                  {fallback && <span role="status" style={{ color: 'var(--color-warning-700)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)' }}>{ta('ruFallback')}</span>}
                </div>
              );
            })}
          </section>
        </form>
      </Modal>
    </div>
  );
}
