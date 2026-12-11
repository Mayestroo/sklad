'use client';

import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { apiFetch } from '@/lib/api';
import { useApiQuery } from '@/lib/query/useApiQuery';
import { LoadError } from '@/components/ui/LoadError';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, SelectOption } from '@/components/ui/Select';
import { Checkbox } from '@/components/ui/Checkbox';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/context/ToastContext';
import { GitBranch, Warehouse, Building2, MapPin, Phone, Edit2, Trash2, Plus, Pencil } from 'lucide-react';
import { useConfirm } from '@/context/ConfirmContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { errorMessage } from '@/lib/utils';

/** GET /tenants/branches: branches with their warehouses. */
interface WarehouseRow {
  id: string;
  branchId: string | null;
  name: { uz: string; ru: string };
  address?: string | null;
  phone?: string | null;
}

interface BranchRow {
  id: string;
  name: { uz: string; ru: string };
  address: string | null;
  isMain: boolean;
  warehouses: WarehouseRow[];
}

const NO_BRANCH = 'none';

export default function BranchesPage() {
  const tr = useTranslations('screens.settingsBranchesPage');
  const { token, company } = useAuth();
  const locale = useLocale() as 'uz' | 'ru';

  const confirm = useConfirm();
  const nameOf = (n: BranchRow['name'] | string) => (typeof n === 'object' ? n[locale] || n.uz || n.ru : n);

  const branchesQuery = useApiQuery<BranchRow[]>('/tenants/branches');
  const branches = branchesQuery.data ?? [];
  // Warehouses without a branch are not inside any branch row: list them separately.
  const warehousesQuery = useApiQuery<WarehouseRow[]>('/tenants/warehouses');
  const unassigned = (warehousesQuery.data ?? []).filter((w) => !w.branchId);
  const loading = branchesQuery.isPending || warehousesQuery.isPending;
  const hasAny = branches.length > 0 || unassigned.length > 0;

  // Modals state
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [warehouseModalOpen, setWarehouseModalOpen] = useState(false);

  // Branch form
  const [branchNameUz, setBranchNameUz] = useState('');
  const [branchNameRu, setBranchNameRu] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchIsMain, setBranchIsMain] = useState(false);

  // Warehouse form
  const [pickedBranchId, setSelectedBranchId] = useState('');
  // The new-warehouse form starts on the first branch until one is picked.
  const selectedBranchId = pickedBranchId || branches[0]?.id || NO_BRANCH;
  const [warehouseNameUz, setWarehouseNameUz] = useState('');
  const [warehouseNameRu, setWarehouseNameRu] = useState('');
  const [warehouseAddress, setWarehouseAddress] = useState('');
  const [warehousePhone, setWarehousePhone] = useState('');

  // Edit Branch state
  const [editingBranch, setEditingBranch] = useState<BranchRow | null>(null);
  const [editBranchNameUz, setEditBranchNameUz] = useState('');
  const [editBranchNameRu, setEditBranchNameRu] = useState('');
  const [editBranchAddress, setEditBranchAddress] = useState('');
  const [editBranchIsMain, setEditBranchIsMain] = useState(false);
  const [editBranchLoading, setEditBranchLoading] = useState(false);
  const [createBranchLoading, setCreateBranchLoading] = useState(false);
  const [createWarehouseLoading, setCreateWarehouseLoading] = useState(false);

  // Edit Warehouse state
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseRow | null>(null);
  const [editWarehouseBranchId, setEditWarehouseBranchId] = useState('');
  const [editWarehouseNameUz, setEditWarehouseNameUz] = useState('');
  const [editWarehouseNameRu, setEditWarehouseNameRu] = useState('');
  const [editWarehouseAddress, setEditWarehouseAddress] = useState('');
  const [editWarehousePhone, setEditWarehousePhone] = useState('');
  const [editWarehouseLoading, setEditWarehouseLoading] = useState(false);

  const fetchBranches = () => {
    void branchesQuery.refetch();
    void warehousesQuery.refetch();
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company || createBranchLoading) return;
    setCreateBranchLoading(true);
    try {
      await apiFetch('/tenants/branches', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          name: { uz: branchNameUz, ru: branchNameRu || branchNameUz },
          address: branchAddress,
          isMain: branchIsMain,
        }),
      });
      setBranchModalOpen(false);
      setBranchNameUz('');
      setBranchNameRu('');
      setBranchAddress('');
      setBranchIsMain(false);
      fetchBranches();
      toast.success(tr('filialYaratildi'));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('filialYaratishdaXatolik')));
    } finally {
      setCreateBranchLoading(false);
    }
  };

  const handleOpenEditBranch = (branch: BranchRow) => {
    setEditingBranch(branch);
    const uz = typeof branch.name === 'object' ? (branch.name.uz || '') : branch.name || '';
    const ru = typeof branch.name === 'object' ? (branch.name.ru || '') : branch.name || '';
    setEditBranchNameUz(uz);
    setEditBranchNameRu(ru);
    setEditBranchAddress(branch.address || '');
    setEditBranchIsMain(Boolean(branch.isMain));
  };

  const handleSaveEditBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company || !editingBranch) return;
    setEditBranchLoading(true);
    try {
      await apiFetch(`/tenants/branches/${editingBranch.id}`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          name: { uz: editBranchNameUz, ru: editBranchNameRu || editBranchNameUz },
          address: editBranchAddress,
          isMain: editBranchIsMain,
        }),
      });
      setEditingBranch(null);
      fetchBranches();
      toast.success(tr('filialSaqlandi'));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('filialniTahrirlashdaXatolik')));
    } finally {
      setEditBranchLoading(false);
    }
  };

  const handleDeleteBranch = async (branch: BranchRow) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tr('filialOchirilsinmi'),
      description: tr('filialiOchiriladiUndaOmborlarYoki', { value: String(nameOf(branch.name)) }),
      variant: 'danger',
      confirmText: tr('ochirish'),
      cancelText: tr('bekorQilish'),
    });
    if (!ok) return;
    try {
      await apiFetch(`/tenants/branches/${branch.id}`, { method: 'DELETE', token, tenantId: company.id, locale });
      fetchBranches();
      toast.success(tr('filialiOchirildi', { value: String(nameOf(branch.name)) }));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('filialniOchiribBolmadi')));
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company || createWarehouseLoading) return;
    setCreateWarehouseLoading(true);
    try {
      await apiFetch('/tenants/warehouses', {
        method: 'POST',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          branchId: selectedBranchId === NO_BRANCH ? null : selectedBranchId,
          name: { uz: warehouseNameUz, ru: warehouseNameRu || warehouseNameUz },
          address: warehouseAddress,
          phone: warehousePhone,
        }),
      });
      setWarehouseModalOpen(false);
      setWarehouseNameUz('');
      setWarehouseNameRu('');
      setWarehouseAddress('');
      setWarehousePhone('');
      fetchBranches();
      toast.success(tr('omborYaratildi'));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('omborniYaratibBolmadi')));
    } finally {
      setCreateWarehouseLoading(false);
    }
  };

  const handleOpenEditWarehouse = (wh: WarehouseRow) => {
    setEditingWarehouse(wh);
    setEditWarehouseBranchId(wh.branchId || NO_BRANCH);
    const uz = typeof wh.name === 'object' ? (wh.name.uz || '') : wh.name || '';
    const ru = typeof wh.name === 'object' ? (wh.name.ru || '') : wh.name || '';
    setEditWarehouseNameUz(uz);
    setEditWarehouseNameRu(ru);
    setEditWarehouseAddress(wh.address || '');
    setEditWarehousePhone(wh.phone || '');
  };

  const handleSaveEditWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !company || !editingWarehouse) return;
    setEditWarehouseLoading(true);
    try {
      await apiFetch(`/tenants/warehouses/${editingWarehouse.id}`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({
          branchId: editWarehouseBranchId && editWarehouseBranchId !== NO_BRANCH ? editWarehouseBranchId : null,
          name: { uz: editWarehouseNameUz, ru: editWarehouseNameRu || editWarehouseNameUz },
          address: editWarehouseAddress,
          phone: editWarehousePhone,
        }),
      });
      setEditingWarehouse(null);
      fetchBranches();
      toast.success(tr('omborSaqlandi'));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('omborniSaqlabBolmadi')));
    } finally {
      setEditWarehouseLoading(false);
    }
  };

  // Attach a warehouse to a branch in one step: the same PATCH the edit dialog sends when only the branch changes.
  const tbr = useTranslations('rd.branches');
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const attachWarehouse = async (wh: WarehouseRow, branchId: string) => {
    if (!token || !company) return;
    setAttachingId(wh.id);
    try {
      const uz = typeof wh.name === 'object' ? wh.name.uz || '' : wh.name || '';
      const ru = typeof wh.name === 'object' ? wh.name.ru || '' : wh.name || '';
      await apiFetch(`/tenants/warehouses/${wh.id}`, {
        method: 'PATCH',
        token,
        tenantId: company.id,
        locale,
        body: JSON.stringify({ branchId, name: { uz, ru: ru || uz }, address: wh.address || '', phone: wh.phone || '' }),
      });
      fetchBranches();
      toast.success(tbr('attached', { name: nameOf(wh.name), branch: nameOf(branches.find((b) => b.id === branchId)?.name ?? '') }));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('omborniSaqlabBolmadi')));
    } finally {
      setAttachingId(null);
    }
  };

  const handleDeleteWarehouse = async (wh: WarehouseRow) => {
    if (!token || !company) return;
    const ok = await confirm({
      title: tr('omborOchirilsinmi'),
      description: tr('omboriOchiriladiUndaQoldiqYoki', { value: String(nameOf(wh.name)) }),
      variant: 'danger',
      confirmText: tr('ochirish'),
      cancelText: tr('bekorQilish'),
    });
    if (!ok) return;
    try {
      await apiFetch(`/tenants/warehouses/${wh.id}`, { method: 'DELETE', token, tenantId: company.id, locale });
      fetchBranches();
      toast.success(tr('omboriOchirildi', { value: String(nameOf(wh.name)) }));
    } catch (err) {
      toast.error(errorMessage(err) || (tr('omborniOchiribBolmadi')));
    }
  };

  const branchOptions: SelectOption[] = [
    ...branches.map((b) => ({ value: b.id, label: nameOf(b.name) })),
    { value: NO_BRANCH, label: tr('filialsiz') },
  ];

  const openNewWarehouse = (branchId?: string) => {
    if (branchId) setSelectedBranchId(branchId);
    setWarehouseModalOpen(true);
  };

  const iconBtn = (danger?: boolean): React.CSSProperties => ({
    width: 32,
    height: 32,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    borderRadius: 'var(--radius-sm)',
    background: 'transparent',
    cursor: 'pointer',
    color: danger ? 'var(--color-error-700)' : 'var(--color-text-secondary)',
  });

  const branchFields = (
    v: { uz: string; ru: string; address: string; isMain: boolean },
    set: { uz: (s: string) => void; ru: (s: string) => void; address: (s: string) => void; isMain: (b: boolean) => void },
  ) => (
    <>
      <Input autoFocus label={tr('filialNomiOzbekcha')} value={v.uz} onChange={(e) => set.uz(e.target.value)} required />
      <Input label={tr('filialNomiRuscha')} placeholder={tr('boshBolsaOzbekchadagidek')} value={v.ru} onChange={(e) => set.ru(e.target.value)} />
      <Input label={tr('manzil')} value={v.address} onChange={(e) => set.address(e.target.value)} />
      <Checkbox
        checked={v.isMain}
        onChange={(e) => set.isMain(e.target.checked)}
        label={tr('boshFilial')}
        description={tr('yangiHujjatlardaSukutBoyichaTanlanadi')}
        size="sm"
      />
    </>
  );

  const warehouseFields = (
    v: { branchId: string; uz: string; ru: string; address: string; phone: string },
    set: { branchId: (s: string) => void; uz: (s: string) => void; ru: (s: string) => void; address: (s: string) => void; phone: (s: string) => void },
  ) => (
    <>
      <Select label={tr('filial')} options={branchOptions} value={v.branchId} onChange={(val) => set.branchId(val)} />
      <Input autoFocus label={tr('omborNomiOzbekcha')} value={v.uz} onChange={(e) => set.uz(e.target.value)} required />
      <Input label={tr('omborNomiRuscha')} placeholder={tr('boshBolsaOzbekchadagidek')} value={v.ru} onChange={(e) => set.ru(e.target.value)} />
      <Input label={tr('manzil')} value={v.address} onChange={(e) => set.address(e.target.value)} />
      <Input type="tel" autoComplete="tel" label={tr('telefon')} placeholder="+998 90 123 45 67" value={v.phone} onChange={(e) => set.phone(e.target.value)} />
    </>
  );

  const formFooter = (formId: string, onCancel: () => void, loading: boolean) => (
    <>
      <Button data-dialog-cancel type="button" variant="outline" onClick={onCancel}>{tr('bekorQilish')}</Button>
      <Button type="submit" form={formId} variant="primary" loading={loading} loadingText={tr('saqlanmoqda')}>
        {tr('saqlash')}
      </Button>
    </>
  );

  const warehouseList = (list: WarehouseRow[]) => (
    <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {list.map((wh) => {
        const wName = nameOf(wh.name);
        return (
          <li key={wh.id} style={{ padding: 'var(--space-2) var(--space-3)', backgroundColor: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-medium)' }}>{wName}</div>
              {(wh.phone || wh.address) && (
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {wh.phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={10} aria-hidden /> {wh.phone}</span>}
                  {wh.address && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={10} aria-hidden /> {wh.address}</span>}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0, alignItems: 'center' }}>
              {!wh.branchId && branches.length > 0 && (
                <>
                  <label htmlFor={`attach-${wh.id}`} className="sr-only">{tbr('attachTo', { name: wName })}</label>
                  <Select
                    id={`attach-${wh.id}`}
                    size="sm"
                    value=""
                    placeholder={tbr('attach')}
                    disabled={attachingId === wh.id}
                    onChange={(v) => v && void attachWarehouse(wh, v)}
                    options={branches.map((b) => ({ value: b.id, label: nameOf(b.name) }))}
                    style={{ width: 190 }}
                  />
                </>
              )}
              <button type="button" style={iconBtn()} onClick={() => handleOpenEditWarehouse(wh)} aria-label={tr('omboriniTahrirlash', { wName: String(wName) })} title={tr('tahrirlash')}>
                <Edit2 size={14} aria-hidden />
              </button>
              <button type="button" style={iconBtn(true)} onClick={() => void handleDeleteWarehouse(wh)} aria-label={tr('omboriniOchirish', { wName: String(wName) })} title={tr('ochirish')}>
                <Trash2 size={14} aria-hidden />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  const newBranchButton = (
    <Button variant={hasAny ? 'outline' : 'primary'} onClick={() => setBranchModalOpen(true)}>
      <GitBranch size={16} aria-hidden /> {tr('yangiFilial')}
    </Button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div style={{ marginBottom: 'calc(-1 * var(--space-5))' }}>
        <PageHeader
          title={tr('filiallarVaOmborlar')}
          subtitle={tr('tovarQayerdaSaqlanadiHarBir')}
          actions={
            hasAny ? (
              <>
                {newBranchButton}
                <Button variant="primary" onClick={() => openNewWarehouse()}>
                  <Warehouse size={16} aria-hidden /> {tr('yangiOmbor')}
                </Button>
              </>
            ) : undefined
          }
        />
      </div>

      {branchesQuery.isError ? (
        <Card>
          <LoadError error={branchesQuery.error} onRetry={fetchBranches} retrying={branchesQuery.isFetching} />
        </Card>
      ) : loading ? (
        <div role="status" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 'var(--space-4)' }}>
          <span className="sr-only">{tr('yuklanmoqda')}</span>
          {[0, 1].map((i) => (
            <Card key={i}><Skeleton height={18} width="50%" /><Skeleton height={36} style={{ marginTop: 16 }} /><Skeleton height={36} style={{ marginTop: 8 }} /></Card>
          ))}
        </div>
      ) : !hasAny ? (
        <Card>
          <EmptyState
            icon={Building2}
            title={tr('hozirchaFiliallarYoq')}
            description={tr('filialYaratingKeyinUngaOmbor')}
            action={newBranchButton}
          />
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 'var(--space-4)', alignItems: 'start' }}>
          {branches.map((branch) => {
            const bName = nameOf(branch.name);
            return (
              <Card key={branch.id} style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
                    <div aria-hidden style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-primary-50)', color: 'var(--color-primary-700)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Building2 size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {bName}
                        {branch.isMain && <Badge variant="success">{tr('boshFilial2')}</Badge>}
                      </h2>
                      {branch.address && (
                        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <MapPin size={12} aria-hidden /> {branch.address}
                        </p>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                    <button type="button" style={iconBtn()} onClick={() => handleOpenEditBranch(branch)} aria-label={tr('filialiniTahrirlash', { bName: String(bName) })} title={tr('tahrirlash')}>
                      <Edit2 size={15} aria-hidden />
                    </button>
                    <button type="button" style={iconBtn(true)} onClick={() => void handleDeleteBranch(branch)} aria-label={tr('filialiniOchirish', { bName: String(bName) })} title={tr('ochirish')}>
                      <Trash2 size={15} aria-hidden />
                    </button>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--color-border-light)', paddingTop: 'var(--space-3)' }}>
                  <h3 style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-secondary)', marginBottom: 'var(--space-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Warehouse size={14} aria-hidden /> {tr('omborlar')} ({branch.warehouses?.length || 0})
                  </h3>
                  {branch.warehouses && branch.warehouses.length > 0 ? (
                    warehouseList(branch.warehouses)
                  ) : (
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                      {tr('omborYoqOmborsizBuFilialga')}
                    </p>
                  )}
                  <Button variant="ghost" size="sm" style={{ marginTop: 'var(--space-2)' }} onClick={() => openNewWarehouse(branch.id)}>
                    <Plus size={14} aria-hidden /> {tr('omborQoshish')}
                  </Button>
                </div>
              </Card>
            );
          })}
          {unassigned.length > 0 && (
            <Card style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div>
                <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Warehouse size={18} aria-hidden style={{ color: 'var(--color-text-secondary)' }} />
                  {tr('filialgaBiriktirilmaganOmborlar')} ({unassigned.length})
                </h2>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
                  {branches.length ? tbr('attachHint') : tbr('noBranchHint')}
                </p>
              </div>
              {branches.length === 0 && (
                <div>
                  <Button size="sm" onClick={() => setBranchModalOpen(true)}>
                    <Plus size={14} aria-hidden /> {tr('yangiFilial')}
                  </Button>
                </div>
              )}
              {warehouseList(unassigned)}
            </Card>
          )}
        </div>
      )}

      <Modal onSubmitShortcut={() => (document.getElementById('branch-create-form') as HTMLFormElement | null)?.requestSubmit()} icon={<Building2 size={20} />} isOpen={branchModalOpen} onClose={() => setBranchModalOpen(false)} title={tr('yangiFilial')} footer={formFooter('branch-create-form', () => setBranchModalOpen(false), createBranchLoading)}>
        <form id="branch-create-form" onSubmit={handleCreateBranch} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {branchFields(
            { uz: branchNameUz, ru: branchNameRu, address: branchAddress, isMain: branchIsMain },
            { uz: setBranchNameUz, ru: setBranchNameRu, address: setBranchAddress, isMain: setBranchIsMain },
          )}
        </form>
      </Modal>

      {editingBranch && (
        <Modal onSubmitShortcut={() => (document.getElementById('branch-edit-form') as HTMLFormElement | null)?.requestSubmit()} icon={<Pencil size={20} />} isOpen onClose={() => setEditingBranch(null)} title={tr('filialniTahrirlash')} footer={formFooter('branch-edit-form', () => setEditingBranch(null), editBranchLoading)}>
          <form id="branch-edit-form" onSubmit={handleSaveEditBranch} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {branchFields(
              { uz: editBranchNameUz, ru: editBranchNameRu, address: editBranchAddress, isMain: editBranchIsMain },
              { uz: setEditBranchNameUz, ru: setEditBranchNameRu, address: setEditBranchAddress, isMain: setEditBranchIsMain },
            )}
          </form>
        </Modal>
      )}

      <Modal onSubmitShortcut={() => (document.getElementById('warehouse-create-form') as HTMLFormElement | null)?.requestSubmit()} icon={<Warehouse size={20} />} isOpen={warehouseModalOpen} onClose={() => setWarehouseModalOpen(false)} title={tr('yangiOmbor')} footer={formFooter('warehouse-create-form', () => setWarehouseModalOpen(false), createWarehouseLoading)}>
        <form id="warehouse-create-form" onSubmit={handleCreateWarehouse} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {warehouseFields(
            { branchId: selectedBranchId, uz: warehouseNameUz, ru: warehouseNameRu, address: warehouseAddress, phone: warehousePhone },
            { branchId: setSelectedBranchId, uz: setWarehouseNameUz, ru: setWarehouseNameRu, address: setWarehouseAddress, phone: setWarehousePhone },
          )}
        </form>
      </Modal>

      {editingWarehouse && (
        <Modal onSubmitShortcut={() => (document.getElementById('warehouse-edit-form') as HTMLFormElement | null)?.requestSubmit()} icon={<Pencil size={20} />} isOpen onClose={() => setEditingWarehouse(null)} title={tr('omborniTahrirlash')} footer={formFooter('warehouse-edit-form', () => setEditingWarehouse(null), editWarehouseLoading)}>
          <form id="warehouse-edit-form" onSubmit={handleSaveEditWarehouse} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {warehouseFields(
              { branchId: editWarehouseBranchId, uz: editWarehouseNameUz, ru: editWarehouseNameRu, address: editWarehouseAddress, phone: editWarehousePhone },
              { branchId: setEditWarehouseBranchId, uz: setEditWarehouseNameUz, ru: setEditWarehouseNameRu, address: setEditWarehouseAddress, phone: setEditWarehousePhone },
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}
