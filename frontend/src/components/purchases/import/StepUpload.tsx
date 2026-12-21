'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FileSpreadsheet, Download, Upload, Sparkles, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { apiDownload } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/context/ToastContext';
import type { ImportTemplateDto } from '@shared/types';

interface StepUploadProps {
  suppliers: Array<{ id: string; name: string }>;
  warehouses: Array<{ id: string; label: string }>;
  supplierId: string;
  warehouseId: string;
  templates: ImportTemplateDto[];
  uploading: boolean;
  onSupplierChange: (id: string) => void;
  onWarehouseChange: (id: string) => void;
  onFileSelect: (file: File) => void;
}

export function StepUpload({
  suppliers,
  warehouses,
  supplierId,
  warehouseId,
  templates,
  uploading,
  onSupplierChange,
  onWarehouseChange,
  onFileSelect,
}: StepUploadProps) {
  const t = useTranslations('purchaseImport');
  const locale = useLocale() as 'uz' | 'ru';
  const { token, company } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const validateAndEmit = (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);
    const lower = file.name.toLowerCase();
    if (/\.(xlsm|xlsb|xlam|xltm)$/.test(lower)) {
      setLocalError(t('macroRejected'));
      return;
    }
    if (!/\.(xlsx|csv)$/.test(lower)) {
      setLocalError(t('invalidFormat'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setLocalError(t('fileTooLarge'));
      return;
    }
    onFileSelect(file);
  };

  const handleDownloadSample = async () => {
    if (!token || !company) return;
    try {
      const blob = await apiDownload('/imports/purchase/sample', {
        token,
        tenantId: company.id,
        locale,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kirim_namuna.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('sampleDownloadError'));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="pi-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div>
          <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-bold)', marginBottom: 4 }}>
            {t('step1Heading')}
          </h2>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {t('step1Hint')}
          </p>
        </div>

        <div className="pi-grid-2">
          <Select
            label={t('supplierOptional')}
            placeholder={t('selectSupplier')}
            value={supplierId}
            onChange={(val) => onSupplierChange(val)}
            options={[{ value: '', label: t('chooseLater') }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]}
            searchable
          />
          <Select
            label={t('warehouseOptional')}
            placeholder={t('selectWarehouse')}
            value={warehouseId}
            onChange={(val) => onWarehouseChange(val)}
            options={[{ value: '', label: t('chooseLater') }, ...warehouses.map((w) => ({ value: w.id, label: w.label }))]}
          />
        </div>

        {supplierId && templates.length > 0 && (
          <div className="pi-banner pi-banner-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} aria-hidden />
              <span>
                {t('templateFound', { name: templates[0].name })}
              </span>
            </div>
          </div>
        )}

        <div
          className={`pi-dropzone ${dragging ? 'pi-dropzone-active' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            validateAndEmit(e.dataTransfer.files?.[0]);
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 'var(--radius-xl)',
              background: 'var(--color-primary-50)',
              color: 'var(--color-primary-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FileSpreadsheet size={28} aria-hidden />
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
              {uploading ? t('uploading') : t('dropzoneTitle')}
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginTop: 4 }}>
              {t('dropzoneSubtitle')}
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            loading={uploading}
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
          >
            <Upload size={16} aria-hidden /> {t('chooseFile')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              validateAndEmit(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {localError && (
          <div className="pi-banner pi-banner-error" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={16} aria-hidden />
              <span>{localError}</span>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <button
            type="button"
            onClick={handleDownloadSample}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'none',
              border: 'none',
              padding: 0,
              color: 'var(--color-primary-600)',
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--font-semibold)',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            <Download size={15} aria-hidden /> {t('downloadSample')}
          </button>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
            {t('mobileTip')}
          </span>
        </div>
      </div>
    </div>
  );
}
