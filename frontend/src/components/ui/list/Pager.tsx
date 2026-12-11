'use client';

/**
 * Previous / next page controls under a server-paged list, with the rows
 * shown out of the total ("51–100 / 312").
 */
import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { pageInfo } from '@/lib/paged-list';

export function Pager({
  total,
  page,
  limit,
  shown,
  onPage,
  loading = false,
}: {
  total: number;
  page: number;
  limit: number;
  /** Rows on the current page. */
  shown: number;
  onPage: (page: number) => void;
  /** A page is loading: the controls wait for it. */
  loading?: boolean;
}) {
  const t = useTranslations('rd.table');
  const info = pageInfo(total, page, limit, shown);
  if (!info.hasPrev && !info.hasNext) return null;

  return (
    <nav
      aria-label={t('pager')}
      style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-4)', borderTop: '1px solid var(--color-border-light)' }}
    >
      <span aria-live="polite" className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
        {t('pagerRange', { from: info.from, to: info.to, total })}
      </span>
      <Button variant="secondary" size="sm" onClick={() => onPage(page - 1)} disabled={!info.hasPrev || loading} aria-label={t('pagerPrev')}>
        <ChevronLeft size={16} aria-hidden />
      </Button>
      <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)' }}>
        {t('pagerPage', { page, pageCount: info.pageCount })}
      </span>
      <Button variant="secondary" size="sm" onClick={() => onPage(page + 1)} disabled={!info.hasNext || loading} aria-label={t('pagerNext')}>
        <ChevronRight size={16} aria-hidden />
      </Button>
    </nav>
  );
}
