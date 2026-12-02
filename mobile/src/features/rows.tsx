import type { FinanceTransaction } from '@shared/types/finance';
import type { Counterparty, SalesInvoice, SalesReturn } from '@shared/types/sales';
import { formatDate } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

export function TransactionRow({ tx, onPress }: { tx: FinanceTransaction; onPress?: () => void }) {
  const c = useColors();
  const { t, locale } = useSession();
  const kind =
    tx.direction === 'INCOME'
      ? { icon: icons.arrowDown, color: c.green, sign: '+', label: t('finance.income') }
      : tx.direction === 'EXPENSE'
        ? { icon: icons.arrowUp, color: c.red, sign: '−', label: t('finance.expense') }
        : { icon: icons.transfer, color: c.blue, sign: '', label: t('finance.transfer') };
  const cancelled = tx.status === 'CANCELLED';
  const title =
    tx.counterparty?.name ||
    localized(tx.transactionType?.name, locale) ||
    tx.comment ||
    kind.label;
  return (
    <Row
      icon={kind.icon}
      iconColor={cancelled ? c.gray : kind.color}
      title={title}
      subtitle={[formatDate(tx.transactionDate), localized(tx.account?.name, locale), cancelled ? t('finance.cancelled') : null]
        .filter(Boolean)
        .join(' · ')}
      value={`${kind.sign}${money(tx.amount, tx.currency)}`}
      valueColor={cancelled ? c.tertiaryLabel : tx.direction === 'INCOME' ? c.green : c.label}
      onPress={onPress}
    />
  );
}

export function invoiceStatusColor(inv: Pick<SalesInvoice, 'status' | 'paymentStatus'>, c: ReturnType<typeof useColors>) {
  if (inv.status === 'DRAFT') return c.gray;
  if (inv.status === 'CANCELLED') return c.red;
  if (inv.paymentStatus === 'PAID') return c.green;
  if (inv.paymentStatus === 'PARTIALLY_PAID') return c.orange;
  return c.blue;
}

export function InvoiceRow({ inv, onPress }: { inv: SalesInvoice; onPress: () => void }) {
  const c = useColors();
  const { t } = useSession();
  const statusLabel =
    inv.status === 'POSTED' ? t(`sales.pay.${inv.paymentStatus}` as const) : t(`sales.status.${inv.status}` as const);
  return (
    <Row
      icon={icons.doc}
      iconColor={invoiceStatusColor(inv, c)}
      title={inv.counterparty?.name ?? inv.invoiceNumber}
      subtitle={`${inv.invoiceNumber} · ${formatDate(inv.invoiceDate)}`}
      value={money(inv.totalAmount, inv.currency)}
      valueColor={c.label}
      detail={statusLabel}
      onPress={onPress}
    />
  );
}

/** Debt lines of a counterparty, one per currency (ADR 0023). */
export function balanceLines(cp: Pick<Counterparty, 'balancesByCurrency'>): { text: string; owesUs: boolean }[] {
  return (cp.balancesByCurrency ?? [])
    .filter((b) => Math.abs(b.netBalance) >= 0.005)
    .map((b) => ({ text: money(Math.abs(b.netBalance), b.currency), owesUs: b.netBalance > 0 }));
}

export function CounterpartyRow({ cp, onPress, selected }: { cp: Counterparty; onPress: () => void; selected?: boolean }) {
  const c = useColors();
  const { t } = useSession();
  const lines = balanceLines(cp);
  const first = lines[0];
  return (
    <Row
      icon={icons.person}
      iconColor={c.indigo}
      title={cp.name}
      subtitle={[t(`cp.type.${cp.type}` as const), cp.phone].filter(Boolean).join(' · ')}
      value={first ? first.text : null}
      valueColor={first ? (first.owesUs ? c.green : c.red) : undefined}
      detail={lines.length > 1 ? `+${lines.length - 1}` : first ? (first.owesUs ? t('cp.owesUs') : t('cp.weOwe')) : null}
      onPress={onPress}
      selected={selected}
    />
  );
}

export function returnStatusColor(status: string, c: ReturnType<typeof useColors>) {
  if (status === 'POSTED') return c.orange;
  if (status === 'CANCELLED') return c.red;
  return c.gray;
}

export function ReturnRow({ r, onPress }: { r: SalesReturn; onPress: () => void }) {
  const c = useColors();
  const { t } = useSession();
  return (
    <Row
      icon={icons.packageCheck}
      iconColor={returnStatusColor(r.status, c)}
      title={r.counterparty?.name ?? r.returnNumber}
      subtitle={[r.returnNumber, formatDate(r.returnDate), r.invoice?.invoiceNumber].filter(Boolean).join(' · ')}
      value={`−${money(r.totalAmount, r.currency)}`}
      valueColor={c.label}
      detail={t(`returns.status.${r.status}` as const)}
      onPress={onPress}
    />
  );
}
