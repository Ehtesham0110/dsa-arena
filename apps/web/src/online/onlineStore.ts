import { useSyncExternalStore } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import {
  MAX_MATCH_HISTORY_RECORDS,
  createEmptyLearningAnalytics,
  createEmptyProgressionStats,
  getLevelProgress,
} from '@dsa-arena/shared';
import type { Difficulty, PlayerInput } from '@dsa-arena/shared';
import type { CharacterAppearance, StorageLike } from '../profile';
import {
  INITIAL_ONLINE_MATCH_STATE,
  createOnlineMatchBridge,
} from './onlineMatchBridge';
import type { OnlineSocketAck } from './onlineMatchBridge';
import type {
  OnlineFriendRequest,
  OnlineFriendStatus,
  OnlineFriendSummary,
  OnlineMatchFinishedPayload,
  OnlineProgressionApiResponse,
  OnlineProgressionState,
  OnlineRematchActionResult,
  OnlineRoomInvitation,
  OnlineRoomSnapshot,
  OnlineStartMatchResult,
  OnlineState,
  OnlineSubmitAnswerAck,
  OnlineUserProfile,
} from './onlineTypes';

export const ONLINE_SESSION_STORAGE_KEY = 'dsa-arena.online-session.v1';

interface StoredSession {
  readonly token: string;
  readonly userId: string;
}

type OnlineListener = (state: OnlineState) => void;

type SocketAck<T = Record<string, unknown>> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export interface OnlineStore {
  getState(): OnlineState;
  subscribe(listener: OnlineListener): () => void;
  bootstrapSession(initialProfile?: {
    readonly username?: string;
    readonly appearance?: CharacterAppearance;
  }): Promise<void>;
  refreshProgression(options?: { readonly force?: boolean }): Promise<void>;
  refreshFriends(): Promise<void>;
  syncProfile(updates: {
    readonly username?: string;
    readonly appearance?: CharacterAppearance;
  }): Promise<void>;
  sendFriendRequest(target: string): Promise<{ readonly ok: boolean; readonly message: string }>;
  respondFriendRequest(
    requesterId: string,
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<{ readonly ok: boolean; readonly message: string }>;
  createRoom(difficulty?: Difficulty): Promise<OnlineRoomSnapshot | null>;
  joinRoomByCode(roomCode: string): Promise<OnlineRoomSnapshot | null>;
  inviteFriendToRoom(recipientId: string): Promise<boolean>;
  respondRoomInvite(
    inviteId: string,
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<OnlineRoomSnapshot | null>;
  setReady(ready: boolean): Promise<void>;
  setRoomDifficulty(difficulty: Difficulty): Promise<void>;
  leaveRoom(): Promise<void>;
  startMatch(roomId?: string): Promise<OnlineSocketAck<{ match: OnlineStartMatchResult }>>;
  requestRematch(): Promise<OnlineSocketAck<OnlineRematchActionResult>>;
  respondRematch(action: 'ACCEPT' | 'DECLINE'): Promise<OnlineSocketAck<OnlineRematchActionResult>>;
  sendMatchInput(
    input: PlayerInput,
    options?: { readonly acknowledge?: boolean },
  ): Promise<OnlineSocketAck<{ accepted: true }> | boolean>;
  submitMatchAnswer(
    optionIndex: number,
    checkpointIndex?: number,
  ): Promise<OnlineSocketAck<OnlineSubmitAnswerAck>>;
  clearActiveMatch(): void;
  clearFeedback(): void;
  disconnect(): void;
}

function getSafeStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

class ApiHttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
  }
}

