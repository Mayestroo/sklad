'use client';

import { useParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { ArrowLeft, Ban, CheckCircle2, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonStyle } from '@/components/ui/Button';
import { LoadError } from '@/components/ui/LoadError';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmContext';
import { toast } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { errorMessage, formatCurrency, formatDate, formatDateTime, getLocalizedName } from '@/lib/utils';
import type { SalesExpense } from '@shared/types';

export default function SalesExpenseDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const t = useTranslations('rd.salesExpenses');
  const td = useTranslations('rd.doc');
  const locale = useLocale() as 'uz' | 'ru';
  const router = useRouter();
  const { token, company, hasPermission } = useAuth();
  const confirm = useConfirm();

  const query = useApiQuery<SalesExpense>(`/sales/expenses/${id}`, { enabled: Boolean(id) });
  const expense = query.data;
  const canEdit = hasPermission('sales:edit');
  const canDelete = hasPermission('sales:delete');

  const runAction = async (path: string, successMsg: string, method: 'POST' | 'DELETE' = 'POST') => {
    if (!token || !company || !id) return;
    try {
      await apiFetch(`/sales/expenses/${id}${path}`, { method, token, tenantId: company.id, locale });
      toast.success(successMsg);
      if (method === 'DELETE') {
        router.push('/sales/expenses');
      } else {
        void query.refetch();
      }
    } catch (err) {
      toast.error(errorMessage(err) || t('actionError'));
    }
  };

  if (query.isError) {
    return <LoadError error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }
  if (!expense) {
    return <div className="rd-page" style={{ color: 'var(--color-text-secondary)' }}>…</div>;
  }

  const total = Number(expense.amount) + Number(expense.vatAmount || 0);
  const statusBadge =
    expense.status === 'DRAFT' ? (
      <Badge variant="warning">{td('draft')}</Badge>
    ) : expense.status === 'POSTED' ? (
      <Badge variant="success">{td('posted')}</Badge>
    ) : (
      <Badge variant="error">{td('cancelled')}</Badge>
    );

  return (
    <div className="rd-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <Link href="/sales/expenses" style={buttonStyle('ghost')}>
            <ArrowLeft size={16} aria-hidden /> {t('backToList')}
          </Link>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', margin: 0 }}>{expense.docNumber}</h1>
              {statusBadge}
            </div>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
              {t(`type_${expense.expenseType}`)} · {formatDate(expense.docDate)}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {canEdit && expense.status === 'DRAFT' && (
            <Button
              onClick={async () => {
                const ok = await confirm({
                  title: t('postTitle'),
                  description: t('postConfirm', { number: expense.docNumber }),
                  variant: 'info',
                  confirmText: t('postAction'),
                  cancelText: t('cancel'),
                });
                if (ok) void runAction('/post', t('postedSuccess'));
              }}
            >
              <CheckCircle2 size={16} aria-hidden /> {t('postAction')}
            </Button>
          )}
          {canEdit && expense.status === 'POSTED' && (
            <Button
              variant="secondary"
              onClick={async () => {
                const ok = await confirm({
                  title: t('cancelTitle'),
                  description: t('cancelConfirm', { number: expense.docNumber }),
                  variant: 'warning',
                  confirmText: t('cancelAction'),
                  cancelText: t('cancel'),
                });
                if (ok) void runAction('/cancel', t('cancelledSuccess'));
              }}
            >
              <Ban size={16} aria-hidden /> {t('cancelAction')}
            </Button>
          )}
          {canDelete && expense.status !== 'POSTED' && (
            <Button
              variant="danger-ghost"
              onClick={async () => {
                const ok = await confirm({
                  title: t('deleteTitle'),
                  description: t('deleteConfirm', { number: expense.docNumber }),
                  variant: 'danger',
                  confirmText: t('deleteAction'),
                  cancelText: t('cancel'),
                });
                if (ok) void runAction('', t('deletedSuccess'), 'DELETE');
              }}
            >
              <Trash2 size={16} aria-hidden /> {t('deleteAction')}
            </Button>
          )}
        </div>
      </div>

      <Card style={{ padding: 'var(--space-6)' }}>
        <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)', margin: 0 }}>
          <div>
            <dt className="rd-sub">{t('totalLabel')}</dt>
            <dd style={{ fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)', margin: 0 }} className="tabular-nums">
              {formatCurrency(total, locale, expense.currency)}
            </dd>
          </div>
          <div>
            <dt className="rd-sub">{t('amountLabel')}</dt>
            <dd style={{ fontWeight: 600, margin: 0 }} className="tabular-nums">
              {formatCurrency(Number(expense.amount), locale, expense.currency)}
            </dd>
          </div>
          <div>
            <dt className="rd-sub">{t('vatLabel')}</dt>
            <dd style={{ fontWeight: 600, margin: 0 }} className="tabular-nums">
              {formatCurrency(Number(expense.vatAmount || 0), locale, expense.currency)} ({Number(expense.vatRate || 0)}%)
            </dd>
          </div>
          <div>
            <dt className="rd-sub">{t('counterpartyLabel')}</dt>
            <dd style={{ fontWeight: 600, margin: 0 }}>{expense.counterparty?.name || '—'}</dd>
          </div>
          <div>
            <dt className="rd-sub">{t('invoiceLabel')}</dt>
            <dd style={{ fontWeight: 600, margin: 0 }}>
              {expense.invoice ? (
                <Link href={`/sales/${expense.invoice.id}`} style={{ color: 'var(--color-primary-600)' }}>
                  {expense.invoice.invoiceNumber}
                </Link>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt className="rd-sub">{t('cashAccountLabel')}</dt>
            <dd style={{ fontWeight: 600, margin: 0 }}>
              {expense.isPaid && expense.cashAccount
                ? `${getLocalizedName(expense.cashAccount.name, locale)} (${expense.cashAccount.currency})`
                : t('unpaidBadge')}
            </dd>
          </div>
          {expense.currency === 'USD' && (
            <div>
              <dt className="rd-sub">{t('rateLabel')}</dt>
              <dd style={{ fontWeight: 600, margin: 0 }} className="tabular-nums">1 USD = {Number(expense.exchangeRate)} UZS</dd>
            </div>
          )}
          {expense.postedAt && (
            <div>
              <dt className="rd-sub">{td('postedAt')}</dt>
              <dd style={{ fontWeight: 600, margin: 0 }}>{formatDateTime(expense.postedAt)}</dd>
            </div>
          )}
        </dl>
        {expense.comment && (
          <div style={{ marginTop: 'var(--space-5)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-border-light)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {expense.comment}
          </div>
        )}
      </Card>
    </div>
  );
}
