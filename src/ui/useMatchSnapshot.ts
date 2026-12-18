import { useSyncExternalStore } from 'react';
import { matchStore } from '../bridge/matchStore';
import type { MatchUiSnapshot } from '../bridge/matchStore';

export function useMatchSnapshot(): MatchUiSnapshot {
  return useSyncExternalStore(
    matchStore.subscribe,
    matchStore.getUiSnapshot,
    matchStore.getUiSnapshot,
  );
}
