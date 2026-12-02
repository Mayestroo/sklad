import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

export type IconName = SymbolViewProps['name'];

/** SF Symbol on iOS, Material Symbol on Android: pass `{ ios, android }`. */
export function Icon({
  name,
  size = 20,
  color,
  weight,
}: {
  name: IconName;
  size?: number;
  color?: ColorValue;
  weight?: SymbolViewProps['weight'];
}) {
  return <SymbolView name={name} size={size} tintColor={color} weight={weight} />;
}

/** Icon names used across the app, so iOS and Android stay paired. */
export const icons = {
  home: { ios: 'house.fill', android: 'home' },
  box: { ios: 'shippingbox.fill', android: 'inventory_2' },
  cart: { ios: 'cart.fill', android: 'shopping_cart' },
  wallet: { ios: 'creditcard.fill', android: 'account_balance_wallet' },
  more: { ios: 'ellipsis.circle.fill', android: 'more_horiz' },
  people: { ios: 'person.2.fill', android: 'group' },
  person: { ios: 'person.crop.circle.fill', android: 'account_circle' },
  building: { ios: 'building.2.fill', android: 'business' },
  globe: { ios: 'globe', android: 'language' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  scan: { ios: 'barcode.viewfinder', android: 'barcode_scanner' },
  plus: { ios: 'plus', android: 'add' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
  back: { ios: 'chevron.left', android: 'arrow_back_ios_new' },
  search: { ios: 'magnifyingglass', android: 'search' },
  clear: { ios: 'xmark.circle.fill', android: 'cancel' },
  check: { ios: 'checkmark', android: 'check' },
  checkCircle: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  arrowDown: { ios: 'arrow.down.left', android: 'south_west' },
  arrowUp: { ios: 'arrow.up.right', android: 'north_east' },
  transfer: { ios: 'arrow.left.arrow.right', android: 'swap_horiz' },
  warning: { ios: 'exclamationmark.triangle.fill', android: 'warning' },
  wifiOff: { ios: 'wifi.slash', android: 'wifi_off' },
  doc: { ios: 'doc.text.fill', android: 'description' },
  phone: { ios: 'phone.fill', android: 'call' },
  trash: { ios: 'trash', android: 'delete' },
  xmark: { ios: 'xmark', android: 'close' },
  chart: { ios: 'chart.bar.fill', android: 'bar_chart' },
  banknote: { ios: 'banknote.fill', android: 'payments' },
  tray: { ios: 'tray', android: 'inbox' },
  lock: { ios: 'lock.fill', android: 'lock' },
  warehouse: { ios: 'building.columns.fill', android: 'warehouse' },
  minus: { ios: 'minus', android: 'remove' },
  clock: { ios: 'clock', android: 'schedule' },
  send: { ios: 'paperplane.fill', android: 'send' },
  truck: { ios: 'truck.box.fill', android: 'local_shipping' },
  factory: { ios: 'hammer.fill', android: 'factory' },
  packageCheck: { ios: 'shippingbox.and.arrow.backward.fill', android: 'inventory' },
  xCircle: { ios: 'xmark.circle', android: 'cancel' },
  tag: { ios: 'tag.fill', android: 'sell' },
  boxIn: { ios: 'tray.and.arrow.down.fill', android: 'move_to_inbox' },
  boxOut: { ios: 'tray.and.arrow.up.fill', android: 'outbox' },
  checklist: { ios: 'checklist', android: 'checklist' },
  book: { ios: 'book.closed.fill', android: 'menu_book' },
  scale: { ios: 'scalemass.fill', android: 'balance' },
  pieChart: { ios: 'chart.pie.fill', android: 'pie_chart' },
  shield: { ios: 'checkmark.shield.fill', android: 'verified_user' },
  list: { ios: 'list.bullet.rectangle', android: 'list_alt' },
  bell: { ios: 'bell.badge.fill', android: 'notifications' },
} satisfies Record<string, IconName>;
