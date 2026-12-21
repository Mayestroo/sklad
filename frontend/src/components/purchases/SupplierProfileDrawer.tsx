'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { toast } from '@/context/ToastContext';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { formatCurrency, formatDate } from '@/lib/utils';
import { DOCUMENT_STATUS_LABELS, statusLabel } from '@/lib/constants/statuses';
import { PurchaseReceipt, PurchaseReturn, type ImportTemplateDto } from '@shared/types';
import { StatCard, StatCardGrid } from '@/components/ui/stats/StatCard';
import { Pencil, Trash2, Truck } from 'lucide-react';

interface SupplierProfileData {
  supplier: {
    id: string;
    name: string;
    inn?: string;
    mfo?: string;
    bankAccount?: string;
    bankName?: string;
    phone?: string;
    email?: string;
    address?: string;
    balancesByCurrency?: Array<{ currency: string; customerDebt: number; supplierDebt: number; netBalance: number }>;
  };
  metrics: {
    totalPurchased: number;
    totalPaid: number;
    totalReturned: number;
    totalPurchasedByCurrency: Array<{ currency: string; amount: number }>;
    totalPaidByCurrency: Array<{ currency: string; amount: number }>;
    totalReturnedByCurrency: Array<{ currency: string; amount: number }>;
    balancesByCurrency: NonNullable<SupplierProfileData['supplier']['balancesByCurrency']>;
    supplierAdvancesByCurrency: Array<{ currency: string; amount: number }>;
  };
  receipts: PurchaseReceipt[];
  returns: PurchaseReturn[];
  payments: Array<{
    id: string;
    transactionDate: string;
    amount: number | string;
    currency: string;
    comment?: string | null;
    account?: { name: string | { uz?: string; ru?: string } } | null;
  }>;
}

interface SupplierProfileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  supplierId: string | null;
}

