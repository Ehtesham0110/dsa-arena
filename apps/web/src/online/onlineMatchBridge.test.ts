import { describe, expect, it, vi } from 'vitest';
import type { SanitizedOnlineMatchSnapshot } from '@dsa-arena/shared';
import { createMatchStore } from '../bridge/matchStore';
import {
  INITIAL_ONLINE_MATCH_STATE,
  createOnlineMatchBridge,
} from './onlineMatchBridge';
import type { OnlineMatchSocketLike } from './onlineMatchBridge';
import type {
  OnlineMatchFinishedPayload,
  OnlineMatchInitPayload,
  OnlineMatchStatePayload,
} from './onlineTypes';
import { createOnlineStore } from './onlineStore';

function makeMockSocket(initialConnected = true) {
  const listeners = new Map<string, Set<(payload: any) => void>>();
  const emitted: Array<{ event: string; payload: unknown; volatile: boolean }> = [];
  let connected = initialConnected;

  let nextAck: ((event: string, payload: unknown) => unknown) | null = null;

  const socket: OnlineMatchSocketLike = {
    get connected() {
      return connected;
    },
    volatile: {
      emit(event: string, ...args: unknown[]) {
        emitted.push({ event, payload: args[0], volatile: true });
      },
    },
    emit(event: string, ...args: unknown[]) {
      const maybeCb = typeof args[args.length - 1] === 'function'
        ? (args[args.length - 1] as (res: unknown) => void)
        : null;
      const payload = maybeCb
        ? args.length > 1
          ? args[0]
          : undefined
        : args[0];
      emitted.push({ event, payload, volatile: false });
      if (maybeCb && nextAck) {
        maybeCb(nextAck(event, payload));
      }
    },
    on(event: string, listener: (payload: any) => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
    },
    off(event: string, listener: (payload: any) => void) {
      listeners.get(event)?.delete(listener);
    },
  };

  return {
    socket,
    emitted,
    listeners,
    setConnected(val: boolean) {
      connected = val;
    },
    setAckHandler(handler: ((event: string, payload: unknown) => unknown) | null) {
      nextAck = handler;
    },
    trigger(event: string, payload: unknown) {
      for (const fn of [...(listeners.get(event) ?? [])]) {
        fn(payload);
      }
    },
    listenerCount(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

function makePlayerSnapshot(
  id: 'player1' | 'player2',
  overrides: Partial<SanitizedOnlineMatchSnapshot['players']['player1']> = {},
): SanitizedOnlineMatchSnapshot['players']['player1'] {
  return {
    id,
    label: id === 'player1' ? 'HostUser' : 'GuestUser',
    position: { x: id === 'player1' ? -3.5 : 3.5, y: 0, z: 0 },
    worldPosition: { x: id === 'player1' ? -3.5 : 3.5, y: 0, z: 0 },
    headingRadians: 0,
    velocityY: 0,
    velocityZ: 0,
    isGrounded: true,
    fallPhase: 'NONE',
    fallRespawnRemainingSeconds: 0,
    fallStartedAtSeconds: null,
    lastRespawnedAtSeconds: null,
    slideRemainingSeconds: 0,
    slideCooldownRemainingSeconds: 0,
    staggerRemainingSeconds: 0,
    invulnerableRemainingSeconds: 0,
    lastLandedAtSeconds: null,
    lastHitAtSeconds: null,
    hearts: 3,
    maxHearts: 3,
    status: 'RACING',
    currentCheckpointIndex: 0,
    checkpoints: [
      {
        checkpointIndex: 0,
        status: 'LOCKED',
        timeRemainingSeconds: 20,
        cooldownRemainingSeconds: 0,
        attempts: 0,
        timedOutCount: 0,
        lastSelectedOptionIndex: null,
        feedback: { kind: 'NONE', message: '' },
      },
    ],
    activePuzzle: null,
    finishTimeSeconds: null,
    ...overrides,
  };
}

function makeSanitizedSnapshot(
  tick: number,
  phase: SanitizedOnlineMatchSnapshot['phase'],
  overrides: Partial<SanitizedOnlineMatchSnapshot> = {},
): SanitizedOnlineMatchSnapshot {
  return {
    matchId: 'match-uuid-1',
    phase,
    tick,
    elapsedSeconds: tick / 30,
    difficulty: 'medium',
    player2Mode: 'ONLINE_HUMAN',
    courseProfile: 'full',
    checkpointCount: 5,
    trackSeed: 4444,
    status: phase === 'FINISHED' ? 'FINISHED' : 'RACING',
    finishReason: phase === 'FINISHED' ? 'RACE_FINISH' : null,
    winnerId: phase === 'FINISHED' ? 'player2' : null,
    players: {
      player1: makePlayerSnapshot('player1'),
      player2: makePlayerSnapshot('player2'),
    },
    ...overrides,
  };
}

const SAMPLE_PLAYERS: OnlineMatchInitPayload['players'] = {
  player1: {
    userId: 'u-1',
    username: 'HostUser',
    friendCode: 'DSA-111111',
    level: 2,
    slot: 'player1',
    appearance: {
      primaryColor: '#2563eb',
      accentColor: '#38bdf8',
      visorColor: '#0f172a',
      accessory: 'fin',
    },
  },
  player2: {
    userId: 'u-2',
    username: 'GuestUser',
    friendCode: 'DSA-222222',
    level: 1,
    slot: 'player2',
    appearance: {
      primaryColor: '#dc2626',
      accentColor: '#fb7185',
      visorColor: '#0f172a',
      accessory: 'winglet',
    },
  },
};

describe('M4.7.4A Frontend Online Match Bridge Foundation', () => {
  it('consumes match:init, match:state, and match:finished authoritatively while ignoring stale ticks and wrong matchIds', async () => {
    const bridge = createOnlineMatchBridge();
    const mock = makeMockSocket(true);
    bridge.attachSocket(mock.socket);

    expect(mock.listenerCount('match:init')).toBe(1);
    expect(mock.listenerCount('match:state')).toBe(1);
    expect(mock.listenerCount('match:finished')).toBe(1);

    const listener = vi.fn();
    const unsubscribe = bridge.subscribe(listener);

    // Emit match:init for player2 perspective
    const initPayload: OnlineMatchInitPayload = {
      matchId: 'match-uuid-1',
      roomId: 'room-uuid-1',
      difficulty: 'medium',
      courseProfile: 'full',
      trackSeed: 4444,
      countdownMs: 3000,
      serverTimeMs: 1000,
      startAtServerMs: 4000,
      localPlayerId: 'player2',
      players: SAMPLE_PLAYERS,
      snapshot: makeSanitizedSnapshot(0, 'COUNTDOWN'),
    };
    mock.trigger('match:init', initPayload);

    expect(bridge.getState().phase).toBe('COUNTDOWN');
    expect(bridge.getState().localPlayerId).toBe('player2');
    expect(bridge.getState().trackSeed).toBe(4444);

    // Rejects input during COUNTDOWN without hitting socket
    const countdownInput = await bridge.sendInput(
      { forward: true, slide: false, left: false, right: false, jump: false },
      { acknowledge: true },
    );
    expect(countdownInput).toEqual({
      ok: false,
      error: {
        code: 'MATCH_IN_COUNTDOWN',
        message: 'Inputs can only be sent while the online match is racing.',
      },
    });
    expect(mock.emitted).toHaveLength(0);

    // Transition to RACING via server match:state
    const racingTick5: OnlineMatchStatePayload = {
      matchId: 'match-uuid-1',
      roomId: 'room-uuid-1',
      serverTimeMs: 4200,
      countdownRemainingMs: 0,
      localPlayerId: 'player2',
      snapshot: makeSanitizedSnapshot(5, 'RACING', {
        players: {
          player1: makePlayerSnapshot('player1'),
          player2: makePlayerSnapshot('player2', {
            status: 'AT_CHECKPOINT',
            currentCheckpointIndex: 2,
          }),
        },
      }),
    };
    mock.trigger('match:state', racingTick5);
    expect(bridge.getState().phase).toBe('RACING');
    expect(bridge.getState().latestSnapshot?.tick).toBe(5);

    // Ignores stale out-of-order tick (< 5) and foreign matchId
    mock.trigger('match:state', {
      ...racingTick5,
      snapshot: makeSanitizedSnapshot(3, 'RACING'),
    });
    mock.trigger('match:state', {
      ...racingTick5,
      matchId: 'other-match',
      snapshot: makeSanitizedSnapshot(99, 'RACING'),
    });
    expect(bridge.getState().latestSnapshot?.tick).toBe(5);

    // Sends volatile match:input with monotonic seq & controls only (no position/progress/hearts)
    const sent = await bridge.sendInput({
      forward: true,
      slide: false,
      left: true,
      right: false,
      jump: true,
    });
    expect(sent).toBe(true);
    expect(mock.emitted[0]).toEqual({
      event: 'match:input',
      volatile: true,
      payload: {
        matchId: 'match-uuid-1',
        seq: 1,
        input: {
          forward: true,
          slide: false,
          left: true,
          right: false,
          jump: true,
        },
      },
    });
    expect(bridge.getState().lastInputSeq).toBe(1);

    // Sends match:submit_answer with server-scoped checkpointIndex and handles ack without local outcome decisions
    mock.setAckHandler((event) => {
      if (event === 'match:submit_answer') {
        return { ok: true, queued: true, checkpointIndex: 2 };
      }
      return { ok: true };
    });
    const ansAck = await bridge.submitAnswer(1);
    expect(ansAck).toEqual({ ok: true, queued: true, checkpointIndex: 2 });
    expect(mock.emitted[1]).toEqual({
      event: 'match:submit_answer',
      volatile: false,
      payload: {
        matchId: 'match-uuid-1',
        optionIndex: 1,
        checkpointIndex: 2,
      },
    });

    // Server emits match:finished -> client stores authoritative outcome verbatim
    const finishPayload: OnlineMatchFinishedPayload = {
      matchId: 'match-uuid-1',
      roomId: 'room-uuid-1',
      serverTimeMs: 25000,
      elapsedSeconds: 21.0,
      finishReason: 'RACE_FINISH',
      winnerId: 'player2',
      localPlayerId: 'player2',
      players: SAMPLE_PLAYERS,
      snapshot: makeSanitizedSnapshot(630, 'FINISHED'),
    };
    mock.trigger('match:finished', finishPayload);

    expect(bridge.getState().phase).toBe('FINISHED');
    expect(bridge.getState().finishedResult?.winnerId).toBe('player2');
    expect(bridge.getState().finishedResult?.finishReason).toBe('RACE_FINISH');

    // Cleanly detaches all Socket.IO listeners
    unsubscribe();
    bridge.detachSocket();
    expect(mock.listenerCount('match:init')).toBe(0);
    expect(mock.listenerCount('match:state')).toBe(0);
    expect(mock.listenerCount('match:finished')).toBe(0);
  });

  it('handles startMatch rejections, answer submission errors, disconnect cleanup, and preserves offline AI Mode separately', async () => {
    const offlineStore = createMatchStore();
    const bridge = createOnlineMatchBridge();
    const onlineStore = createOnlineStore({ serverUrl: 'http://127.0.0.1:3001', storage: null });
    const mock = makeMockSocket(false);

    // Offline AI Mode works independently without server connection
    expect(offlineStore.getUiSnapshot().player2Mode).toBe('AUTO_RIVAL');
    expect(offlineStore.getUiSnapshot().status).toBe('RACING');
    expect(onlineStore.getState().activeMatch).toEqual(INITIAL_ONLINE_MATCH_STATE);

    // Start match while disconnected returns structured NOT_CONNECTED error
    bridge.attachSocket(mock.socket);
    const offlineStart = await bridge.startMatch('room-1');
    expect(offlineStart).toEqual({
      ok: false,
      error: { code: 'NOT_CONNECTED', message: 'Online service is not connected.' },
    });

    // Connected but host-only or unready rejection surfaces server error cleanly
    mock.setConnected(true);
    mock.setAckHandler(() => ({
      ok: false,
      error: { code: 'HOST_ONLY', message: 'Only the room host can start the match.' },
    }));
    const rejectedStart = await bridge.startMatch('room-1');
    expect(rejectedStart.ok).toBe(false);
    expect(bridge.getState().error?.code).toBe('HOST_ONLY');

    // Re-attaching a replacement socket removes listeners from the previous socket
    const mock2 = makeMockSocket(true);
    bridge.attachSocket(mock2.socket);
    expect(mock.listenerCount('match:init')).toBe(0);
    expect(mock2.listenerCount('match:init')).toBe(1);

    // Active match resets cleanly on disconnect while offline AI store stays untouched
    mock2.trigger('match:init', {
      matchId: 'match-uuid-2',
      roomId: 'room-uuid-2',
      difficulty: 'easy',
      courseProfile: 'full',
      trackSeed: 77,
      countdownMs: 0,
      serverTimeMs: 100,
      startAtServerMs: 100,
      localPlayerId: 'player1',
      players: SAMPLE_PLAYERS,
      snapshot: makeSanitizedSnapshot(0, 'RACING'),
    });
    expect(bridge.getState().phase).toBe('RACING');

    bridge.handleDisconnect();
    expect(bridge.getState().phase).toBe('IDLE');
    expect(bridge.getState().error?.code).toBe('DISCONNECTED');
    expect(offlineStore.getUiSnapshot().status).toBe('RACING');
    expect(offlineStore.getUiSnapshot().player2Mode).toBe('AUTO_RIVAL');
  });

  it('Phase 2.2: clears pendingAnswerCheckpointIndex after a wrong answer tick so player can retry after cooldown', async () => {
    const bridge = createOnlineMatchBridge();
    const mock = makeMockSocket(true);
    mock.setAckHandler(() => ({ ok: true, queued: true, checkpointIndex: 0 }));
    bridge.attachSocket(mock.socket);

    mock.trigger('match:init', {
      matchId: 'match-wrong-retry',
      roomId: 'room-wrong-retry',
      difficulty: 'medium',
      courseProfile: 'full',
      trackSeed: 55,
      countdownMs: 0,
      serverTimeMs: 100,
      startAtServerMs: 100,
      localPlayerId: 'player1',
      players: SAMPLE_PLAYERS,
      snapshot: makeSanitizedSnapshot(1, 'RACING', {
        players: {
          player1: makePlayerSnapshot('player1', {
            status: 'AT_CHECKPOINT',
            currentCheckpointIndex: 0,
            hearts: 3,
          }),
          player2: makePlayerSnapshot('player2'),
        },
      }),
    });

    // Submit wrong #1 -> held pending until tick increments attempts / applies cooldown
    const ack1 = await bridge.submitAnswer(0, 0);
    expect(ack1.ok).toBe(true);
    expect(bridge.getState().pendingAnswerCheckpointIndex).toBe(0);

    // Pre-result tick with unchanged attempts stays pending
    mock.trigger('match:state', {
      matchId: 'match-wrong-retry',
      roomId: 'room-wrong-retry',
      serverTimeMs: 120,
      countdownRemainingMs: 0,
      localPlayerId: 'player1',
      snapshot: makeSanitizedSnapshot(2, 'RACING', {
        players: {
          player1: makePlayerSnapshot('player1', {
            status: 'AT_CHECKPOINT',
            currentCheckpointIndex: 0,
            hearts: 3,
          }),
          player2: makePlayerSnapshot('player2'),
        },
      }),
    });
    expect(bridge.getState().pendingAnswerCheckpointIndex).toBe(0);

    // Server tick processes wrong answer #1 (hearts 3 -> 2, attempts 0 -> 1) -> pending clears
    mock.trigger('match:state', {
      matchId: 'match-wrong-retry',
      roomId: 'room-wrong-retry',
      serverTimeMs: 150,
      countdownRemainingMs: 0,
      localPlayerId: 'player1',
      snapshot: makeSanitizedSnapshot(3, 'RACING', {
        players: {
          player1: makePlayerSnapshot('player1', {
            status: 'AT_CHECKPOINT',
            currentCheckpointIndex: 0,
            hearts: 2,
            checkpoints: [
              {
                checkpointIndex: 0,
                status: 'LOCKED',
                timeRemainingSeconds: 20,
                cooldownRemainingSeconds: 0.75,
                attempts: 1,
                timedOutCount: 0,
                lastSelectedOptionIndex: 0,
                feedback: { kind: 'INCORRECT', message: 'Incorrect!' },
              },
            ],
          }),
          player2: makePlayerSnapshot('player2'),
        },
      }),
    });
    expect(bridge.getState().pendingAnswerCheckpointIndex).toBeNull();
  });
});
