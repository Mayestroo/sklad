'use client';

import React, { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { buildCounterpartyPayload } from '@/lib/counterparty-form';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { UserPlus, AlertCircle, CheckCircle2 } from 'lucide-react';
import { errorMessage } from '@/lib/utils';
import { useSyncOnChange } from '@/lib/useSyncOnChange';
import type { CounterpartyType } from '@shared/types';

/** The fields of a counterparty this drawer edits (callers pass list rows of several shapes). */
/** The saved counterparty handed back to the caller (the API returns more). */
interface CreatedCounterparty {
  id: string;
  name: string;
  type: CounterpartyType;
}

interface EditableCounterparty {
  id: string;
  name: string;
  type: string;
  folderId?: string | null;
  discountPercent?: number | string | null;
  inn?: string | null;
  mfo?: string | null;
  bankAccount?: string | null;
  bankName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
}

interface CounterpartyFolder {
  id: string;
  name: string;
}

export interface CreateCounterpartyDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  counterpartyToEdit?: EditableCounterparty | null;
  defaultType?: CounterpartyType;
  defaultFolderId?: string;
  folders?: CounterpartyFolder[];
  onSuccess?(createdCounterparty: CreatedCounterparty): void;
}

export const CreateCounterpartyDrawer: React.FC<CreateCounterpartyDrawerProps> = ({
  isOpen,
  onClose,
  counterpartyToEdit = null,
  defaultType = 'CUSTOMER',
  defaultFolderId = '',
  folders = [],
  onSuccess,
}) => {
  const tr = useTranslations('screens.CreateCounterpartyDrawer');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();
  const isEdit = Boolean(counterpartyToEdit);

  const [name, setName] = useState('');
  const [type, setType] = useState<CounterpartyType>(defaultType);
  const [folderId, setFolderId] = useState<string>(defaultFolderId);
  const [discountPercent, setDiscountPercent] = useState<string>('0');
  const [inn, setInn] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [mfo, setMfo] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useSyncOnChange([isOpen, counterpartyToEdit, defaultType, defaultFolderId], () => {
    if (isOpen) {
      if (counterpartyToEdit) {
        setName(counterpartyToEdit.name || '');
        setType((counterpartyToEdit.type || defaultType) as typeof type);
        setFolderId(counterpartyToEdit.folderId || '');
        setDiscountPercent(String(counterpartyToEdit.discountPercent ?? 0));
        setInn(counterpartyToEdit.inn || '');
        setPhone(counterpartyToEdit.phone || '');
        setEmail(counterpartyToEdit.email || '');
        setAddress(counterpartyToEdit.address || '');
        setBankName(counterpartyToEdit.bankName || '');
        setBankAccount(counterpartyToEdit.bankAccount || '');
        setMfo(counterpartyToEdit.mfo || '');
        setError(null);
      } else {
        setName('');
        setType(defaultType);
        setFolderId(defaultFolderId);
        setDiscountPercent('0');
        setInn('');
        setPhone('');
        setEmail('');
        setAddress('');
        setBankName('');
        setBankAccount('');
        setMfo('');
        setError(null);
      }
    }
  });

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!name.trim()) {
      setError(tr('kontragentNominiKiriting'));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const payload = buildCounterpartyPayload({
        name, type, folderId, discountPercent, inn, phone, email, address, bankName, bankAccount, mfo,
      });

      let res: CreatedCounterparty;
      if (isEdit && counterpartyToEdit?.id) {
        res = await apiFetch(`/sales/counterparties/${counterpartyToEdit.id}`, {
          method: 'PATCH',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });
      } else {
        res = await apiFetch('/sales/counterparties', {
          method: 'POST',
          token: token || undefined,
          tenantId: company?.id,
          locale,
          body: JSON.stringify(payload),
        });
      }

      resetForm();
      if (onSuccess) onSuccess(res);
      onClose();
    } catch (err) {
      setError(errorMessage(err) || (tr('saqlashdaXatolikYuzBerdi')));
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setType(defaultType);
    setFolderId(defaultFolderId);
    setDiscountPercent('0');
    setInn('');
    setPhone('');
    setEmail('');
    setAddress('');
    setBankName('');
    setBankAccount('');
    setMfo('');
    setError(null);
  };

  const typeOptions = [
    { value: 'CUSTOMER', label: tr('xaridorMijoz') },
    { value: 'SUPPLIER', label: tr('yetkazibBeruvchi') },
    { value: 'BOTH', label: tr('hamkorIkkisiHam') },
    { value: 'SALES_AGENT', label: tr('sotuvAgenti') },
    { value: 'DEALER', label: tr('diller') },
  ];

  const folderOptions = [
    { value: '', label: tr('papkasizUmumiy') },
    ...folders.map((f) => ({ value: f.id, label: f.name })),
  ];

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => {
        resetForm();
        onClose();
      }}
      title={
        isEdit
          ? tr('kontragentniTahrirlash')
          : defaultType === 'SUPPLIER'
          ? tr('yangiYetkazibBeruvchi')
          : tr('yangiKontragent')
      }
      description={
        isEdit
          ? tr('rekvizitlarAloqaMalumotlariVaSozlamalarn')
          : tr('rekvizitlarAloqaMalumotlariVaBank')
      }
      icon={<UserPlus size={20} />}
      size="md"
      onSubmitShortcut={handleSubmit}
      footer={
        <>
          <Button data-dialog-cancel
            type="button"
            variant="secondary"
            onClick={() => {
              resetForm();
              onClose();
            }}
            disabled={loading}
          >
            {tr('bekorQilish')}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => handleSubmit()}
            disabled={loading}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {loading ? (
              tr('saqlanmoqda')
            ) : (
              <>
                <CheckCircle2 size={16} />
                {tr('saqlash')}
              </>
            )}
          </Button>
        </>
      }
    >
      {error && (
        <div
          style={{
            padding: '12px 14px',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid #ef4444',
            color: 'var(--color-error-700)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-xs)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* Type & Folder */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('kontragentTuri')}
            </label>
            <Select
              options={typeOptions}
              value={type}
              onChange={(val) => setType(val as typeof type)}
            />
          </div>

          {folders.length > 0 && (
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tr('papkaGuruh')}
              </label>
              <Select
                options={folderOptions}
                value={folderId}
                onChange={(val) => setFolderId(val)}
              />
            </div>
          )}
        </div>

        {/* Name */}
        <div>
          <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
            {tr('nomiFISh')}
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr('grandTradeMchjYokiAlisher')}
            autoFocus
          />
        </div>

        {/* INN (STIR) & Phone */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('stirInn')}
            </label>
            <Input
              value={inn}
              onChange={(e) => setInn(e.target.value)}
              placeholder="123456789"
              maxLength={12}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('telefonRaqami')}
            </label>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+998 90 123 45 67"
            />
          </div>
        </div>

        {/* Email & Address */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('elektronPochta')}
            </label>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="info@partner.uz"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              {tr('yuridikManzil')}
            </label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={tr('toshkentShNavoiyKochasi10')}
            />
          </div>
        </div>

        {/* Pricing & Loyalty Discounts */}
        <div style={{ borderTop: '1px solid var(--color-border-light)', paddingTop: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
          <h3 className="dlg-section" style={{ marginBottom: 'var(--space-3)', borderTop: 'none', paddingTop: 0 }}>
            {tr('narxlarVaChegirmalar')}
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 'var(--space-3)' }}>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tr('doimiyChegirma')}
              </label>
              <Input
                type="number"
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                placeholder="0"
                min="0"
                max="100"
              />
            </div>
          </div>
        </div>

        {/* Bank Details Section */}
        <div style={{ borderTop: '1px solid var(--color-border-light)', paddingTop: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
          <h3 className="dlg-section" style={{ marginBottom: 'var(--space-3)', borderTop: 'none', paddingTop: 0 }}>
            {tr('bankRekvizitlari')}
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                {tr('bankNomi')}
              </label>
              <Input
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Kapitalbank ATB"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 'var(--space-3)' }}>
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  {tr('hisobKitobRaqamiHR')}
                </label>
                <Input
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="20208000900000123456"
                  maxLength={20}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  {tr('mfo')}
                </label>
                <Input
                  value={mfo}
                  onChange={(e) => setMfo(e.target.value)}
                  placeholder="01036"
                  maxLength={5}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Required fields indicator */}
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', paddingTop: '8px', borderTop: '1px solid var(--color-border-light)' }}>
          <span>* {tr('bilanBelgilanganMaydonlarToldirilishiMaj')}</span>
        </div>
      </form>
    </Drawer>
  );
};
