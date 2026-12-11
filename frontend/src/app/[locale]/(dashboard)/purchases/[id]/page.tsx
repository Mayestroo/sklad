'use client';

import { use } from 'react';
import { useTranslations } from 'next-intl';
import { FORM_SNAPSHOT, useApiQuery } from '@/lib/query/useApiQuery';
import { PurchaseDocumentForm } from '@/components/purchases/PurchaseDocumentForm';
import { DocumentLoadState } from '@/components/ui/DocumentLoadState';
import { PurchaseReceipt } from '@shared/types';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default function PurchaseDetailPage({ params }: PageProps) {
  const tr = useTranslations('screens.purchasesIdPage');
  const { id } = use(params);

  // Loaded once per visit: the form copies it into its own state.
  const receiptQuery = useApiQuery<PurchaseReceipt>(id ? `/purchases/receipts/${id}` : null, FORM_SNAPSHOT);
  const receipt = receiptQuery.data;

  if (!receipt) {
    return (
      <DocumentLoadState
        query={receiptQuery}
        missing
        listHref="/purchases"
        listLabel={tr('backToList')}
        notFound={tr('notFound')}
      />
    );
  }

  return <PurchaseDocumentForm key={receipt.id} mode="edit" initialData={receipt} />;
}
