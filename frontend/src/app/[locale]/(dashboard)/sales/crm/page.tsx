'use client';

import { MoneyInput } from '@/components/ui/MoneyInput';
import { useState, FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { formatCurrency, formatPriceOrUnset, errorMessage, CURRENCY_OPTIONS } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ActionsMenu } from '@/components/production/ActionsMenu';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { Plus, Building2, ArrowRight, Handshake } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/context/ToastContext';
import { useConfirm } from '@/context/ConfirmContext';
import { Counterparty } from '@shared/types';

interface Deal {
  id: string;
  title: string;
  stage: string;
  amount: number | string;
  /** null on legacy deals saved before the currency column (shown as "not chosen"). */
  currency: string | null;
  counterpartyId: string;
  counterparty?: { name: string } | null;
}

/** Pipeline stages; the stripe colour only decorates the named column. */
const STAGES: { slug: string; stripe: string }[] = [
  { slug: 'LEAD', stripe: 'var(--color-primary-300)' },
  { slug: 'QUALIFICATION', stripe: 'var(--color-primary-400)' },
  { slug: 'PROPOSAL', stripe: 'var(--color-primary-500)' },
  { slug: 'NEGOTIATION', stripe: 'var(--color-primary-600)' },
  { slug: 'WON', stripe: 'var(--color-success-600)' },
  { slug: 'LOST', stripe: 'var(--color-error-600)' },
];

interface DealForm {
  title: string;
  counterpartyId: string;
  amount: number;
  currency: string;
  stage: string;
}
/** Won and lost deals share one column at the end of the board. */
const CLOSED = { slug: 'CLOSED', stripe: 'var(--color-border)' };
const FORWARD: Record<string, string> = { LEAD: 'QUALIFICATION', QUALIFICATION: 'PROPOSAL', PROPOSAL: 'NEGOTIATION', NEGOTIATION: 'WON' };
const nextStage = (stage: string): string | undefined => FORWARD[stage];

const EMPTY_FORM: DealForm = { title: '', counterpartyId: '', amount: 0, currency: '', stage: 'LEAD' };

