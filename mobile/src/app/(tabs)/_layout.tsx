import { NativeTabs } from 'expo-router/native-tabs';
import { Tabs } from 'expo-router/js-tabs';
import { Platform } from 'react-native';
import { useSession } from '@/lib/session';
import { AndroidTabBar } from '@/ui/AndroidTabBar';
import { Icon, icons, type IconName } from '@/ui/Icon';

/**
 * iOS: the system tab bar (Liquid Glass on iOS 26, shrinks while scrolling
 * down). Android: the same tabs on an iOS-style floating bar instead of the
 * Material bottom navigation. Sections the user has no permission for are
 * hidden, not disabled.
 */
export default function TabsLayout() {
  return Platform.OS === 'android' ? <AndroidTabs /> : <IosTabs />;
}

function IosTabs() {
  const { t, can } = useSession();
  return (
    <NativeTabs minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>{t('tabs.home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="products" hidden={!can('inventory:view')}>
        <NativeTabs.Trigger.Icon sf={{ default: 'shippingbox', selected: 'shippingbox.fill' }} md="inventory_2" />
        <NativeTabs.Trigger.Label>{t('tabs.products')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="sales" hidden={!can('sales:view')}>
        <NativeTabs.Trigger.Icon sf={{ default: 'cart', selected: 'cart.fill' }} md="shopping_cart" />
        <NativeTabs.Trigger.Label>{t('tabs.sales')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="finance" hidden={!can('finance:view')}>
        <NativeTabs.Trigger.Icon sf={{ default: 'creditcard', selected: 'creditcard.fill' }} md="account_balance_wallet" />
        <NativeTabs.Trigger.Label>{t('tabs.finance')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
        <NativeTabs.Trigger.Label>{t('tabs.more')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

function AndroidTabs() {
  const { t, can } = useSession();
  const tabs: { name: string; label: string; icon: IconName; visible: boolean }[] = [
    { name: '(home)', label: t('tabs.home'), icon: icons.home, visible: true },
    { name: 'products', label: t('tabs.products'), icon: icons.box, visible: can('inventory:view') },
    { name: 'sales', label: t('tabs.sales'), icon: icons.cart, visible: can('sales:view') },
    { name: 'finance', label: t('tabs.finance'), icon: icons.wallet, visible: can('finance:view') },
    { name: 'more', label: t('tabs.more'), icon: icons.more, visible: true },
  ];
  const hidden = new Set(tabs.filter((tab) => !tab.visible).map((tab) => tab.name));
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <AndroidTabBar {...props} hidden={hidden} />}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.label,
            href: tab.visible ? undefined : null,
            tabBarIcon: ({ color, size }) => <Icon name={tab.icon} size={size} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}