function loadStoredSession(storage: StorageLike | null): StoredSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ONLINE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.token === 'string' &&
      parsed.token.length > 0 &&
      typeof parsed.userId === 'string' &&
      parsed.userId.length > 0
    ) {
      return { token: parsed.token, userId: parsed.userId };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredSession(storage: StorageLike | null, session: StoredSession): void {
  if (!storage) return;
  try {
    storage.setItem(ONLINE_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage failures safely
  }
}

function clearStoredSession(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(ONLINE_SESSION_STORAGE_KEY);
    } else {
      storage.setItem(ONLINE_SESSION_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage failures safely
  }
}

function resolveDefaultServerUrl(): string {
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_SERVER_URL;
  return (envUrl?.trim() || 'http://localhost:3001').replace(/\/+$/, '');
}

export function createEmptyOnlineProgressionState(): OnlineProgressionState {
  return {
    status: 'IDLE',
    loaded: false,
    error: null,
    totalXp: 0,
    levelProgress: getLevelProgress(0),
    stats: createEmptyProgressionStats(),
    unlockedBadges: [],
    history: [],
    learning: createEmptyLearningAnalytics(),
    lastMatchResult: null,
    updatedAtMs: null,
  };
}

const INITIAL_ONLINE_STATE: OnlineState = {
  status: 'DISCONNECTED',
  user: null,
  progression: createEmptyOnlineProgressionState(),
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
  roomInvitations: [],
  activeRoom: null,
  activeMatch: INITIAL_ONLINE_MATCH_STATE,
  notice: null,
  error: null,
};

export function createOnlineStore(options?: {
  readonly serverUrl?: string;
  readonly storage?: StorageLike | null;
  readonly fetchImpl?: typeof fetch;
  readonly socketFactory?: (serverUrl: string, socketOptions: Record<string, unknown>) => Socket;
  readonly requestTimeoutMs?: number;
}): OnlineStore {
  const serverUrl = (options?.serverUrl ?? resolveDefaultServerUrl()).replace(/\/+$/, '');
  const storage = getSafeStorage(options?.storage);
  const requestTimeoutMs = Math.max(10, options?.requestTimeoutMs ?? 8000);

  let state: OnlineState = INITIAL_ONLINE_STATE;
  let token: string | null = loadStoredSession(storage)?.token ?? null;
  let socket: Socket | null = null;
  let bootstrapPromise: Promise<void> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectCountdownTimer: ReturnType<typeof setInterval> | null = null;
  let retryDelayMs = 3000;
  let lastBootstrapProfile: {
    readonly username?: string;
    readonly appearance?: CharacterAppearance;
  } | undefined;
  let disposed = false;
  let sessionGeneration = 0;
  let progressionRequestSeq = 0;
  let inFlightProgressionPromise: Promise<void> | null = null;
  let inFlightProgressionSeq = 0;
  const appliedFinishedMatchIds = new Set<string>();
  const pendingReconciliationMatchIds = new Set<string>();
  let reconciliationTimer: ReturnType<typeof setTimeout> | undefined;
  let reconciliationAttempt = 0;

  function resetReconciliation() {
    clearTimeout(reconciliationTimer);
    reconciliationTimer = undefined;
    reconciliationAttempt = 0;
    pendingReconciliationMatchIds.clear();
  }

  // Persistence can lag a successful GET. Keep checking through the server's
  // claim-expiry window, then leave manual retry available.
  function scheduleReconciliation() {
    const delay = [1000, 3000, 8000, 16000, 30000, 30000][reconciliationAttempt];
    if (reconciliationTimer || delay === undefined || !pendingReconciliationMatchIds.size) return;
    reconciliationTimer = setTimeout(() => {
      reconciliationTimer = undefined;
      reconciliationAttempt += 1;
      void refreshProgression();
    }, delay);
  }
  const listeners = new Set<OnlineListener>();
  const matchBridge = createOnlineMatchBridge();

  const clearReconnectCountdownTimer = () => {
    if (reconnectCountdownTimer !== null) {
      clearInterval(reconnectCountdownTimer);
      reconnectCountdownTimer = null;
    }
  };

  const ensureReconnectCountdownTimer = () => {
    if (disposed || reconnectCountdownTimer !== null) return;
    reconnectCountdownTimer = setInterval(() => {
      const expired = matchBridge.updateReconnectCountdown(Date.now());
      if (expired || !matchBridge.getState().reconnecting) {
        clearReconnectCountdownTimer();
      }
    }, 500);
    if (
      typeof reconnectCountdownTimer === 'object' &&
      reconnectCountdownTimer !== null &&
      'unref' in reconnectCountdownTimer
    ) {
      (reconnectCountdownTimer as { unref?: () => void }).unref?.();
    }
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const scheduleBootstrapRetry = () => {
    if (disposed || retryTimer !== null || typeof window === 'undefined') {
      return;
    }
    const delay = retryDelayMs;
    retryDelayMs = Math.min(retryDelayMs * 2, 15000);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!disposed && state.status === 'UNAVAILABLE') {
        void bootstrapSession(lastBootstrapProfile);
      }
    }, delay);
    if (typeof retryTimer === 'object' && retryTimer !== null && 'unref' in retryTimer) {
      (retryTimer as { unref?: () => void }).unref?.();
    }
  };

  const setState = (updater: (prev: OnlineState) => OnlineState) => {
    const next = updater(state);
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) {
      listener(state);
    }
  };

  function applyFinishedMatchProgression(finished: OnlineMatchFinishedPayload): void {
    const matchId = finished.matchId;
    const p = finished.progression ?? null;

    // Never apply another account's progression result
    if (p && state.user && p.userId !== state.user.userId) {
      return;
    }

    if (appliedFinishedMatchIds.has(matchId)) {
      return;
    }

    if (p) {
      pendingReconciliationMatchIds.delete(matchId);
      appliedFinishedMatchIds.add(matchId);
      if (appliedFinishedMatchIds.size > 256) {
        const oldest = appliedFinishedMatchIds.values().next().value;
        if (oldest !== undefined) {
          appliedFinishedMatchIds.delete(oldest);
        }
      }

      setState((prev) => ({
        ...prev,
        user: prev.user
          ? {
              ...prev.user,
              level: p.newLevel,
              totalXp: p.newTotalXp,
            }
          : prev.user,
        progression: {
          ...prev.progression,
          status: 'READY',
          loaded: true,
          error: null,
          totalXp: p.newTotalXp,
          levelProgress: p.levelProgress,
          stats: p.stats,
          unlockedBadges: p.unlockedBadges,
          lastMatchResult: p,
          updatedAtMs: Date.now(),
        },
      }));
    } else {
      // Delayed or failed server persistence during match:finished -> do not award XP locally,
      // and request authoritative API reconciliation once per matchId.
      if (pendingReconciliationMatchIds.has(matchId)) {
        return;
      }
      pendingReconciliationMatchIds.add(matchId);
      reconciliationAttempt = 0;
    }

    void refreshProgression({ force: true });
  }

  matchBridge.subscribe((activeMatch) => {
    const finished =
      activeMatch.phase === 'FINISHED' && activeMatch.finishedResult
        ? activeMatch.finishedResult
        : null;
    setState((prev) => (prev.activeMatch === activeMatch ? prev : { ...prev, activeMatch }));
    if (finished) {
      applyFinishedMatchProgression(finished);
    }
  });

  async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    };
    const fetchFn = options?.fetchImpl ?? globalThis.fetch;
    const controller =
      typeof AbortController !== 'undefined' && !init.signal
        ? new AbortController()
        : null;
    const timeoutId = controller
      ? setTimeout(() => {
          controller.abort();
        }, requestTimeoutMs)
      : null;
    if (timeoutId && typeof timeoutId === 'object' && 'unref' in timeoutId) {
      (timeoutId as { unref?: () => void }).unref?.();
    }

    try {
      const res = await fetchFn(`${serverUrl}${path}`, {
        ...init,
        headers,
        signal: init.signal ?? controller?.signal,
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string };
      } & T;
      if (!res.ok) {
        throw new ApiHttpError(
          res.status,
          json.error?.message || `Request failed (${res.status})`,
          json.error?.code,
        );
      }
      return json;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  }

  function emitSocketAck<T>(event: string, payload?: unknown): Promise<SocketAck<T>> {
    return new Promise((resolve) => {
      if (!socket || !socket.connected) {
        resolve({
          ok: false,
          error: { code: 'NOT_CONNECTED', message: 'Online service is not connected.' },
        });
        return;
      }
      const cb = (res: SocketAck<T>) => resolve(res);
      if (payload === undefined) {
        socket.emit(event, cb);
      } else {
        socket.emit(event, payload, cb);
      }
    });
  }

  async function refreshProgression(
    refreshOptions: { readonly force?: boolean } = {},
  ): Promise<void> {
    if (!token || disposed) return;
    if (inFlightProgressionPromise && !refreshOptions.force) {
      return inFlightProgressionPromise;
    }

    progressionRequestSeq += 1;
    const mySeq = progressionRequestSeq;
    const myGen = sessionGeneration;

    setState((prev) => ({
      ...prev,
      progression: {
        ...prev.progression,
        status: 'LOADING',
        error: null,
      },
    }));

    const task = (async () => {
      try {
        const res = await apiFetch<OnlineProgressionApiResponse>('/api/progression');
        if (disposed || myGen !== sessionGeneration || mySeq !== progressionRequestSeq) {
          return;
        }

        for (const entry of res.history) pendingReconciliationMatchIds.delete(entry.matchId);
        if (!pendingReconciliationMatchIds.size) resetReconciliation();
        setState((prev) => {
          // A read from before a confirmed finish must not roll back the reward.
          if (res.stats.totalMatches < prev.progression.stats.totalMatches) {
            return { ...prev, progression: { ...prev.progression, status: 'READY' } };
          }
          const nextHistory = res.history.slice(0, MAX_MATCH_HISTORY_RECORDS);
          const finishedMatchId = prev.activeMatch.finishedResult?.matchId ?? null;
          const matchedHistoryEntry = finishedMatchId
            ? nextHistory.find((entry) => entry.matchId === finishedMatchId)
            : undefined;

          return {
            ...prev,
            user: prev.user
              ? {
                  ...prev.user,
                  level: res.levelProgress.level,
                  totalXp: res.levelProgress.totalXp,
                }
              : res.user,
            progression: {
              ...prev.progression,
              status: 'READY',
              loaded: true,
              error: null,
              totalXp: res.levelProgress.totalXp,
              levelProgress: res.levelProgress,
              stats: res.stats,
              unlockedBadges: res.unlockedBadges,
              history: nextHistory,
              learning: res.learning,
              lastMatchResult: matchedHistoryEntry &&
                matchedHistoryEntry.matchId !== prev.progression.lastMatchResult?.matchId
                ? {
                    matchId: matchedHistoryEntry.matchId,
                    userId: res.user.userId,
                    outcome: matchedHistoryEntry.result,
                    xpBreakdown: matchedHistoryEntry.xpBreakdown,
                    levelProgress: res.levelProgress,
                  }
                : prev.progression.lastMatchResult,
              updatedAtMs: Date.now(),
            },
          };
        });
      } catch (err) {
        if (disposed || myGen !== sessionGeneration || mySeq !== progressionRequestSeq) {
          return;
        }
        setState((prev) => ({
          ...prev,
          progression: {
            ...prev.progression,
            status: 'ERROR',
            error:
              err instanceof Error
                ? err.message
                : 'Could not load Online 1v1 progression.',
          },
        }));
      } finally {
        if (inFlightProgressionSeq === mySeq) {
          inFlightProgressionPromise = null;
          if (!disposed && myGen === sessionGeneration) scheduleReconciliation();
        }
      }
    })();

    inFlightProgressionSeq = mySeq;
    inFlightProgressionPromise = task;
    return task;
  }

  async function refreshFriends(): Promise<void> {
    if (!token) return;
    try {
      const overview = await apiFetch<{
        friends: OnlineFriendSummary[];
        incomingRequests: OnlineFriendRequest[];
        outgoingRequests: OnlineFriendRequest[];
        roomInvitations: OnlineRoomInvitation[];
      }>('/api/friends');
      setState((prev) => ({
        ...prev,
        friends: overview.friends,
        incomingRequests: overview.incomingRequests,
        outgoingRequests: overview.outgoingRequests,
        roomInvitations: overview.roomInvitations,
      }));
    } catch {
      // Non-fatal; next presence or refresh restores
    }
  }

  function connectSocket(authToken: string): Promise<void> {
    if (socket) {
      matchBridge.detachSocket();
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }

    return new Promise((resolve) => {
      const socketOptions = {
        auth: { token: authToken },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 3000,
        timeout: 4000,
      };
      const client = options?.socketFactory
        ? options.socketFactory(serverUrl, socketOptions)
        : io(serverUrl, socketOptions);
      socket = client;
      matchBridge.attachSocket(client);

      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      client.on('connect', () => {
        clearRetryTimer();
        clearReconnectCountdownTimer();
        retryDelayMs = 3000;
        const wasMatchReconnecting = matchBridge.getState().reconnecting;
        const pendingMatchId = matchBridge.getState().matchId ?? undefined;
        setState((prev) => ({ ...prev, status: 'CONNECTED', error: null }));
        void refreshFriends();
        if (
          settled ||
          wasMatchReconnecting ||
          !state.progression.loaded ||
          state.progression.status === 'ERROR'
        ) {
          void refreshProgression();
        }
        client.emit('room:get_state', (ack: SocketAck<{ room: OnlineRoomSnapshot | null }>) => {
          if (ack && ack.ok) {
            setState((prev) => ({ ...prev, activeRoom: ack.room }));
          }
        });
        if (wasMatchReconnecting) {
          void matchBridge.reconnectMatch(pendingMatchId).then((res) => {
            if (!res.ok) {
              setState((prev) => ({ ...prev, error: res.error.message }));
            }
          });
        }
        finish();
      });

      client.on('connect_error', () => {
        if (matchBridge.getState().reconnecting) {
          setState((prev) => ({ ...prev, status: 'DISCONNECTED' }));
        } else {
          setState((prev) => ({ ...prev, status: 'UNAVAILABLE' }));
          scheduleBootstrapRetry();
        }
        finish();
      });

      client.on('disconnect', (reason: string) => {
        const active = matchBridge.getState();
        if (
          reason !== 'io client disconnect' &&
          (active.phase === 'COUNTDOWN' || active.phase === 'RACING')
        ) {
          matchBridge.handleTransientDisconnect(Date.now());
          ensureReconnectCountdownTimer();
          setState((prev) => ({
            ...prev,
            status: 'DISCONNECTED',
          }));
          return;
        }
        matchBridge.handleDisconnect();
        setState((prev) => ({
          ...prev,
          status: prev.user ? 'DISCONNECTED' : 'UNAVAILABLE',
        }));
      });

      client.on('presence:update', (data: { userId: string; status: OnlineFriendStatus }) => {
        setState((prev) => ({
          ...prev,
          friends: prev.friends.map((f) =>
            f.userId === data.userId ? { ...f, status: data.status } : f,
          ),
        }));
      });

      client.on('friends:updated', () => {
        void refreshFriends();
      });

      client.on('room:state', (data: { room: OnlineRoomSnapshot }) => {
        setState((prev) => {
          const active = prev.activeMatch;
          const roomClosedParticipant =
            active.phase === 'FINISHED' &&
            active.rematch &&
            active.rematch.status === 'REQUESTED' &&
            data.room.participants.length < 2;
          return {
            ...prev,
            activeRoom: data.room,
            activeMatch: roomClosedParticipant
              ? {
                  ...active,
                  rematch: {
                    ...active.rematch!,
                    status: 'CANCELLED',
                    reason: 'PLAYER_LEFT',
                    expiresAtMs: null,
                    remainingMs: 0,
                  },
                }
              : active,
          };
        });
      });

      client.on('room:closed', (data: { roomId?: string; reason?: string }) => {
        const currentRoomId = state.activeRoom?.roomId ?? matchBridge.getState().roomId;
        if (data.roomId && currentRoomId && currentRoomId !== data.roomId) {
          return;
        }
        matchBridge.handleRoomClosed();
        setState((prev) => ({
          ...prev,
          activeRoom: null,
          notice:
            data.reason === 'HOST_LEFT' ? 'Room closed because the host left.' : 'Room closed.',
        }));
      });

      client.on('room:invite_received', (data: { invitation: OnlineRoomInvitation }) => {
        setState((prev) => ({
          ...prev,
          roomInvitations: [
            data.invitation,
            ...prev.roomInvitations.filter((i) => i.inviteId !== data.invitation.inviteId),
          ],
          notice: `${data.invitation.sender.username} invited you to race (${data.invitation.roomCode}).`,
        }));
      });

      client.on('room:invite_cancelled', () => {
        void refreshFriends();
      });

      client.on('room:invite_declined', () => {
        setState((prev) => ({ ...prev, notice: 'Room invitation was declined.' }));
        void refreshFriends();
      });
    });
  }

  async function bootstrapSession(initialProfile?: {
    readonly username?: string;
    readonly appearance?: CharacterAppearance;
  }): Promise<void> {
    if (initialProfile !== undefined) {
      lastBootstrapProfile = initialProfile;
    }
    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    disposed = false;
    clearRetryTimer();

    bootstrapPromise = (async () => {
      setState((prev) => ({ ...prev, status: 'CONNECTING', error: null }));
      try {
        let user: OnlineUserProfile | null = null;
        if (token) {
          try {
            const me = await apiFetch<{ user: OnlineUserProfile }>('/api/auth/me');
            user = me.user;
          } catch (err) {
            const isExplicitUnauthorized =
              err instanceof ApiHttpError && err.status === 401;
            if (!isExplicitUnauthorized) {
              // Preserve existing stored token across temporary outages, timeouts, and 5xx errors
              throw err;
            }
            token = null;
            sessionGeneration += 1;
            progressionRequestSeq += 1;
            inFlightProgressionPromise = null;
            appliedFinishedMatchIds.clear();
            resetReconciliation();
            clearStoredSession(storage);
            setState((prev) => ({
              ...prev,
              user: null,
              progression: createEmptyOnlineProgressionState(),
            }));
          }
        }

        if (!user) {
          let created: { token: string; user: OnlineUserProfile };
          try {
            created = await apiFetch<{ token: string; user: OnlineUserProfile }>(
              '/api/auth/guest',
              {
                method: 'POST',
                body: JSON.stringify(initialProfile ?? {}),
              },
            );
          } catch (err) {
            const isUsernameTaken =
              err instanceof ApiHttpError &&
              (err.status === 409 || err.code === 'USERNAME_TAKEN') &&
              Boolean(initialProfile?.username);
            if (!isUsernameTaken) {
              throw err;
            }
            // Only allocate a unique handle if the requested username is already taken
            created = await apiFetch<{ token: string; user: OnlineUserProfile }>(
              '/api/auth/guest',
              {
                method: 'POST',
                body: JSON.stringify(
                  initialProfile?.appearance ? { appearance: initialProfile.appearance } : {},
                ),
              },
            );
          }
          token = created.token;
          user = created.user;
          saveStoredSession(storage, { token: created.token, userId: created.user.userId });
        }

        setState((prev) => ({ ...prev, user }));
        await Promise.all([
          connectSocket(token!),
          refreshProgression(),
        ]);
        await refreshFriends();
      } catch {
        setState((prev) => ({ ...prev, status: 'UNAVAILABLE' }));
        scheduleBootstrapRetry();
      } finally {
        bootstrapPromise = null;
      }
    })();

    return bootstrapPromise;
  }

  async function syncProfile(updates: {
    readonly username?: string;
    readonly appearance?: CharacterAppearance;
  }): Promise<void> {
    if (!token || state.status !== 'CONNECTED') return;
    try {
      const res = await apiFetch<{ user: OnlineUserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setState((prev) => ({ ...prev, user: res.user, error: null }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to sync online profile.',
      }));
    }
  }

  async function sendFriendRequest(
    target: string,
  ): Promise<{ readonly ok: boolean; readonly message: string }> {
    try {
      const res = await apiFetch<{ recipient: OnlineUserProfile }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ target }),
      });
      const msg = `Friend request sent to ${res.recipient.username}.`;
      setState((prev) => ({ ...prev, notice: msg, error: null }));
      await refreshFriends();
      return { ok: true, message: msg };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not send friend request.';
      setState((prev) => ({ ...prev, error: message }));
      return { ok: false, message };
    }
  }

  async function respondFriendRequest(
    requesterId: string,
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<{ readonly ok: boolean; readonly message: string }> {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requesterId, action }),
      });
      const msg = action === 'ACCEPT' ? 'Friend request accepted.' : 'Friend request declined.';
      setState((prev) => ({ ...prev, notice: msg, error: null }));
      await refreshFriends();
      return { ok: true, message: msg };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not respond to request.';
      setState((prev) => ({ ...prev, error: message }));
      return { ok: false, message };
    }
  }

  async function createRoom(difficulty: Difficulty = 'medium'): Promise<OnlineRoomSnapshot | null> {
    const res = await emitSocketAck<{ room: OnlineRoomSnapshot }>('room:create', { difficulty });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      return null;
    }
    setState((prev) => ({
      ...prev,
      activeRoom: res.room,
      notice: `1v1 room created · Code: ${res.room.roomCode}`,
      error: null,
    }));
    return res.room;
  }

  async function joinRoomByCode(roomCode: string): Promise<OnlineRoomSnapshot | null> {
    const res = await emitSocketAck<{ room: OnlineRoomSnapshot }>('room:join', { roomCode });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      return null;
    }
    setState((prev) => ({
      ...prev,
      activeRoom: res.room,
      notice: `Joined room ${res.room.roomCode}.`,
      error: null,
    }));
    return res.room;
  }

  async function inviteFriendToRoom(recipientId: string): Promise<boolean> {
    if (!state.activeRoom) {
      const room = await createRoom('medium');
      if (!room) return false;
    }
    const res = await emitSocketAck<{ inviteId: string }>('room:invite_friend', { recipientId });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      return false;
    }
    setState((prev) => ({ ...prev, notice: '1v1 room invitation sent.', error: null }));
    await refreshFriends();
    return true;
  }

  async function respondRoomInvite(
    inviteId: string,
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<OnlineRoomSnapshot | null> {
    const res = await emitSocketAck<{
      room: OnlineRoomSnapshot | null;
      status: 'ACCEPTED' | 'DECLINED';
    }>('room:respond_invite', { inviteId, action });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      await refreshFriends();
      return null;
    }
    setState((prev) => ({
      ...prev,
      activeRoom: res.room ?? prev.activeRoom,
      roomInvitations: prev.roomInvitations.filter((i) => i.inviteId !== inviteId),
      notice: res.status === 'ACCEPTED' ? 'Joined 1v1 room.' : 'Room invitation declined.',
      error: null,
    }));
    return res.room;
  }

  async function setReady(ready: boolean): Promise<void> {
    const res = await emitSocketAck<{ room: OnlineRoomSnapshot }>('room:set_ready', { ready });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      return;
    }
    setState((prev) => ({ ...prev, activeRoom: res.room, error: null }));
  }

  async function setRoomDifficulty(difficulty: Difficulty): Promise<void> {
    const res = await emitSocketAck<{ room: OnlineRoomSnapshot }>('room:set_difficulty', {
      difficulty,
    });
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
      return;
    }
    setState((prev) => ({ ...prev, activeRoom: res.room, error: null }));
  }

  async function leaveRoom(): Promise<void> {
    await emitSocketAck('room:leave');
    matchBridge.handleRoomClosed();
    setState((prev) => ({ ...prev, activeRoom: null, error: null }));
  }

  async function startMatch(
    roomId?: string,
  ): Promise<OnlineSocketAck<{ match: OnlineStartMatchResult }>> {
    const res = await matchBridge.startMatch(roomId ?? state.activeRoom?.roomId);
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
    } else {
      setState((prev) => ({ ...prev, error: null }));
    }
    return res;
  }

  async function requestRematch(): Promise<OnlineSocketAck<OnlineRematchActionResult>> {
    const res = await matchBridge.requestRematch();
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
    } else {
      setState((prev) => ({ ...prev, error: null }));
    }
    return res;
  }

  async function respondRematch(
    action: 'ACCEPT' | 'DECLINE',
  ): Promise<OnlineSocketAck<OnlineRematchActionResult>> {
    const res = await matchBridge.respondRematch(action);
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
    } else {
      setState((prev) => ({ ...prev, error: null }));
    }
    return res;
  }

  async function sendMatchInput(
    input: PlayerInput,
    options?: { readonly acknowledge?: boolean },
  ): Promise<OnlineSocketAck<{ accepted: true }> | boolean> {
    return matchBridge.sendInput(input, options);
  }

  async function submitMatchAnswer(
    optionIndex: number,
    checkpointIndex?: number,
  ): Promise<OnlineSocketAck<OnlineSubmitAnswerAck>> {
    const res = await matchBridge.submitAnswer(optionIndex, checkpointIndex);
    if (!res.ok) {
      setState((prev) => ({ ...prev, error: res.error.message }));
    } else {
      setState((prev) => ({ ...prev, error: null }));
    }
    return res;
  }

  function clearActiveMatch(): void {
    matchBridge.reset();
  }

  function clearFeedback(): void {
    setState((prev) => ({ ...prev, notice: null, error: null }));
  }

  function disconnect(): void {
    disposed = true;
    sessionGeneration += 1;
    progressionRequestSeq += 1;
    inFlightProgressionPromise = null;
    appliedFinishedMatchIds.clear();
    resetReconciliation();
    clearRetryTimer();
    clearReconnectCountdownTimer();
    if (socket) {
      matchBridge.detachSocket();
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    matchBridge.reset();
    setState(() => INITIAL_ONLINE_STATE);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    bootstrapSession,
    refreshProgression,
    refreshFriends,
    syncProfile,
    sendFriendRequest,
    respondFriendRequest,
    createRoom,
    joinRoomByCode,
    inviteFriendToRoom,
    respondRoomInvite,
    setReady,
    setRoomDifficulty,
    leaveRoom,
    startMatch,
    requestRematch,
    respondRematch,
    sendMatchInput,
    submitMatchAnswer,
    clearActiveMatch,
    clearFeedback,
    disconnect,
  };
}

export const onlineStore: OnlineStore = createOnlineStore();

export function useOnlineState(): OnlineState {
  return useSyncExternalStore(
    onlineStore.subscribe,
    onlineStore.getState,
    onlineStore.getState,
  );
}
