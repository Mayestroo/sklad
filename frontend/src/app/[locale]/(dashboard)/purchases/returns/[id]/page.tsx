'use client';

import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { FORM_SNAPSHOT, useApiQuery } from '@/lib/query/useApiQuery';
import { PurchaseReturn } from '@shared/types';
import { PurchaseReturnDocumentForm } from '@/components/purchases/PurchaseReturnDocumentForm';
import { DocumentLoadState } from '@/components/ui/DocumentLoadState';

export default function ViewPurchaseReturnPage() {
  const tr = useTranslations('screens.purchasesReturnsIdPage');
  const params = useParams();
  const id = params?.id as string;

  // Loaded once per visit: the form copies it into its own state.
  const returnQuery = useApiQuery<PurchaseReturn>(id ? `/purchases/returns/${id}` : null, FORM_SNAPSHOT);
  const returnDoc = returnQuery.data;

  if (!returnDoc) {
    return (
      <DocumentLoadState
        query={returnQuery}
        missing
        listHref="/purchases/returns"
        listLabel={tr('backToList')}
        notFound={tr('notFound')}
      />
    );
  }

  return <PurchaseReturnDocumentForm key={returnDoc.id} mode="view" initialData={returnDoc} />;
}
