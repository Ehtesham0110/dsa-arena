import { useSyncExternalStore } from 'react';
import type { MatchUiSnapshot } from '../bridge/matchStore';
import {
  getActiveRaceUiSnapshot,
  subscribeActiveRaceUi,
} from '../bridge/raceSessionSource';

export function useMatchSnapshot(): MatchUiSnapshot {
  return useSyncExternalStore(
    subscribeActiveRaceUi,
    getActiveRaceUiSnapshot,
    getActiveRaceUiSnapshot,
  );
}
