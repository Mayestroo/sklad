import { router } from 'expo-router';
import { Pressable, StyleSheet, View, type ColorValue } from 'react-native';
import { journalSourceGroup, LEDGER_CURRENCY, type AccountingIssue, type JournalEntry, type JournalSourceGroup, type ReportLine } from '@shared/types/accounting';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { entryTotal } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import type { MessageKey } from '@/i18n/messages';
import { money } from '@/ui/Bits';
import { icons, type IconName } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Text } from '@/ui/Text';
import { type, useColors } from '@/ui/theme';

type Named = { uz?: string; ru?: string } | string | null | undefined;
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Every accounting figure is in the ledger currency (ADR 0006). */
export const uzs = (amount: number | null | undefined) => money(amount, LEDGER_CURRENCY);

/** Plain-language alias when there is one, else the official name. */
export function accountName(a: { alias?: Named; name?: Named; accountAlias?: Named; accountName?: Named }, locale: 'uz' | 'ru') {
  return localized(a.alias ?? a.accountAlias, locale) || localized(a.name ?? a.accountName, locale);
}

export function issueText(issue: AccountingIssue, t: T, locale: 'uz' | 'ru'): { title: string; fix: string } {
  const p = issue.params;
  switch (issue.code) {
    case 'ENTRY_WITHOUT_LINES':
      return { title: t('acc.issue.ENTRY_WITHOUT_LINES', { entry: String(p.entry) }), fix: t('acc.issue.ENTRY_WITHOUT_LINES_fix') };
    case 'DOCUMENT_WITHOUT_ENTRY':
      return {
        title: t(p.kind === 'purchase' ? 'acc.issue.DOCUMENT_WITHOUT_ENTRY_purchase' : 'acc.issue.DOCUMENT_WITHOUT_ENTRY_sale', {
          number: String(p.number),
        }),
        fix: t('acc.issue.DOCUMENT_WITHOUT_ENTRY_fix'),
      };
    case 'INVENTORY_MISMATCH':
      return { title: t('acc.issue.INVENTORY_MISMATCH', { amount: uzs(Number(p.difference)) }), fix: t('acc.issue.INVENTORY_MISMATCH_fix') };
    case 'NEGATIVE_CASH':
      return {
        title: t('acc.issue.NEGATIVE_CASH', {
          name: String((locale === 'ru' ? p.nameRu : p.nameUz) ?? p.code),
          amount: uzs(Number(p.balance)),
        }),
        fix: t('acc.issue.NEGATIVE_CASH_fix'),
      };
  }
}

const GROUP_ICON: Record<JournalSourceGroup, IconName> = {
  sales: icons.cart,
  purchases: icons.truck,
  payments: icons.banknote,
  production: icons.factory,
  opening: icons.checklist,
  other: icons.doc,
};

/** One movement: what happened, its number and day, and its size in UZS. */
export function EntryRow({ entry }: { entry: JournalEntry }) {
  const c = useColors();
  const { t } = useSession();
  const group = journalSourceGroup(entry.sourceDocType);
  const reversed = entry.status === 'REVERSED';
  const storno = !!entry.reversedOfId;
  const color: Record<JournalSourceGroup, ColorValue> = {
    sales: c.blue,
    purchases: c.orange,
    payments: c.green,
    production: c.purple,
    opening: c.teal,
    other: c.gray,
  };
  return (
    <Row
      icon={GROUP_ICON[group]}
      iconColor={reversed || storno ? c.gray : color[group]}
      title={entry.description || t(`acc.group.${group}`)}
      subtitle={[entry.entryNumber, formatDate(entry.entryDate), reversed ? t('acc.cancelled') : null].filter(Boolean).join(' · ')}
      value={uzs(entryTotal(entry.lines))}
      valueColor={reversed ? c.tertiaryLabel : c.label}
      onPress={() => router.push(`/more/journal-entry/${entry.id}`)}
    />
  );
}

/** Label, amount and a proportional bar (share 0..1), for charts drawn without a chart library. */
export function BarRow({
  label,
  value,
  bars,
  caption,
  onPress,
}: {
  label: string;
  value: string;
  bars: { share: number; color: ColorValue }[];
  caption?: string;
  onPress?: () => void;
}) {
  const c = useColors();
  const body = (
    <View style={styles.bar}>
      <View style={styles.barHead}>
        <Text style={[type.subhead, { color: c.label, flex: 1 }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[type.subhead, { color: c.label, fontVariant: ['tabular-nums'] }]}>{value}</Text>
      </View>
      {bars.map((b, i) => (
        <View key={i} style={[styles.track, { backgroundColor: c.fill }]}>
          <View style={[styles.fill, { width: `${Math.max(b.share * 100, b.share > 0 ? 2 : 0)}%`, backgroundColor: b.color }]} />
        </View>
      ))}
      {caption ? <Text style={[type.caption, { color: c.secondaryLabel }]}>{caption}</Text> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      style={({ pressed }) => (pressed ? { backgroundColor: c.fill } : null)}
    >
      {body}
    </Pressable>
  );
}

/**
 * Report lines (code, name, amount) as separate rows, so a Section draws its
 * separators between them; a line with an account code opens its movements.
 */
export function reportLineRows(
  lines: ReportLine[],
  { locale, color, from, to }: { locale: 'uz' | 'ru'; color: ColorValue; from?: string; to?: string },
) {
  return lines.map((line, i) => (
    <Row
      key={`${line.code ?? ''}-${i}`}
      title={localized(line.name, locale)}
      subtitle={line.code}
      value={uzs(line.amount)}
      valueColor={color}
      onPress={
        line.code
          ? () =>
              router.push({
                pathname: '/more/journal',
                params: { accountCode: line.code!, from: from ?? '', to: to ?? '' },
              })
          : undefined
      }
    />
  ));
}

const styles = StyleSheet.create({
  bar: { flex: 1, gap: 4, paddingVertical: 10, paddingHorizontal: 16 },
  barHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
