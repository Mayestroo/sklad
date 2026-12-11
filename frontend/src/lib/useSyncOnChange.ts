'use client';

import { useState } from 'react';

/**
 * Runs `sync` during render whenever one of `deps` changes (compared with
 * Object.is), and on the first render. React's pattern for "adjusting state
 * when a prop changes" (https://react.dev/learn/you-might-not-need-an-effect):
 * the form is filled before the browser paints, without the extra render and
 * flash of stale values an effect would cause.
 *
 * `sync` may only set state of the component that calls this hook.
 */
export function useSyncOnChange(deps: readonly unknown[], sync: () => void): void {
  const [prev, setPrev] = useState<readonly unknown[] | null>(null);
  const changed =
    prev === null || prev.length !== deps.length || deps.some((dep, i) => !Object.is(dep, prev[i]));
  if (changed) {
    setPrev(deps);
    sync();
  }
}
