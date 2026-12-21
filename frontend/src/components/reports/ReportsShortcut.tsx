'use client';

import { useTranslations } from 'next-intl';
import { FileSpreadsheet } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { buttonStyle } from '@/components/ui/Button';
import type { ReportDepartment } from '@shared/types';

export function ReportsShortcut({ department }: { department: ReportDepartment }) {
  const t = useTranslations('reports');
  return (
    <Link
      href={`/reports?department=${department}`}
      style={{ ...buttonStyle('outline'), textDecoration: 'none' }}
    >
      <FileSpreadsheet size={16} aria-hidden /> {t('title')}
    </Link>
  );
}
