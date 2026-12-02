import Constants from 'expo-constants';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { showAlert } from '@/ui/Dialog';
import { icons } from '@/ui/Icon';
import { GroupedScreen, IconTile, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

export default function More() {
  const c = useColors();
  const { t, user, company, locale, setLocale, signOut, can } = useSession();
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(' ');

  return (
    <GroupedScreen>
      <View style={[styles.profile, { backgroundColor: c.cell }]}>
        <IconTile name={icons.person} color={c.tint} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={[type.title3, { color: c.label }]} numberOfLines={1}>
            {fullName || user?.email}
          </Text>
          <Text style={[type.subhead, { color: c.secondaryLabel }]} numberOfLines={1}>
            {user?.email}
          </Text>
          {company ? (
            <Text style={[type.subhead, { color: c.secondaryLabel }]} numberOfLines={1}>
              {localized(company.name, locale)}
            </Text>
          ) : null}
        </View>
      </View>

      {can('inventory:view') ? (
        <Section title={t('more.documents')}>
          <Row icon={icons.truck} iconColor={c.orange} title={t('purchases.title')} onPress={() => router.push('/more/purchases')} />
          <Row icon={icons.truck} iconColor={c.purple} title={t('expenses.title')} onPress={() => router.push('/more/expenses')} />
        </Section>
      ) : null}

      {can('inventory:view') ? (
        <Section title={t('more.warehouse')}>
          <Row icon={icons.transfer} iconColor={c.blue} title={t('stock.transfers')} onPress={() => router.push('/more/transfers')} />
          <Row icon={icons.checklist} iconColor={c.purple} title={t('stock.docs')} onPress={() => router.push('/more/inventory-docs')} />
        </Section>
      ) : null}

      {can('production:view') ? (
        <Section title={t('production.title')}>
          <Row icon={icons.factory} iconColor={c.orange} title={t('production.documents')} onPress={() => router.push('/more/production')} />
        </Section>
      ) : null}

      {can('sales:view') ? (
        <Section title={t('more.services')}>
          <Row icon={icons.doc} iconColor={c.teal} title={t('acts.title')} onPress={() => router.push('/more/service-acts')} />
        </Section>
      ) : null}

      {can('sales:view') ? (
        <Section title={t('more.reference')}>
          <Row icon={icons.people} iconColor={c.indigo} title={t('cp.title')} onPress={() => router.push('/more/counterparties')} />
          <Row icon={icons.tag} iconColor={c.teal} title={t('prices.title')} onPress={() => router.push('/more/price-lists')} />
          <Row icon={icons.chart} iconColor={c.orange} title={t('crm.title')} onPress={() => router.push('/more/deals')} />
        </Section>
      ) : null}

      {can('analytics:view') || can('accounting:view') ? (
        <Section title={t('more.reports')}>
          {can('analytics:view') ? (
            <Row icon={icons.chart} iconColor={c.blue} title={t('an.title')} onPress={() => router.push('/more/analytics')} />
          ) : null}
          {can('accounting:view') ? (
            <Row icon={icons.book} iconColor={c.indigo} title={t('acc.title')} onPress={() => router.push('/more/accounting')} />
          ) : null}
        </Section>
      ) : null}

      <Section>
        <Row icon={icons.bell} iconColor={c.red} title={t('push.title')} onPress={() => router.push('/more/notifications')} />
        <Row icon={icons.lock} iconColor={c.gray} title={t('sessions.title')} onPress={() => router.push('/more/sessions')} />
      </Section>

      <Section title={t('more.language')}>
        <Row title="O'zbekcha" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
        <Row title="Русский" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
      </Section>

      <Section footer={t('more.version', { v: Constants.expoConfig?.version ?? '1.0.0' })}>
        <Row
          destructive
          title={t('auth.logout')}
          onPress={() =>
            showAlert(t('auth.logoutConfirm'), undefined, [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('auth.logout'), style: 'destructive', onPress: () => void signOut() },
            ])
          }
        />
      </Section>
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  profile: { marginHorizontal: 16, marginTop: 12, borderRadius: 26, borderCurve: 'continuous', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
});
