import { useRoute } from 'expo-router';
import type { ReactElement } from 'react';
import { FlatList, Platform, StyleSheet, View, type FlatListProps } from 'react-native';
import { onLargeTitleScroll } from './header-state';
import { LargeTitle } from './LargeTitle';
import { refreshControl } from './refresh';
import { radius, useColors } from './theme';

/**
 * Virtualized inset-grouped list (one rounded group), for long lists such as
 * products or documents. Items render a `Row`.
 */
export function GroupedList<T>({
  data,
  renderItem,
  keyExtractor,
  header,
  empty,
  refreshing,
  onRefresh,
  ...rest
}: {
  data: T[];
  renderItem: (item: T) => ReactElement;
  keyExtractor: (item: T) => string;
  header?: ReactElement | null;
  empty?: ReactElement | null;
  refreshing?: boolean;
  onRefresh?: () => void;
} & Pick<FlatListProps<T>, 'onEndReached' | 'ListFooterComponent'>) {
  const c = useColors();
  const route = useRoute();
  const last = data.length - 1;
  return (
    <FlatList
      data={data}
      keyExtractor={keyExtractor}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={Platform.OS === 'android' ? (e) => onLargeTitleScroll(route.key, e) : undefined}
      style={{ flex: 1, backgroundColor: c.groupedBackground }}
      contentContainerStyle={{ paddingBottom: 48 }}
      ListHeaderComponent={
        <>
          <LargeTitle />
          {header}
        </>
      }
      ListEmptyComponent={empty ?? undefined}
      refreshControl={refreshControl(c, refreshing, onRefresh)}
      renderItem={({ item, index }) => (
        <View
          style={[
            styles.item,
            { backgroundColor: c.cell },
            index === 0 && styles.first,
            index === last && styles.last,
          ]}
        >
          {index > 0 ? <View style={[styles.sep, { backgroundColor: c.separator }]} /> : null}
          {renderItem(item)}
        </View>
      )}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  item: { marginHorizontal: 16, overflow: 'hidden' },
  first: { borderTopLeftRadius: radius.cell, borderTopRightRadius: radius.cell, marginTop: 12 },
  last: { borderBottomLeftRadius: radius.cell, borderBottomRightRadius: radius.cell },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 58 },
});
