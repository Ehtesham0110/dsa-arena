import type { PlayerInput } from '@dsa-arena/shared';
import type {
  OnlineMatchClientError,
  OnlineMatchClientState,
  OnlineMatchFinishedPayload,
  OnlineMatchInitPayload,
  OnlineMatchStatePayload,
  OnlineStartMatchResult,
  OnlineSubmitAnswerAck,
} from './onlineTypes';

export type OnlineSocketAck<T = Record<string, unknown>> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly error: OnlineMatchClientError };

export interface OnlineMatchSocketLike {
  readonly connected: boolean;
  readonly volatile?: {
    emit(event: string, ...args: unknown[]): void;
  };
  emit(event: string, ...args: unknown[]): void;
  on(event: string, listener: (payload: any) => void): void;
  off(event: string, listener: (payload: any) => void): void;
}

export type OnlineMatchBridgeListener = (state: OnlineMatchClientState) => void;

export const INITIAL_ONLINE_MATCH_STATE: OnlineMatchClientState = {
  phase: 'IDLE',
  matchId: null,
  roomId: null,
  difficulty: null,
  courseProfile: null,
  trackSeed: null,
  countdownMs: 0,
  countdownRemainingMs: 0,
  serverTimeMs: null,
  startAtServerMs: null,
  localPlayerId: null,
  players: null,
  latestSnapshot: null,
  finishedResult: null,
  lastInputSeq: 0,
  pendingAnswerCheckpointIndex: null,
  error: null,
};

export interface OnlineMatchBridge {
  getState(): OnlineMatchClientState;
  subscribe(listener: OnlineMatchBridgeListener): () => void;
  attachSocket(socket: OnlineMatchSocketLike): void;
  detachSocket(): void;
  startMatch(roomId?: string): Promise<OnlineSocketAck<{ match: OnlineStartMatchResult }>>;
  sendInput(
    input: PlayerInput,
    options?: { readonly acknowledge?: boolean },
  ): Promise<OnlineSocketAck<{ accepted: true }> | boolean>;
  submitAnswer(
    optionIndex: number,
    explicitCheckpointIndex?: number,
  ): Promise<OnlineSocketAck<OnlineSubmitAnswerAck>>;
  handleRoomClosed(): void;
  handleDisconnect(): void;
  reset(): void;
}

function normalizeClientInput(input: PlayerInput): PlayerInput {
  return {
    forward: Boolean(input.forward),
    slide: Boolean(input.slide),
    left: Boolean(input.left),
    right: Boolean(input.right),
    jump: Boolean(input.jump),
  };
}

/**
 * Pure frontend event bridge for the M4.7.3 server-authoritative match protocol.
 * Holds only sanitized server state, assigns monotonic input sequence numbers,
 * scopes answer submissions to `checkpointIndex`, and never simulates or decides outcomes.
 */
