import { RefreshControl } from 'react-native';
import type { Colors } from './theme';

/**
 * Pull-to-refresh. Android cannot draw the iOS spinner here, so the Material
 * disc is toned down to iOS greys on the cell colour instead of the accent.
 */
export function refreshControl(c: Colors, refreshing: boolean | undefined, onRefresh?: () => void) {
  if (!onRefresh) return undefined;
  return (
    <RefreshControl
      refreshing={!!refreshing}
      onRefresh={onRefresh}
      colors={[c.gray as string]}
      progressBackgroundColor={c.cell as string}
    />
  );
}