export function SupplierProfileDrawer({
  isOpen,
  onClose,
  supplierId,
}: SupplierProfileDrawerProps) {
  const tx = useTranslations('screens.SupplierProfileDrawer');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();

  // Keyed by supplier: another supplier never shows the previous profile.
  const profileQuery = useApiQuery<SupplierProfileData>(supplierId ? `/purchases/suppliers/${supplierId}` : null);
  const templatesQuery = useApiQuery<ImportTemplateDto[]>(
    supplierId ? `/imports/templates?supplierId=${encodeURIComponent(supplierId)}` : null,
  );
  const templates = Array.isArray(templatesQuery.data) ? templatesQuery.data : [];
  const data = profileQuery.data ?? null;
  const loading = profileQuery.isPending;
  const [activeTab, setActiveTab] = useState<'info' | 'receipts' | 'payments' | 'returns' | 'templates'>('info');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplHeaderRow, setTplHeaderRow] = useState('1');
  const [tplSheetName, setTplSheetName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  if (!supplierId) return null;

  return (
    <Modal icon={<Truck size={20} />}
      isOpen={isOpen}
      onClose={onClose}
      title={data?.supplier.name || (tx('yetkazibBeruvchiProfili'))}
      size="xl"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', width: '100%' }}>
        {profileQuery.isError ? (
          <LoadError error={profileQuery.error} onRetry={() => void profileQuery.refetch()} retrying={profileQuery.isFetching} />
        ) : loading ? (
          <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
            {tx('profilYuklanmoqda')}
          </div>
        ) : !data ? (
          <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
            {tx('malumotTopilmadi')}
          </div>
        ) : (
          <>
            {/* Header Debt KPI Banner */}
            {(() => {
              // Per currency (ADR 0023): USD and UZS purchases are never added together.
              const perCurrency = (items: Array<{ currency: string; amount: number }>) =>
                items.length === 0 ? '0' : items.map((t) => formatCurrency(t.amount, locale, t.currency)).join(' · ');
              const debts = data.metrics.balancesByCurrency.filter((balance) => balance.supplierDebt !== 0);
              return (
                <StatCardGrid label={tx('yetkazibBeruvchiBoyicha')} count={3}>
                  <StatCard label={tx('jamiXaridlarSummasi')} value={perCurrency(data.metrics.totalPurchasedByCurrency)} />
                  <StatCard label={tx('tolanganSumma')} value={perCurrency(data.metrics.totalPaidByCurrency)} />
                  <StatCard
                    label={tx('bizningQarzimiz')}
                    value={
                      debts.length > 0 ? (
                        <span className="mcv">
                          {debts.map((balance) => (
                            <span key={balance.currency} className="mcv-line">
                              {formatCurrency(balance.supplierDebt, locale, balance.currency)}
                            </span>
                          ))}
                        </span>
                      ) : null
                    }
                    secondary={debts.some((balance) => balance.supplierDebt < 0) ? (tx('minusYetkazibBeruvchigaAvansimiz')) : undefined}
                  />
                </StatCardGrid>
              );
            })()}

            {/* Navigation Tabs */}
            <div style={{ display: 'flex', gap: 'var(--space-1)', borderBottom: '1px solid var(--color-border)', overflowX: 'auto', paddingBottom: '1px' }}>
              <button
                type="button"
                onClick={() => setActiveTab('info')}
                style={{
                  padding: '10px 18px',
                  fontWeight: activeTab === 'info' ? 'var(--font-bold)' : 'var(--font-medium)',
                  color: activeTab === 'info' ? 'var(--color-primary-600)' : 'var(--color-text-secondary)',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: activeTab === 'info' ? '2px solid var(--color-primary-600)' : '2px solid transparent',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {tx('rekvizitlarShartnomalar')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('receipts')}
                style={{
                  padding: '10px 18px',
                  fontWeight: activeTab === 'receipts' ? 'var(--font-bold)' : 'var(--font-medium)',
                  color: activeTab === 'receipts' ? 'var(--color-primary-600)' : 'var(--color-text-secondary)',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: activeTab === 'receipts' ? '2px solid var(--color-primary-600)' : '2px solid transparent',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {tx('xaridlarTarixi')} ({data.receipts.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('payments')}
                style={{
                  padding: '10px 18px',
                  fontWeight: activeTab === 'payments' ? 'var(--font-bold)' : 'var(--font-medium)',
                  color: activeTab === 'payments' ? 'var(--color-primary-600)' : 'var(--color-text-secondary)',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: activeTab === 'payments' ? '2px solid var(--color-primary-600)' : '2px solid transparent',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {tx('tolovlarTarixi')} ({data.payments.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('returns')}
                style={{
                  padding: '10px 18px',
                  fontWeight: activeTab === 'returns' ? 'var(--font-bold)' : 'var(--font-medium)',
                  color: activeTab === 'returns' ? 'var(--color-primary-600)' : 'var(--color-text-secondary)',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: activeTab === 'returns' ? '2px solid var(--color-primary-600)' : '2px solid transparent',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {tx('qaytarishlar')} ({data.returns.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('templates')}
                style={{
                  padding: '10px 18px',
                  fontWeight: activeTab === 'templates' ? 'var(--font-bold)' : 'var(--font-medium)',
                  color: activeTab === 'templates' ? 'var(--color-primary-600)' : 'var(--color-text-secondary)',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: activeTab === 'templates' ? '2px solid var(--color-primary-600)' : '2px solid transparent',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {tx('importShablonlari')} ({templates.length})
              </button>
            </div>

            {/* Tab Contents */}
            {activeTab === 'info' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
                <div style={{ padding: 'var(--space-4)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', backgroundColor: 'var(--color-bg-tertiary)' }}>
                  <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>ИНН / STIR</div>
                  <strong style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-primary)' }}>{data.supplier.inn || '—'}</strong>
                </div>
                <div style={{ padding: 'var(--space-4)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', backgroundColor: 'var(--color-bg-tertiary)' }}>
                  <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>{tx('telefon')}</div>
                  <strong style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-primary)' }}>{data.supplier.phone || '—'}</strong>
                </div>
                <div style={{ padding: 'var(--space-4)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', backgroundColor: 'var(--color-bg-tertiary)' }}>
                  <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>{tx('bankHisobRaqamiMfo')}</div>
                  <strong style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-primary)', display: 'block' }}>{data.supplier.bankAccount || '—'}</strong>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: '4px' }}>MFO: {data.supplier.mfo || '—'} {data.supplier.bankName ? `(${data.supplier.bankName})` : ''}</div>
                </div>
                <div style={{ padding: 'var(--space-4)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', backgroundColor: 'var(--color-bg-tertiary)' }}>
                  <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>{tx('yuridikManzil')}</div>
                  <strong style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-primary)' }}>{data.supplier.address || '—'}</strong>
                </div>
              </div>
            )}

            {activeTab === 'receipts' && (
              <div style={{ overflowX: 'auto', maxHeight: '400px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                {data.receipts.length === 0 ? (
                  <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                    {tx('xaridlarTarixiMavjudEmas')}
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                    <thead>
                      <tr style={{ backgroundColor: 'var(--color-bg-tertiary)', borderBottom: '1px solid var(--color-border)', textAlign: 'left' }}>
                        <th style={{ padding: '10px 14px' }}>{tx('hujjatNo')}</th>
                        <th style={{ padding: '10px 14px' }}>{tx('sana')}</th>
                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>{tx('summa')}</th>
                        <th style={{ padding: '10px 14px', textAlign: 'center' }}>{tx('holat')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.receipts.map((r) => (
                        <tr key={r.id} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 'var(--font-bold)', fontFamily: 'var(--font-mono)' }}>{r.docNumber}</td>
                          <td style={{ padding: '10px 14px' }}>{formatDate(r.docDate, locale)}</td>
                          <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 'var(--font-bold)' }} className="tabular-nums">
                            {formatCurrency(Number(r.totalAmount), locale, r.currency)}
                          </td>
                          <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                            <Badge variant={statusLabel(DOCUMENT_STATUS_LABELS, r.status, locale).variant}>{statusLabel(DOCUMENT_STATUS_LABELS, r.status, locale).text}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activeTab === 'payments' && (
              <div style={{ overflowX: 'auto', maxHeight: '400px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                {data.payments.length === 0 ? (
                  <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                    {tx('tolovlarTarixiMavjudEmas')}
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                    <thead>
                      <tr style={{ backgroundColor: 'var(--color-bg-tertiary)', borderBottom: '1px solid var(--color-border)', textAlign: 'left' }}>
                        <th style={{ padding: '10px 14px' }}>{tx('sana')}</th>
                        <th style={{ padding: '10px 14px' }}>{tx('schetKassa')}</th>
                        <th style={{ padding: '10px 14px' }}>{tx('izoh')}</th>
                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>{tx('tolanganSumma2')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.payments.map((p) => (
                        <tr key={p.id} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                          <td style={{ padding: '10px 14px' }}>{formatDate(p.transactionDate, locale)}</td>
                          <td style={{ padding: '10px 14px' }}>{typeof p.account?.name === 'object' ? (p.account?.name[locale] || p.account?.name?.uz) : (p.account?.name || (tx('kassa')))}</td>
                          <td style={{ padding: '10px 14px' }}>{p.comment || (tx('yetkazibBeruvchigaTolov'))}</td>
                          <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 'var(--font-bold)', color: 'var(--color-success-700)' }} className="tabular-nums">
                            {formatCurrency(Number(p.amount), locale, p.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activeTab === 'returns' && (
              <div style={{ overflowX: 'auto', maxHeight: '400px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                {data.returns.length === 0 ? (
                  <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                    {tx('qaytarishlarMavjudEmas')}
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                    <thead>
                      <tr style={{ backgroundColor: 'var(--color-bg-tertiary)', borderBottom: '1px solid var(--color-border)', textAlign: 'left' }}>
                        <th style={{ padding: '10px 14px' }}>{tx('qaytarishNo')}</th>
                        <th style={{ padding: '10px 14px' }}>{tx('sana')}</th>
                        <th style={{ padding: '10px 14px' }}>{tx('sababi')}</th>
                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>{tx('summa')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.returns.map((ret) => (
                        <tr key={ret.id} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 'var(--font-bold)', fontFamily: 'var(--font-mono)' }}>{ret.returnNumber}</td>
                          <td style={{ padding: '10px 14px' }}>{formatDate(ret.returnDate, locale)}</td>
                          <td style={{ padding: '10px 14px' }}>{ret.reason || '—'}</td>
                          <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 'var(--font-bold)', color: 'var(--color-warning-700)' }} className="tabular-nums">
                            -{formatCurrency(Number(ret.totalAmount), locale, ret.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            {activeTab === 'templates' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {templates.length === 0 ? (
                  <div style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                    {tx('importShablonlariYoq')}
                  </div>
                ) : (
                  templates.map((tpl) => {
                    const isEditing = editingTplId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          padding: '12px 16px',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--color-bg-tertiary)',
                        }}
                      >
                        {isEditing ? (
                          <>
                            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
                              <Input
                                label={tx('shablonNomi')}
                                value={tplName}
                                onChange={(e) => setTplName(e.target.value)}
                              />
                              <Input
                                label={tx('sarlavhaQatori')}
                                type="number"
                                min={1}
                                value={tplHeaderRow}
                                onChange={(e) => setTplHeaderRow(e.target.value)}
                              />
                              <Input
                                label={tx('varaqNomi')}
                                value={tplSheetName}
                                onChange={(e) => setTplSheetName(e.target.value)}
                              />
                            </div>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingTplId(null)}
                              >
                                {tx('bekorQilish')}
                              </Button>
                              <Button
                                size="sm"
                                loading={savingTpl}
                                onClick={async () => {
                                  if (!token || !company || !tplName.trim()) return;
                                  setSavingTpl(true);
                                  try {
                                    await apiFetch(`/imports/templates/${tpl.id}`, {
                                      method: 'PATCH',
                                      token,
                                      tenantId: company.id,
                                      locale,
                                      body: JSON.stringify({
                                        name: tplName.trim(),
                                        headerRow: Math.max(1, Number(tplHeaderRow) || 1),
                                        sheetName: tplSheetName.trim() || null,
                                      }),
                                    });
                                    toast.success(tx('shablonSaqlandi'));
                                    setEditingTplId(null);
                                    void templatesQuery.refetch();
                                  } catch {
                                    toast.error(tx('shablonSaqlashdaXato'));
                                  } finally {
                                    setSavingTpl(false);
                                  }
                                }}
                              >
                                {tx('saqlash')}
                              </Button>
                            </div>
                          </>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                            <div>
                              <div style={{ fontWeight: 'var(--font-bold)', fontSize: 'var(--text-sm)' }}>
                                {tpl.name}
                              </div>
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
                                {tx('sarlavhaQatori')}: {tpl.headerRow}
                                {tpl.currency ? ` · ${tpl.currency}` : ''}
                                {tpl.sheetName ? ` · ${tpl.sheetName}` : ''}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={tx('tahrirlash')}
                                onClick={() => {
                                  setEditingTplId(tpl.id);
                                  setTplName(tpl.name);
                                  setTplHeaderRow(String(tpl.headerRow));
                                  setTplSheetName(tpl.sheetName ?? '');
                                }}
                              >
                                <Pencil size={15} aria-hidden />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={tx('ochirish')}
                                onClick={async () => {
                                  if (!token || !company) return;
                                  try {
                                    await apiFetch(`/imports/templates/${tpl.id}`, {
                                      method: 'DELETE',
                                      token,
                                      tenantId: company.id,
                                      locale,
                                    });
                                    toast.success(tx('shablonOchirildi'));
                                    void templatesQuery.refetch();
                                  } catch {
                                    toast.error(tx('shablonOchirishdaXato'));
                                  }
                                }}
                              >
                                <Trash2 size={15} aria-hidden />
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

          </>
        )}
      </div>
    </Modal>
  );
}