export function createOnlineMatchBridge(): OnlineMatchBridge {
  let state: OnlineMatchClientState = INITIAL_ONLINE_MATCH_STATE;
  let attachedSocket: OnlineMatchSocketLike | null = null;
  let nextInputSeq = 0;
  const listeners = new Set<OnlineMatchBridgeListener>();

  const setState = (updater: (prev: OnlineMatchClientState) => OnlineMatchClientState) => {
    const next = updater(state);
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) {
      listener(state);
    }
  };

  const onMatchInit = (payload: OnlineMatchInitPayload) => {
    if (!payload || typeof payload.matchId !== 'string' || !payload.snapshot) {
      return;
    }
    nextInputSeq = 0;
    const initialPhase = payload.snapshot.phase === 'RACING' ? 'RACING' : 'COUNTDOWN';
    setState(() => ({
      phase: initialPhase,
      matchId: payload.matchId,
      roomId: payload.roomId,
      difficulty: payload.difficulty,
      courseProfile: payload.courseProfile,
      trackSeed: payload.trackSeed,
      countdownMs: payload.countdownMs,
      countdownRemainingMs: initialPhase === 'COUNTDOWN' ? payload.countdownMs : 0,
      serverTimeMs: payload.serverTimeMs,
      startAtServerMs: payload.startAtServerMs,
      localPlayerId: payload.localPlayerId,
      players: payload.players,
      latestSnapshot: payload.snapshot,
      finishedResult: null,
      lastInputSeq: 0,
      pendingAnswerCheckpointIndex: null,
      error: null,
    }));
  };

  const onMatchState = (payload: OnlineMatchStatePayload) => {
    if (!payload || payload.matchId !== state.matchId || !payload.snapshot) {
      return;
    }
    if (state.phase === 'FINISHED') {
      return;
    }
    const prevTick = state.latestSnapshot?.tick ?? -1;
    if (payload.snapshot.tick < prevTick) {
      return;
    }

    const nextPhase =
      payload.snapshot.phase === 'COUNTDOWN'
        ? 'COUNTDOWN'
        : payload.snapshot.phase === 'FINISHED'
          ? 'FINISHED'
          : 'RACING';

    const localSlot = payload.localPlayerId ?? state.localPlayerId;
    const localPlayer = localSlot ? payload.snapshot.players[localSlot] : null;
    const stillAtPendingCheckpoint =
      state.pendingAnswerCheckpointIndex !== null &&
      localPlayer &&
      localPlayer.status === 'AT_CHECKPOINT' &&
      localPlayer.currentCheckpointIndex === state.pendingAnswerCheckpointIndex;

    setState((prev) => ({
      ...prev,
      phase: nextPhase,
      countdownRemainingMs: payload.countdownRemainingMs,
      serverTimeMs: payload.serverTimeMs,
      localPlayerId: localSlot,
      latestSnapshot: payload.snapshot,
      pendingAnswerCheckpointIndex: stillAtPendingCheckpoint
        ? prev.pendingAnswerCheckpointIndex
        : null,
    }));
  };

  const onMatchFinished = (payload: OnlineMatchFinishedPayload) => {
    if (!payload || payload.matchId !== state.matchId || !payload.snapshot) {
      return;
    }
    setState((prev) => ({
      ...prev,
      phase: 'FINISHED',
      countdownRemainingMs: 0,
      serverTimeMs: payload.serverTimeMs,
      localPlayerId: payload.localPlayerId ?? prev.localPlayerId,
      players: payload.players ?? prev.players,
      latestSnapshot: payload.snapshot,
      finishedResult: payload,
      pendingAnswerCheckpointIndex: null,
    }));
  };

  function detachSocket(): void {
    if (!attachedSocket) return;
    attachedSocket.off('match:init', onMatchInit);
    attachedSocket.off('match:state', onMatchState);
    attachedSocket.off('match:finished', onMatchFinished);
    attachedSocket = null;
  }

  function attachSocket(socket: OnlineMatchSocketLike): void {
    if (attachedSocket === socket) {
      return;
    }
    detachSocket();
    attachedSocket = socket;
    socket.on('match:init', onMatchInit);
    socket.on('match:state', onMatchState);
    socket.on('match:finished', onMatchFinished);
  }

  function emitAck<T>(event: string, payload?: unknown): Promise<OnlineSocketAck<T>> {
    return new Promise((resolve) => {
      if (!attachedSocket || !attachedSocket.connected) {
        const err: OnlineMatchClientError = {
          code: 'NOT_CONNECTED',
          message: 'Online service is not connected.',
        };
        setState((prev) => ({ ...prev, error: err }));
        resolve({ ok: false, error: err });
        return;
      }

      const cb = (res: OnlineSocketAck<T>) => {
        if (!res || !res.ok) {
          const error = res?.error ?? {
            code: 'REQUEST_FAILED',
            message: 'Online match request failed.',
          };
          setState((prev) => ({ ...prev, error }));
          resolve({ ok: false, error });
          return;
        }
        setState((prev) => (prev.error ? { ...prev, error: null } : prev));
        resolve(res);
      };

      if (payload === undefined) {
        attachedSocket.emit(event, cb);
      } else {
        attachedSocket.emit(event, payload, cb);
      }
    });
  }

  async function startMatch(
    roomId?: string,
  ): Promise<OnlineSocketAck<{ match: OnlineStartMatchResult }>> {
    const payload = roomId ? { roomId } : undefined;
    return emitAck<{ match: OnlineStartMatchResult }>('match:start', payload);
  }

  async function sendInput(
    input: PlayerInput,
    options?: { readonly acknowledge?: boolean },
  ): Promise<OnlineSocketAck<{ accepted: true }> | boolean> {
    if (!attachedSocket || !attachedSocket.connected) {
      if (options?.acknowledge) {
        return {
          ok: false,
          error: { code: 'NOT_CONNECTED', message: 'Online service is not connected.' },
        };
      }
      return false;
    }

    if (!state.matchId || state.phase !== 'RACING') {
      if (options?.acknowledge) {
        return {
          ok: false,
          error: {
            code: state.phase === 'COUNTDOWN' ? 'MATCH_IN_COUNTDOWN' : 'MATCH_NOT_ACTIVE',
            message: 'Inputs can only be sent while the online match is racing.',
          },
        };
      }
      return false;
    }

    nextInputSeq += 1;
    const seq = nextInputSeq;
    const packet = {
      matchId: state.matchId,
      seq,
      input: normalizeClientInput(input),
    };
    setState((prev) => ({ ...prev, lastInputSeq: seq }));

    if (options?.acknowledge) {
      return emitAck<{ accepted: true }>('match:input', packet);
    }

    if (attachedSocket.volatile) {
      attachedSocket.volatile.emit('match:input', packet);
    } else {
      attachedSocket.emit('match:input', packet);
    }
    return true;
  }

  async function submitAnswer(
    optionIndex: number,
    explicitCheckpointIndex?: number,
  ): Promise<OnlineSocketAck<OnlineSubmitAnswerAck>> {
    if (!attachedSocket || !attachedSocket.connected) {
      const err: OnlineMatchClientError = {
        code: 'NOT_CONNECTED',
        message: 'Online service is not connected.',
      };
      setState((prev) => ({ ...prev, error: err }));
      return { ok: false, error: err };
    }

    if (!state.matchId || state.phase !== 'RACING' || !state.latestSnapshot || !state.localPlayerId) {
      const err: OnlineMatchClientError = {
        code: state.phase === 'COUNTDOWN' ? 'MATCH_IN_COUNTDOWN' : 'MATCH_NOT_ACTIVE',
        message: 'No active online checkpoint puzzle to answer.',
      };
      setState((prev) => ({ ...prev, error: err }));
      return { ok: false, error: err };
    }

    const localPlayer = state.latestSnapshot.players[state.localPlayerId];
    const checkpointIndex =
      explicitCheckpointIndex ?? localPlayer.currentCheckpointIndex;
    if (!Number.isInteger(checkpointIndex) || checkpointIndex < 0) {
      const err: OnlineMatchClientError = {
        code: 'WRONG_CHECKPOINT',
        message: 'Invalid checkpoint index.',
      };
      setState((prev) => ({ ...prev, error: err }));
      return { ok: false, error: err };
    }

    setState((prev) => ({
      ...prev,
      pendingAnswerCheckpointIndex: checkpointIndex,
      error: null,
    }));

    const ack = await emitAck<OnlineSubmitAnswerAck>('match:submit_answer', {
      matchId: state.matchId,
      optionIndex,
      checkpointIndex,
    });
    if (!ack.ok) {
      setState((prev) => ({
        ...prev,
        pendingAnswerCheckpointIndex: null,
      }));
    }
    return ack;
  }

  function clearActiveMatch(): void {
    nextInputSeq = 0;
    setState(() => INITIAL_ONLINE_MATCH_STATE);
  }

  function handleRoomClosed(): void {
    if (state.phase !== 'IDLE') {
      clearActiveMatch();
    }
  }

  function handleDisconnect(): void {
    nextInputSeq = 0;
    if (state.phase === 'COUNTDOWN' || state.phase === 'RACING') {
      setState(() => ({
        ...INITIAL_ONLINE_MATCH_STATE,
        error: {
          code: 'DISCONNECTED',
          message: 'Disconnected from online match server.',
        },
      }));
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    attachSocket,
    detachSocket,
    startMatch,
    sendInput,
    submitAnswer,
    handleRoomClosed,
    handleDisconnect,
    reset: clearActiveMatch,
  };
}
