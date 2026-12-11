import type { InventoryDocument, StockTransfer } from '@shared/types/inventory';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { money } from '@/ui/Bits';
import { icons, type IconName } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

/** Inventory document costs are kept in UZS (as on the web page). */
export const INVENTORY_COST_CURRENCY = LEDGER_CURRENCY;

export function transferStatusColor(status: string, c: ReturnType<typeof useColors>) {
  if (status === 'RECEIVED') return c.green;
  if (status === 'IN_TRANSIT') return c.blue;
  if (status === 'CANCELLED') return c.red;
  return c.orange;
}

export function TransferRow({ tr, onPress }: { tr: StockTransfer; onPress: () => void }) {
  const c = useColors();
  const { t, locale } = useSession();
  return (
    <Row
      icon={icons.transfer}
      iconColor={transferStatusColor(tr.status, c)}
      title={`${localized(tr.sourceWarehouse?.name, locale) || '—'} → ${localized(tr.targetWarehouse?.name, locale) || '—'}`}
      subtitle={`${tr.transferNumber} · ${formatDate(tr.transferDate)}`}
      value={t('stock.lines', { n: tr.items?.length ?? 0 })}
      detail={t(`stock.status.${tr.status}` as const)}
      onPress={onPress}
    />
  );
}

export const DOC_ICON: Record<string, IconName> = {
  INBOUND: icons.boxIn,
  OUTBOUND: icons.boxOut,
  STOCKTAKING: icons.checklist,
};

export function docColor(docType: string, c: ReturnType<typeof useColors>) {
  if (docType === 'INBOUND') return c.green;
  if (docType === 'OUTBOUND') return c.red;
  return c.orange;
}

export function InventoryDocRow({ doc, onPress }: { doc: InventoryDocument; onPress: () => void }) {
  const c = useColors();
  const { t, locale } = useSession();
  const kind = doc.docType === 'INBOUND' || doc.docType === 'OUTBOUND' || doc.docType === 'STOCKTAKING' ? doc.docType : null;
  return (
    <Row
      icon={DOC_ICON[doc.docType] ?? icons.doc}
      iconColor={docColor(doc.docType, c)}
      title={kind ? t(`stock.kind.${kind}` as const) : doc.docType}
      subtitle={`${doc.docNumber} · ${formatDate(doc.docDate)} · ${localized(doc.warehouse?.name, locale) || '—'}`}
      value={money(doc.totalAmount, INVENTORY_COST_CURRENCY)}
      detail={t('stock.lines', { n: doc.items?.length ?? 0 })}
      onPress={onPress}
    />
  );
}
