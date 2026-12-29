import type { PlayerId } from '@dsa-arena/shared';
import { matchStore } from './matchStore';
import type { KeyboardEventTarget, MatchRenderSnapshot, MatchUiSnapshot } from './matchStore';
import { onlineRaceRuntime } from '../online/onlineRaceRuntime';

export type RaceSessionMode = 'OFFLINE' | 'ONLINE';

let activeMode: RaceSessionMode = 'OFFLINE';
const modeListeners = new Set<() => void>();

export function getActiveRaceMode(): RaceSessionMode {
  return activeMode;
}

export function setActiveRaceMode(nextMode: RaceSessionMode): void {
  if (activeMode === nextMode) return;
  activeMode = nextMode;
  for (const listener of modeListeners) {
    listener();
  }
}

export function getActiveRaceRenderSnapshot(): MatchRenderSnapshot {
  return activeMode === 'ONLINE'
    ? onlineRaceRuntime.renderRef.current
    : matchStore.renderRef.current;
}

export function getActiveRaceUiSnapshot(): MatchUiSnapshot {
  return activeMode === 'ONLINE'
    ? onlineRaceRuntime.getUiSnapshot()
    : matchStore.getUiSnapshot();
}

export function subscribeActiveRaceUi(listener: () => void): () => void {
  let unsubscribeInner: () => void = () => undefined;

  const bindInner = () => {
    unsubscribeInner();
    unsubscribeInner =
      activeMode === 'ONLINE'
        ? onlineRaceRuntime.subscribe(listener)
        : matchStore.subscribe(listener);
  };

  bindInner();

  const onModeChange = () => {
    bindInner();
    listener();
  };

  modeListeners.add(onModeChange);

  return () => {
    modeListeners.delete(onModeChange);
    unsubscribeInner();
  };
}

export function stepActiveRaceFrame(deltaSeconds: number): MatchRenderSnapshot {
  if (activeMode === 'ONLINE') {
    return onlineRaceRuntime.stepFrame();
  }
  matchStore.step(deltaSeconds);
  return matchStore.getRenderSnapshot();
}

export function attachActiveRaceKeyboardListeners(
  target?: KeyboardEventTarget | null,
): () => void {
  if (activeMode === 'ONLINE') {
    return onlineRaceRuntime.attachKeyboardListeners(target);
  }
  return matchStore.attachKeyboardListeners(target ?? undefined);
}

export function submitActiveRaceAnswer(
  playerId: PlayerId,
  optionIndex: number,
): void {
  if (activeMode === 'ONLINE') {
    void onlineRaceRuntime.submitAnswer(optionIndex);
    return;
  }
  matchStore.submitAnswer(playerId, optionIndex);
}
