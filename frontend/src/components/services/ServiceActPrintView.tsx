'use client';

import { useMemo, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { toast } from '@/context/ToastContext';
import type { ServiceActDetail } from '@/lib/service-act';
import { buildServiceActDoc, buildServiceActHtml, buildServiceActXlsx } from '@/lib/service-act-document';

interface ServiceActPrintViewProps {
  act: ServiceActDetail;
  companyName?: string;
  onClose: () => void;
  locale?: string;
}

/**
 * "Dalolatnoma": an A4 preview of the act and its outputs — a real .xlsx file,
 * and a print of the act alone (the browser's "Save as PDF" makes the PDF).
 * Preview and print are the same HTML, so what is seen is what is printed.
 */
export function ServiceActPrintView({ act, companyName = 'KORXONA', onClose, locale = 'uz' }: ServiceActPrintViewProps) {
  const isRu = locale === 'ru';
  const [busy, setBusy] = useState(false);
  const doc = useMemo(() => buildServiceActDoc(act, companyName, locale), [act, companyName, locale]);
  const html = useMemo(() => buildServiceActHtml(doc), [doc]);

  const downloadExcel = async () => {
    setBusy(true);
    try {
      const data = await buildServiceActXlsx(doc);
      const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.fileName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(isRu ? 'Не удалось сформировать Excel-файл' : 'Excel faylni tayyorlab bo‘lmadi');
    } finally {
      setBusy(false);
    }
  };

  /** A hidden frame with its own document: only the act goes to the printer (or to PDF). */
  const print = () => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = html;
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) return;
      win.onafterprint = () => setTimeout(() => frame.remove(), 0);
      win.focus();
      win.print();
      setTimeout(() => frame.isConnected && frame.remove(), 60_000);
    };
    document.body.appendChild(frame);
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      confirmDiscard={false}
      size="3xl"
      icon={<FileText size={20} />}
      title={isRu ? `Акт ${act.actNumber}` : `${act.actNumber} dalolatnomasi`}
      description={
        isRu
          ? 'Скачайте акт в Excel или PDF, либо распечатайте. Для PDF выберите «Сохранить как PDF» в окне печати.'
          : 'Dalolatnomani Excel yoki PDF ko‘rinishida yuklab oling yoki chop eting. PDF uchun chop etish oynasida «PDF sifatida saqlash»ni tanlang.'
      }
      footer={
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'flex-end', width: '100%' }}>
          <Button data-dialog-cancel variant="outline" onClick={onClose}>
            {isRu ? 'Закрыть' : 'Yopish'}
          </Button>
          <Button variant="secondary" onClick={() => void downloadExcel()} loading={busy} loadingText={isRu ? 'Готовим…' : 'Tayyorlanmoqda…'}>
            <Download size={16} aria-hidden /> Excel (.xlsx)
          </Button>
          <Button variant="secondary" onClick={print}>
            <Download size={16} aria-hidden /> PDF
          </Button>
          <Button variant="primary" onClick={print}>
            <Printer size={16} aria-hidden /> {isRu ? 'Печать' : 'Chop etish'}
          </Button>
        </div>
      }
    >
      <div style={{ background: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-4)', display: 'flex', justifyContent: 'center' }}>
        <iframe
          title={isRu ? 'Предпросмотр акта' : 'Dalolatnoma ko‘rinishi'}
          srcDoc={html}
          style={{ width: '100%', maxWidth: 820, height: '70vh', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', background: '#fff', boxShadow: '0 2px 12px rgba(0,0,0,.08)' }}
        />
      </div>
    </Modal>
  );
}
