import type { PlayerInput } from '@dsa-arena/shared';
import type {
  OnlineMatchClientError,
  OnlineMatchClientState,
  OnlineMatchConnectionStatusPayload,
  OnlineMatchFinishedPayload,
  OnlineMatchInitPayload,
  OnlineMatchStatePayload,
  OnlineReconnectMatchResult,
  OnlineRematchActionResult,
  OnlineRematchStatePayload,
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
  rematch: null,
  connections: null,
  reconnecting: false,
  localReconnectDeadlineMs: null,
  localGraceRemainingMs: 0,
  recoveryNotice: null,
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
  reconnectMatch(matchId?: string): Promise<OnlineSocketAck<OnlineReconnectMatchResult>>;
  requestRematch(): Promise<OnlineSocketAck<OnlineRematchActionResult>>;
  respondRematch(action: 'ACCEPT' | 'DECLINE'): Promise<OnlineSocketAck<OnlineRematchActionResult>>;
  sendInput(
    input: PlayerInput,
    options?: { readonly acknowledge?: boolean },
  ): Promise<OnlineSocketAck<{ accepted: true }> | boolean>;
  submitAnswer(
    optionIndex: number,
    explicitCheckpointIndex?: number,
  ): Promise<OnlineSocketAck<OnlineSubmitAnswerAck>>;
  handleRoomClosed(): void;
  handleTransientDisconnect(nowMs?: number, graceMs?: number): void;
  updateReconnectCountdown(nowMs?: number): boolean;
  handleDisconnect(customMessage?: string, errorCode?: string): void;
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
  let pendingAnswerBaselineAttempts: number | null = null;
  let pendingAnswerBaselineTimedOutCount: number | null = null;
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
    const isSameMatch = state.matchId === payload.matchId;
    const prevTick = isSameMatch ? (state.latestSnapshot?.tick ?? -1) : -1;
    const wasReconnecting = state.reconnecting;
    const isRecovered = wasReconnecting || (!isSameMatch && payload.snapshot.tick > 0);
    const restoredSeq = Math.max(
      isSameMatch ? nextInputSeq : 0,
      payload.lastInputSeq ?? 0,
    );
    nextInputSeq = restoredSeq;
    pendingAnswerBaselineAttempts = null;
    pendingAnswerBaselineTimedOutCount = null;

    if (isSameMatch && payload.snapshot.tick < prevTick) {
      setState((prev) => ({
        ...prev,
        reconnecting: false,
        localReconnectDeadlineMs: null,
        localGraceRemainingMs: 0,
        connections: payload.connections ?? prev.connections,
        recoveryNotice: isRecovered ? 'Reconnected to active race!' : prev.recoveryNotice,
        error: null,
      }));
      return;
    }

    const initialPhase = payload.snapshot.phase === 'RACING' ? 'RACING' : 'COUNTDOWN';
    const remainingMs =
      payload.countdownRemainingMs ??
      (initialPhase === 'COUNTDOWN' ? payload.countdownMs : 0);

    setState(() => ({
      phase: initialPhase,
      matchId: payload.matchId,
      roomId: payload.roomId,
      difficulty: payload.difficulty,
      courseProfile: payload.courseProfile,
      trackSeed: payload.trackSeed,
      countdownMs: payload.countdownMs,
      countdownRemainingMs: remainingMs,
      serverTimeMs: payload.serverTimeMs,
      startAtServerMs: payload.startAtServerMs,
      localPlayerId: payload.localPlayerId,
      players: payload.players,
      latestSnapshot: payload.snapshot,
      finishedResult: null,
      rematch: null,
      connections: payload.connections ?? null,
      reconnecting: false,
      localReconnectDeadlineMs: null,
      localGraceRemainingMs: 0,
      recoveryNotice: isRecovered ? 'Reconnected to active race!' : null,
      lastInputSeq: restoredSeq,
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
    const pendingCpIdx = state.pendingAnswerCheckpointIndex;
    const pendingCp =
      pendingCpIdx !== null && localPlayer
        ? localPlayer.checkpoints[pendingCpIdx]
        : undefined;
    const pendingOutcomeObserved =
      pendingCp !== undefined &&
      ((pendingAnswerBaselineAttempts !== null &&
        pendingCp.attempts > pendingAnswerBaselineAttempts) ||
        (pendingAnswerBaselineTimedOutCount !== null &&
          pendingCp.timedOutCount > pendingAnswerBaselineTimedOutCount) ||
        pendingCp.cooldownRemainingSeconds > 0);
    const stillAtPendingCheckpoint =
      pendingCpIdx !== null &&
      localPlayer !== null &&
      localPlayer.status === 'AT_CHECKPOINT' &&
      localPlayer.currentCheckpointIndex === pendingCpIdx &&
      !pendingOutcomeObserved;
    if (!stillAtPendingCheckpoint) {
      pendingAnswerBaselineAttempts = null;
      pendingAnswerBaselineTimedOutCount = null;
    }

    setState((prev) => ({
      ...prev,
      phase: nextPhase,
      countdownRemainingMs: payload.countdownRemainingMs,
      serverTimeMs: payload.serverTimeMs,
      localPlayerId: localSlot,
      latestSnapshot: payload.snapshot,
      connections: payload.connections ?? prev.connections,
      reconnecting: false,
      localReconnectDeadlineMs: null,
      localGraceRemainingMs: 0,
      pendingAnswerCheckpointIndex: stillAtPendingCheckpoint
        ? prev.pendingAnswerCheckpointIndex
        : null,
    }));
  };

  const onConnectionStatus = (payload: OnlineMatchConnectionStatusPayload) => {
    if (!payload || payload.matchId !== state.matchId) {
      return;
    }
    setState((prev) => {
      const localConn = prev.localPlayerId ? payload.connections[prev.localPlayerId] : null;
      return {
        ...prev,
        serverTimeMs: payload.serverTimeMs,
        connections: payload.connections,
        reconnecting: localConn ? !localConn.connected && prev.reconnecting : prev.reconnecting,
      };
    });
  };

  const onMatchFinished = (payload: OnlineMatchFinishedPayload) => {
    if (!payload || payload.matchId !== state.matchId || !payload.snapshot) {
      return;
    }
    const reward = payload.progression;
    if (reward && (
      (!reward.credited && !reward.alreadyCredited) ||
      reward.matchId !== payload.matchId ||
      reward.slot !== payload.localPlayerId ||
      reward.userId !== payload.players[payload.localPlayerId].userId
    )) {
      // Accept the race outcome, but allow a later confirmed completion.
      payload = { ...payload, progression: null };
    }
    if (state.phase === 'FINISHED' && state.finishedResult?.matchId === payload.matchId) {
      const hadConfirmedProgression = Boolean(state.finishedResult.progression);
      const hasNewProgression = Boolean(payload.progression);
      if (hadConfirmedProgression || !hasNewProgression) {
        return;
      }
      setState((prev) => ({
        ...prev,
        finishedResult: payload,
      }));
      return;
    }
    pendingAnswerBaselineAttempts = null;
    pendingAnswerBaselineTimedOutCount = null;
    setState((prev) => ({
      ...prev,
      phase: 'FINISHED',
      countdownRemainingMs: 0,
      serverTimeMs: payload.serverTimeMs,
      localPlayerId: payload.localPlayerId ?? prev.localPlayerId,
      players: payload.players ?? prev.players,
      latestSnapshot: payload.snapshot,
      finishedResult: payload,
      connections: payload.connections ?? prev.connections,
      reconnecting: false,
      localReconnectDeadlineMs: null,
      localGraceRemainingMs: 0,
      pendingAnswerCheckpointIndex: null,
    }));
  };

  const onRematchState = (payload: OnlineRematchStatePayload) => {
    if (!payload || payload.matchId !== state.matchId || state.phase !== 'FINISHED') {
      return;
    }
    setState((prev) => ({
      ...prev,
      rematch: payload,
      error: null,
    }));
  };

  function detachSocket(): void {
    if (!attachedSocket) return;
    attachedSocket.off('match:init', onMatchInit);
    attachedSocket.off('match:state', onMatchState);
    attachedSocket.off('match:finished', onMatchFinished);
    attachedSocket.off('match:connection_status', onConnectionStatus);
    attachedSocket.off('match:rematch_state', onRematchState);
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
    socket.on('match:connection_status', onConnectionStatus);
    socket.on('match:rematch_state', onRematchState);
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

  async function reconnectMatch(
    matchId?: string,
  ): Promise<OnlineSocketAck<OnlineReconnectMatchResult>> {
    const payload = matchId ? { matchId } : undefined;
    const res = await emitAck<OnlineReconnectMatchResult>('match:reconnect', payload);
    if (res.ok) {
      onMatchInit(res.match);
      return res;
    }
    if (
      res.error.code === 'RECONNECT_EXPIRED' ||
      res.error.code === 'MATCH_FINISHED' ||
      res.error.code === 'MATCH_NOT_FOUND' ||
      res.error.code === 'UNAUTHORIZED_MATCH_ACCESS'
    ) {
      nextInputSeq = 0;
      setState(() => ({
        ...INITIAL_ONLINE_MATCH_STATE,
        error: res.error,
      }));
    }
    return res;
  }

  async function requestRematch(): Promise<OnlineSocketAck<OnlineRematchActionResult>> {
    if (!state.matchId || state.phase !== 'FINISHED') {
      const err: OnlineMatchClientError = {
        code: 'MATCH_NOT_FINISHED',
        message: 'Rematch is only available after the online race finishes.',
      };
      setState((prev) => ({ ...prev, error: err }));
      return { ok: false, error: err };
    }
    const res = await emitAck<OnlineRematchActionResult>('match:rematch_request', {
      matchId: state.matchId,
    });
    if (res.ok && res.rematch.matchId === state.matchId && state.phase === 'FINISHED') {
      setState((prev) => ({ ...prev, rematch: res.rematch, error: null }));
    }
    return res;
  }

  async function respondRematch(
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<OnlineSocketAck<OnlineRematchActionResult>> {
    if (!state.matchId || state.phase !== 'FINISHED') {
      const err: OnlineMatchClientError = {
        code: 'MATCH_NOT_FINISHED',
        message: 'Rematch is only available after the online race finishes.',
      };
      setState((prev) => ({ ...prev, error: err }));
      return { ok: false, error: err };
    }
    const res = await emitAck<OnlineRematchActionResult>('match:rematch_respond', {
      matchId: state.matchId,
      action,
    });
    if (res.ok && res.rematch.matchId === state.matchId && state.phase === 'FINISHED') {
      setState((prev) => ({ ...prev, rematch: res.rematch, error: null }));
    }
    return res;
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

    const localCp = localPlayer.checkpoints[checkpointIndex];
    pendingAnswerBaselineAttempts = localCp?.attempts ?? 0;
    pendingAnswerBaselineTimedOutCount = localCp?.timedOutCount ?? 0;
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
      pendingAnswerBaselineAttempts = null;
      pendingAnswerBaselineTimedOutCount = null;
      setState((prev) => ({
        ...prev,
        pendingAnswerCheckpointIndex: null,
      }));
    }
    return ack;
  }

  function clearActiveMatch(): void {
    nextInputSeq = 0;
    pendingAnswerBaselineAttempts = null;
    pendingAnswerBaselineTimedOutCount = null;
    setState(() => INITIAL_ONLINE_MATCH_STATE);
  }

  function handleRoomClosed(): void {
    if (state.phase === 'FINISHED') {
      setState((prev) => ({
        ...prev,
        rematch: prev.rematch
          ? {
              ...prev.rematch,
              status: 'CANCELLED',
              reason: 'PLAYER_LEFT',
              expiresAtMs: null,
              remainingMs: 0,
            }
          : {
              matchId: prev.matchId ?? '',
              roomId: prev.roomId ?? '',
              status: 'CANCELLED',
              requestedBy: prev.localPlayerId ?? 'player1',
              declinedBy: null,
              votes: { player1: 'PENDING', player2: 'PENDING' },
              expiresAtMs: null,
              remainingMs: 0,
              serverTimeMs: Date.now(),
              reason: 'PLAYER_LEFT',
              newMatchId: null,
            },
      }));
      return;
    }
    if (state.phase !== 'IDLE') {
      clearActiveMatch();
    }
  }

  function handleTransientDisconnect(
    nowMs: number = Date.now(),
    graceMs: number = 30_000,
  ): void {
    if (state.phase !== 'COUNTDOWN' && state.phase !== 'RACING') {
      return;
    }
    const deadline = state.localReconnectDeadlineMs ?? nowMs + graceMs;
    setState((prev) => ({
      ...prev,
      reconnecting: true,
      localReconnectDeadlineMs: deadline,
      localGraceRemainingMs: Math.max(0, deadline - nowMs),
      recoveryNotice: null,
      error: null,
    }));
  }

  function updateReconnectCountdown(nowMs: number = Date.now()): boolean {
    if (!state.reconnecting || state.localReconnectDeadlineMs === null) {
      return false;
    }
    const remaining = Math.max(0, state.localReconnectDeadlineMs - nowMs);
    if (remaining <= 0) {
      handleDisconnect(
        'Reconnection failed: 30-second grace period expired.',
        'RECONNECT_EXPIRED',
      );
      return true;
    }
    setState((prev) =>
      prev.localGraceRemainingMs === remaining
        ? prev
        : { ...prev, localGraceRemainingMs: remaining },
    );
    return false;
  }

  function handleDisconnect(
    customMessage = 'Disconnected from online match server.',
    errorCode = 'DISCONNECTED',
  ): void {
    nextInputSeq = 0;
    pendingAnswerBaselineAttempts = null;
    pendingAnswerBaselineTimedOutCount = null;
    if (
      state.phase === 'COUNTDOWN' ||
      state.phase === 'RACING' ||
      state.reconnecting
    ) {
      setState(() => ({
        ...INITIAL_ONLINE_MATCH_STATE,
        error: {
          code: errorCode,
          message: customMessage,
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
    reconnectMatch,
    requestRematch,
    respondRematch,
    sendInput,
    submitAnswer,
    handleRoomClosed,
    handleTransientDisconnect,
    updateReconnectCountdown,
    handleDisconnect,
    reset: clearActiveMatch,
  };
}