export default function CrmKanbanPage() {
  const tr = useTranslations('screens.salesCrmPage');
  const locale = useLocale() as 'uz' | 'ru';
  const tIn = useTranslations('rd.inline');
  const tcrm = useTranslations('rd.crm');
  const { token, company } = useAuth();
  const confirm = useConfirm();

  const kanbanQuery = useApiQuery<Record<string, Deal[]>>('/sales/deals/kanban');
  const counterpartiesQuery = useApiQuery<Counterparty[]>('/sales/counterparties');
  const pageQueries = [kanbanQuery, counterpartiesQuery];
  const kanbanData = kanbanQuery.data ?? {};
  const counterparties = counterpartiesQuery.data ?? [];
  const loading = pageQueries.some((q) => q.isPending);
  const failedQuery = pageQueries.find((q) => q.isError);

  // null = closed; editingId null + open = new deal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DealForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<{ counterpartyId?: string; currency?: string }>({});
  const [saving, setSaving] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  const fetchData = () => pageQueries.forEach((q) => void q.refetch());
  const stageName = (slug: string) => {
    const s = STAGES.find((x) => x.slug === slug);
    return s ? tr(`stage.${s.slug}`) : slug;
  };

  const openNew = () => {
    setEditingId(null);
    // No client is pre-selected: a deal on the wrong client is worse than one more click.
    setForm(EMPTY_FORM);
    setErrors({});
    setFormOpen(true);
  };
  const openEdit = (deal: Deal) => {
    setEditingId(deal.id);
    setForm({ title: deal.title || '', counterpartyId: deal.counterpartyId || '', amount: Number(deal.amount) || 0, currency: deal.currency ?? '', stage: deal.stage || 'LEAD' });
    setErrors({});
    setFormOpen(true);
  };

  const handleSave = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!token || !company || saving) return;
    const nextErrors: typeof errors = {};
    if (!form.counterpartyId) nextErrors.counterpartyId = tr('mijozniTanlang');
    if (form.amount > 0 && !form.currency) nextErrors.currency = tr('valyutaniTanlang');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !form.title.trim()) return;
    setSaving(true);
    try {
      const body = JSON.stringify({
        title: form.title.trim(),
        counterpartyId: form.counterpartyId,
        amount: Number(form.amount),
        ...(form.currency ? { currency: form.currency } : {}),
        stage: form.stage,
      });
      if (editingId) {
        await apiFetch<Deal>(`/sales/deals/${editingId}`, { method: 'PATCH', token, tenantId: company.id, locale, body });
        toast.success(tr('bitimSaqlandi'));
      } else {
        await apiFetch<Deal>('/sales/deals', { method: 'POST', token, tenantId: company.id, locale, body });
        toast.success(tr('bitimYaratildi'));
      }
      setFormOpen(false);
      fetchData();
    } catch (err) {
      toast.error(errorMessage(err) || (tr('bitimniSaqlabBolmadi')));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDeal = async (deal: Deal) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tr('bitimOchirilsinmi'),
      description: tr('bitimiButunlayOchiriladi', { title: String(deal.title) }),
      variant: 'danger',
      confirmText: tr('ochirish'),
      cancelText: tr('bekorQilish'),
    });
    if (!ok) return;
    try {
      await apiFetch<unknown>(`/sales/deals/${deal.id}`, { method: 'DELETE', token, tenantId: company.id, locale });
      toast.success(tr('ochirildi', { title: String(deal.title) }));
      fetchData();
    } catch (err) {
      toast.error(errorMessage(err) || (tr('bitimniOchiribBolmadi')));
    }
  };

  const handleMoveStage = async (deal: Deal, newStage: string) => {
    if (!token || !company || newStage === deal.stage) return;
    setMovingId(deal.id);
    try {
      await apiFetch<Deal>(`/sales/deals/${deal.id}/stage`, { method: 'PATCH', token, tenantId: company.id, locale, body: JSON.stringify({ stage: newStage }) });
      toast.success(`«${deal.title}» → ${stageName(newStage)}`);
      fetchData();
    } catch (err) {
      toast.error(errorMessage(err) || (tr('bitimniKochiribBolmadi')));
    } finally {
      setMovingId(null);
    }
  };

  const counterpartyOptions = counterparties.map((c) => ({ value: c.id, label: c.name }));
  const stageOptions = STAGES.map((s) => ({ value: s.slug, label: tr(`stage.${s.slug}`) }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div style={{ marginBottom: 'calc(-1 * var(--space-5))' }}>
        <PageHeader
          title={tr('bitimlar')}
          subtitle={tr('savdoVoronkasiBirinchiAloqadanShartnomag')}
          actions={
            <Button variant="primary" onClick={openNew}>
              <Plus size={16} aria-hidden /> {tr('yangiBitim')}
            </Button>
          }
        />
      </div>

      {failedQuery ? (
        <Card>
          <LoadError error={failedQuery.error} onRetry={() => pageQueries.filter((q) => q.isError).forEach((q) => void q.refetch())} retrying={pageQueries.some((q) => q.isFetching)} />
        </Card>
      ) : loading ? (
        <div role="status" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--space-4)' }}>
          <span className="sr-only">{tr('yuklanmoqda')}</span>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ background: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-3)' }}>
              <Skeleton height={14} width="50%" />
              <Skeleton height={80} style={{ marginTop: 12 }} />
            </div>
          ))}
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label={tr('bitimlarVoronkasi')} className="crm-board">
          {[...STAGES.slice(0, 4), CLOSED].map((stg) => {
            const deals = stg.slug === 'CLOSED' ? [...(kanbanData.WON || []), ...(kanbanData.LOST || [])] : kanbanData[stg.slug] || [];
            // Per currency (ADR 0023); legacy deals without a currency stay apart.
            const totals = new Map<string, number>();
            for (const d of deals) {
              const key = d.currency ?? '';
              totals.set(key, (totals.get(key) ?? 0) + Number(d.amount));
            }
            const columnTotals = [...totals.entries()].filter(([, sum]) => sum !== 0);
            const headingId = `crm-stage-${stg.slug}`;

            return (
              <section key={stg.slug} aria-labelledby={headingId} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', backgroundColor: 'var(--color-bg-tertiary)', padding: 'var(--space-3)', borderRadius: 'var(--radius-lg)', minHeight: 320 }}>
                <div style={{ borderBottom: `3px solid ${stg.stripe}`, paddingBottom: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <h2 id={headingId} style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>{stg.slug === 'CLOSED' ? tcrm('closed') : tr(`stage.${stg.slug}`)}</h2>
                    <Badge variant="neutral">{deals.length}</Badge>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 4, fontWeight: 'var(--font-medium)' }} className="tabular-nums">
                    {columnTotals.length === 0
                      ? '—'
                      : columnTotals.map(([cur, sum]) => (
                          <span key={cur || 'none'} style={{ display: 'block' }}>{cur ? formatCurrency(sum, locale, cur) : formatPriceOrUnset(sum, locale, null)}</span>
                        ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', flex: 1 }}>
                  {deals.length === 0 && (
                    <div style={{ padding: 'var(--space-6) var(--space-2)', textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', border: '1px dashed var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                      {stg.slug === 'LEAD'
                        ? tr('yangiBitimlarYoqYangiBitim')
                        : tr('buBosqichdaBitimYoq')}
                    </div>
                  )}
                  {deals.map((deal) => (
                    <Card key={deal.id} style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxShadow: 'var(--shadow-sm)', opacity: movingId === deal.id ? 0.6 : 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <h3 style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)', wordBreak: 'break-word' }}>{deal.title}</h3>
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Building2 size={12} aria-hidden />
                        <span>{deal.counterparty?.name || '—'}</span>
                      </div>
                      <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)' }} className="tabular-nums">
                        {formatPriceOrUnset(Number(deal.amount), locale, deal.currency)}
                      </div>
                      {(deal.stage === 'WON' || deal.stage === 'LOST') && (
                        <Badge variant={deal.stage === 'WON' ? 'success' : 'error'}>{stageName(deal.stage)}</Badge>
                      )}
                      <div style={{ borderTop: '1px solid var(--color-border-light)', paddingTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {nextStage(deal.stage) && (
                          <button type="button" className="rd-next-btn" disabled={movingId === deal.id} onClick={() => void handleMoveStage(deal, nextStage(deal.stage)!)}>
                            {stageName(nextStage(deal.stage)!)} <ArrowRight size={13} aria-hidden />
                          </button>
                        )}
                        {deal.stage === 'NEGOTIATION' && (
                          <Button size="sm" variant="danger-outline" disabled={movingId === deal.id} onClick={() => void handleMoveStage(deal, 'LOST')}>
                            {stageName('LOST')}
                          </Button>
                        )}
                        <span style={{ marginLeft: 'auto' }}>
                          <ActionsMenu
                            label={tIn('boshqa_amallar')}
                            actions={[
                              ...STAGES.filter((x) => x.slug !== deal.stage).map((x) => ({ label: `→ ${tr(`stage.${x.slug}`)}`, onSelect: () => void handleMoveStage(deal, x.slug) })),
                              { label: tr('tahrirlash'), onSelect: () => openEdit(deal) },
                              { label: tr('ochirish'), onSelect: () => void handleDeleteDeal(deal), danger: true },
                            ]}
                          />
                        </span>
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal icon={<Handshake size={20} />}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? (tr('bitimniTahrirlash')) : tr('yangiBitim')}
        onSubmitShortcut={() => void handleSave()}
        footer={
          <>
            <Button data-dialog-cancel type="button" variant="outline" onClick={() => setFormOpen(false)}>{tr('bekorQilish')}</Button>
            <Button type="submit" form="crm-deal-form" variant="primary" loading={saving} loadingText={tr('saqlanmoqda')}>
              {editingId ? (tr('saqlash')) : tr('bitimYaratish')}
            </Button>
          </>
        }
      >
        <form id="crm-deal-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Input
            autoFocus
            required
            label={tr('bitimNomi')}
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder={tr('masalan500QutiSuvYetkazish')}
          />
          <Select
            label={tr('mijoz')}
            options={counterpartyOptions}
            value={form.counterpartyId}
            searchable
            error={errors.counterpartyId}
            onChange={(val) => {
              setForm((f) => ({ ...f, counterpartyId: val }));
              setErrors((er) => ({ ...er, counterpartyId: undefined }));
            }}
            placeholder={tr('mijozniTanlang')}
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px', gap: 'var(--space-2)', alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="crm-deal-amount" style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)', color: 'var(--color-text-secondary)' }}>
                {tr('taxminiySumma')}
              </label>
              <MoneyInput id="crm-deal-amount" value={form.amount || ''} onValueChange={(value) => setForm((f) => ({ ...f, amount: Number(value) || 0 }))} />
            </div>
            <Select
              label={tr('valyuta')}
              options={CURRENCY_OPTIONS}
              value={form.currency}
              error={errors.currency}
              onChange={(val) => {
                setForm((f) => ({ ...f, currency: val }));
                setErrors((er) => ({ ...er, currency: undefined }));
              }}
              placeholder={tr('tanlang')}
            />
          </div>
          <Select label={tr('bosqich')} options={stageOptions} value={form.stage} onChange={(val) => setForm((f) => ({ ...f, stage: val }))} />
        </form>
      </Modal>
    </div>
  );
}
