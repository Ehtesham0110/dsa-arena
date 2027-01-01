import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEVEL_REWARD_MILESTONES,
  MAX_MATCH_HISTORY_RECORDS,
  createEmptyLearningAnalytics,
  createEmptyProgressionStats,
  getLevelProgress,
} from '@dsa-arena/shared';
import type { SanitizedOnlineMatchSnapshot } from '@dsa-arena/shared';
import type { StorageLike } from '../profile';
import { progressionStore } from '../progression';
import { ONLINE_SESSION_STORAGE_KEY, createEmptyOnlineProgressionState, createOnlineStore } from './onlineStore';
import type {
  OnlineMatchFinishedPayload,
  OnlineMatchInitPayload,
  OnlineProgressionApiResponse,
  OnlineState,
  OnlineUserProfile,
} from './onlineTypes';

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeFakeUser(overrides?: Partial<OnlineUserProfile>): OnlineUserProfile {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    username: 'ONLINE_RACER',
    friendCode: 'DSA-PROG99',
    level: 2,
    totalXp: 130,
    appearance: {
      primaryColor: '#2563eb',
      accentColor: '#67e8f9',
      visorColor: '#0f172a',
      accessory: 'fin',
    },
    ...overrides,
  };
}

function makeFakeProgressionApi(
  overrides?: Partial<OnlineProgressionApiResponse>,
): OnlineProgressionApiResponse {
  const totalXp = overrides?.levelProgress?.totalXp ?? overrides?.user?.totalXp ?? 130;
  return {
    user: makeFakeUser({ totalXp, level: getLevelProgress(totalXp).level }),
    levelProgress: getLevelProgress(totalXp),
    stats: {
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 5,
      totalQuestionsAttempted: 5,
      totalCorrectAnswers: 5,
      accuracyPercent: 100,
    },
    unlockedBadges: ['badge-starter'],
    history: [
      {
        matchId: 'online-match-1',
        startedAt: '2026-12-30T10:00:00.000Z',
        completedAt: '2026-12-30T10:02:00.000Z',
        mode: 'ONLINE_HUMAN',
        difficulty: 'medium',
        courseProfile: 'full',
        finishReason: 'RACE_FINISH',
        result: 'WIN',
        completionTimeSeconds: 95.5,
        durationSeconds: 95.5,
        gatesCleared: 5,
        checkpointCount: 5,
        questionsAttempted: 5,
        correctAnswers: 5,
        heartsRemaining: 3,
        xpAwarded: 130,
        xpBreakdown: {
          correctAnswerXp: 50,
          completionXp: 30,
          victoryBonusXp: 50,
          totalXp: 130,
        },
        opponent: {
          userId: '22222222-2222-4222-8222-222222222222',
          username: 'RIVAL_BOT',
          outcome: 'LOSS',
        },
        questionOutcomes: [],
      },
    ],
    learning: createEmptyLearningAnalytics(),
    ...overrides,
  };
}

function makeFakeSocket() {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  const sock = {
    connected: false,
    on(event: string, fn: (...args: unknown[]) => void) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
      return sock;
    },
    off(event: string, fn?: (...args: unknown[]) => void) {
      if (!fn) {
        handlers.delete(event);
      } else {
        handlers.set(
          event,
          (handlers.get(event) ?? []).filter((f) => f !== fn),
        );
      }
      return sock;
    },
    emit: vi.fn((event: string, ...args: unknown[]) => {
      if (event === 'room:get_state' && typeof args[0] === 'function') {
        (args[0] as (ack: unknown) => void)({ ok: true, room: null });
      }
    }),
    removeAllListeners() {
      handlers.clear();
      return sock;
    },
    disconnect: vi.fn(() => {
      sock.connected = false;
    }),
    trigger(event: string, ...args: unknown[]) {
      for (const fn of [...(handlers.get(event) ?? [])]) {
        fn(...args);
      }
    },
  };
  return sock;
}

function makeFinishedSanitizedSnapshot(
  matchId: string,
  winnerId: 'player1' | 'player2' | null = 'player1',
  finishReason: 'RACE_FINISH' | 'DISCONNECT_FORFEIT' | 'DRAW' = 'RACE_FINISH',
): SanitizedOnlineMatchSnapshot {
  const makePlayer = (id: 'player1' | 'player2') => ({
    id,
    label: id === 'player1' ? 'ONLINE_RACER' : 'OPPONENT_ACE',
    position: { x: id === 'player1' ? -3.5 : 3.5, y: 0, z: -685 },
    worldPosition: { x: id === 'player1' ? -3.5 : 3.5, y: 0, z: -685 },
    headingRadians: 0,
    velocityY: 0,
    velocityZ: 0,
    isGrounded: true,
    fallPhase: 'NONE' as const,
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
    status: 'FINISHED' as const,
    currentCheckpointIndex: 5,
    checkpoints: Array.from({ length: 5 }, (_, idx) => ({
      checkpointIndex: idx,
      status: 'UNLOCKED' as const,
      timeRemainingSeconds: 10,
      cooldownRemainingSeconds: 0,
      attempts: 1,
      timedOutCount: 0,
      lastSelectedOptionIndex: 0,
      feedback: { kind: 'UNLOCKED' as const, message: 'Solved', explanation: 'Exp' },
    })),
    activePuzzle: null,
    finishTimeSeconds: id === 'player1' ? 95.5 : 104.2,
  });

  return {
    matchId,
    phase: 'FINISHED',
    tick: 1200,
    elapsedSeconds: 95.5,
    difficulty: 'medium',
    player2Mode: 'ONLINE_HUMAN',
    courseProfile: 'full',
    checkpointCount: 5,
    trackSeed: 42,
    status: 'FINISHED',
    finishReason,
    winnerId,
    players: {
      player1: makePlayer('player1'),
      player2: makePlayer('player2'),
    },
    disclosures: [],
  };
}

function makeOnlineInitPayload(matchId: string): OnlineMatchInitPayload {
  const user = makeFakeUser();
  return {
    matchId,
    roomId: 'room-prog-1',
    difficulty: 'medium',
    courseProfile: 'full',
    trackSeed: 42,
    countdownMs: 0,
    countdownRemainingMs: 0,
    serverTimeMs: 1000,
    startAtServerMs: 1000,
    localPlayerId: 'player1',
    players: {
      player1: {
        userId: user.userId,
        username: user.username,
        friendCode: user.friendCode,
        level: user.level,
        slot: 'player1',
        appearance: user.appearance,
      },
      player2: {
        userId: '22222222-2222-4222-8222-222222222222',
        username: 'OPPONENT_ACE',
        friendCode: 'DSA-OPP222',
        level: 1,
        slot: 'player2',
        appearance: user.appearance,
      },
    },
    snapshot: {
      ...makeFinishedSanitizedSnapshot(matchId),
      phase: 'RACING',
      status: 'RACING',
      finishReason: null,
      winnerId: null,
    },
  };
}

function decodeHtml(html: string): string {
  return html
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 2.4.3: Frontend Online Progression Integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('hydrates Online progression after session restoration, coalesces concurrent requests, and ignores stale API responses', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify({
        token: 'jwt-valid-token',
        userId: '11111111-1111-4111-8111-111111111111',
      }),
    });
    const fakeSock = makeFakeSocket();
    let resolveSlowProg!: (r: Response) => void;
    let progCallCount = 0;

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/me')) {
        return jsonResponse({ user: makeFakeUser({ totalXp: 130, level: 2 }) });
      }
      if (url.endsWith('/api/progression')) {
        progCallCount += 1;
        if (progCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveSlowProg = resolve;
          });
        }
        return jsonResponse(
          makeFakeProgressionApi({
            user: makeFakeUser({ totalXp: 260, level: 3 }),
            levelProgress: getLevelProgress(260),
            unlockedBadges: ['badge-starter'],
          }),
        );
      }
      if (url.endsWith('/api/friends')) {
        return jsonResponse({
          friends: [],
          incomingRequests: [],
          outgoingRequests: [],
          roomInvitations: [],
        });
      }
      return jsonResponse({}, 404);
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        setTimeout(() => {
          fakeSock.connected = true;
          fakeSock.trigger('connect');
        }, 5);
        return fakeSock as never;
      },
    });

    const aiXpBefore = progressionStore.getSnapshot().levelProgress.totalXp;
    const bootPromise = store.bootstrapSession();
    await new Promise((r) => setTimeout(r, 15));

    // Only ONE /api/progression call even though connect event also triggers refreshProgression
    expect(progCallCount).toBe(1);
    expect(store.getState().progression.status).toBe('LOADING');

    // Force a newer refresh -> supersedes slow call #1
    const fastRefresh = store.refreshProgression({ force: true });
    await fastRefresh;
    expect(progCallCount).toBe(2);
    expect(store.getState().progression.status).toBe('READY');
    expect(store.getState().progression.totalXp).toBe(260);
    expect(store.getState().progression.levelProgress.level).toBe(3);

    // Late stale response #1 resolves with older XP (130) -> MUST be ignored!
    resolveSlowProg(jsonResponse(makeFakeProgressionApi()));
    await bootPromise;
    await new Promise((r) => setTimeout(r, 5));

    expect(store.getState().progression.totalXp).toBe(260);
    expect(store.getState().progression.levelProgress.level).toBe(3);
    // AI localStorage progression remains completely untouched
    expect(progressionStore.getSnapshot().levelProgress.totalXp).toBe(aiXpBefore);
  });

  it('handles Online API error states cleanly and updates without duplicating rewards on match:finished, duplicates, or reconnects', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify({
        token: 'jwt-valid-token',
        userId: '11111111-1111-4111-8111-111111111111',
      }),
    });
    const fakeSock = makeFakeSocket();
    let failProgressionApi = true;

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/me')) {
        return jsonResponse({ user: makeFakeUser({ totalXp: 0, level: 1 }) });
      }
      if (url.endsWith('/api/progression')) {
        if (failProgressionApi) {
          return jsonResponse({ error: { message: 'Database unavailable' } }, 503);
        }
        return jsonResponse(
          makeFakeProgressionApi({
            user: makeFakeUser({ totalXp: 130, level: 2 }),
            levelProgress: getLevelProgress(130),
          }),
        );
      }
      if (url.endsWith('/api/friends')) {
        return jsonResponse({
          friends: [],
          incomingRequests: [],
          outgoingRequests: [],
          roomInvitations: [],
        });
      }
      return jsonResponse({}, 404);
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        setTimeout(() => {
          fakeSock.connected = true;
          fakeSock.trigger('connect');
        }, 5);
        return fakeSock as never;
      },
    });

    await store.bootstrapSession();
    await new Promise((r) => setTimeout(r, 15));

    expect(store.getState().progression.status).toBe('ERROR');
    expect(store.getState().progression.loaded).toBe(false);
    expect(store.getState().progression.error).toContain('Database unavailable');

    // Match starts & finishes with authoritative progression on match:finished
    fakeSock.trigger('match:init', makeOnlineInitPayload('online-match-1'));

    const finishedPayload: OnlineMatchFinishedPayload = {
      matchId: 'online-match-1',
      roomId: 'room-prog-1',
      serverTimeMs: 96_000,
      elapsedSeconds: 95.5,
      finishReason: 'RACE_FINISH',
      winnerId: 'player1',
      localPlayerId: 'player1',
      players: makeOnlineInitPayload('online-match-1').players,
      snapshot: makeFinishedSanitizedSnapshot('online-match-1', 'player1', 'RACE_FINISH'),
      progression: {
        matchId: 'online-match-1',
        userId: '11111111-1111-4111-8111-111111111111',
        slot: 'player1',
        outcome: 'WIN',
        xpBreakdown: {
          correctAnswerXp: 50,
          completionXp: 30,
          victoryBonusXp: 50,
          totalXp: 130,
        },
        previousTotalXp: 0,
        newTotalXp: 130,
        previousLevel: 1,
        newLevel: 2,
        leveledUp: true,
        levelProgress: getLevelProgress(130),
        newlyUnlockedBadges: [LEVEL_REWARD_MILESTONES[0]],
        unlockedBadges: ['badge-starter'],
        stats: {
          totalMatches: 1,
          wins: 1,
          losses: 0,
          draws: 0,
          totalGatesCleared: 5,
          totalQuestionsAttempted: 5,
          totalCorrectAnswers: 5,
          accuracyPercent: 100,
        },
        credited: true,
        alreadyCredited: false,
      },
    };

    fakeSock.trigger('match:finished', {
      ...finishedPayload,
      progression: { ...finishedPayload.progression!, credited: false, alreadyCredited: false },
    });
    expect(store.getState().progression.lastMatchResult).toBeNull();
    expect(store.getState().progression.totalXp).toBe(0);

    failProgressionApi = false;
    fakeSock.trigger('match:finished', finishedPayload);
    await new Promise((r) => setTimeout(r, 15));

    expect(store.getState().progression.totalXp).toBe(130);
    expect(store.getState().progression.levelProgress.level).toBe(2);
    expect(store.getState().progression.unlockedBadges).toEqual(['badge-starter']);
    expect(store.getState().progression.history).toHaveLength(1);
    expect(store.getState().user?.totalXp).toBe(130);
    expect(store.getState().user?.level).toBe(2);

    fetchMock.mockResolvedValueOnce(jsonResponse(makeFakeProgressionApi({
      levelProgress: getLevelProgress(0),
      stats: createEmptyProgressionStats(),
      history: [],
      unlockedBadges: [],
    })));
    await store.refreshProgression({ force: true });
    expect(store.getState().progression.totalXp).toBe(130);
    expect(store.getState().progression.history).toHaveLength(1);

    // Duplicate match:finished event (e.g., reconnect replay) does not double apply or inflate stats
    fakeSock.trigger('match:finished', {
      ...finishedPayload,
      progression: {
        ...finishedPayload.progression!,
        newTotalXp: 999,
      },
    });
    expect(store.getState().progression.totalXp).toBe(130);
    expect(store.getState().progression.stats.totalMatches).toBe(1);
  });

  it('never calculates Online XP locally on delayed persistence and reconciles cleanly via API retry', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify({
        token: 'jwt-valid-token',
        userId: '11111111-1111-4111-8111-111111111111',
      }),
    });
    const fakeSock = makeFakeSocket();
    let apiRecovered = false;

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/me')) {
        return jsonResponse({ user: makeFakeUser({ totalXp: 0, level: 1 }) });
      }
      if (url.endsWith('/api/progression')) {
        if (!apiRecovered) {
          return jsonResponse({ error: { message: 'Persistence delayed' } }, 503);
        }
        return jsonResponse(
          makeFakeProgressionApi({
            user: makeFakeUser({ totalXp: 80, level: 1 }),
            levelProgress: getLevelProgress(80),
            unlockedBadges: [],
            history: [
              {
                ...makeFakeProgressionApi().history[0],
                matchId: 'online-delayed-1',
                finishReason: 'DISCONNECT_FORFEIT',
                xpAwarded: 80,
                xpBreakdown: {
                  correctAnswerXp: 0,
                  completionXp: 30,
                  victoryBonusXp: 50,
                  totalXp: 80,
                },
              },
            ],
          }),
        );
      }
      return jsonResponse({
        friends: [],
        incomingRequests: [],
        outgoingRequests: [],
        roomInvitations: [],
      });
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        setTimeout(() => {
          fakeSock.connected = true;
          fakeSock.trigger('connect');
        }, 5);
        return fakeSock as never;
      },
    });

    await store.bootstrapSession();
    fakeSock.trigger('match:init', makeOnlineInitPayload('online-delayed-1'));
    // match:finished arrives with progression: null (delayed DB write)
    fakeSock.trigger('match:finished', {
      matchId: 'online-delayed-1',
      roomId: 'room-prog-1',
      serverTimeMs: 40_000,
      elapsedSeconds: 40,
      finishReason: 'DISCONNECT_FORFEIT',
      winnerId: 'player1',
      localPlayerId: 'player1',
      players: makeOnlineInitPayload('online-delayed-1').players,
      snapshot: makeFinishedSanitizedSnapshot('online-delayed-1', 'player1', 'DISCONNECT_FORFEIT'),
      progression: null,
    } satisfies OnlineMatchFinishedPayload);

    await new Promise((r) => setTimeout(r, 15));
    // Must stay 0 / unconfirmed until server confirms via API
    expect(store.getState().progression.lastMatchResult).toBeNull();
    expect(store.getState().progression.totalXp).toBe(0);

    // The first successful response can still predate the reward.
    fetchMock.mockResolvedValueOnce(jsonResponse(makeFakeProgressionApi({
      user: makeFakeUser({ totalXp: 0, level: 1 }),
      levelProgress: getLevelProgress(0),
      stats: createEmptyProgressionStats(),
      history: [],
      unlockedBadges: [],
    })));
    await store.refreshProgression({ force: true });
    expect(store.getState().progression.lastMatchResult).toBeNull();
    apiRecovered = true;
    await vi.waitFor(() => expect(store.getState().progression.totalXp).toBe(80), { timeout: 3000 });
    expect(store.getState().progression.status).toBe('READY');
    expect(store.getState().progression.totalXp).toBe(80);
    expect(store.getState().progression.lastMatchResult?.matchId).toBe('online-delayed-1');
    expect(store.getState().progression.lastMatchResult?.xpBreakdown.totalXp).toBe(80);

    apiRecovered = false;
    fakeSock.trigger('disconnect', 'transport close');
    fakeSock.trigger('connect');
    await vi.waitFor(() => expect(store.getState().progression.status).toBe('ERROR'));
    expect(store.getState().progression.totalXp).toBe(80);
    apiRecovered = true;
    fakeSock.trigger('connect');
    await vi.waitFor(() => expect(store.getState().progression.status).toBe('READY'));
    store.disconnect();
    expect(store.getState().progression.loaded).toBe(false);
    await store.bootstrapSession();
    expect(store.getState().progression.totalXp).toBe(80);
    expect(store.getState().progression.history).toHaveLength(1);
  });

  it('renders separate Online vs AI progression in Lobby, Garage, VictoryOverlay, and combined MatchHistoryDrawer filters without leaking secrets', async () => {
    vi.resetModules();

    const aiStorage = createMemoryStorage({
      'dsa-arena.progression.v1': JSON.stringify({
        version: 1,
        totalXp: 40,
        rewardedMatchIds: ['ai-local-1'],
        history: [
          {
            matchId: 'ai-local-1',
            completedAt: '2026-12-29T10:00:00.000Z',
            mode: 'AUTO_RIVAL',
            difficulty: 'easy',
            result: 'DRAW',
            completionTimeSeconds: 22.1,
            gatesCleared: 1,
            checkpointCount: 5,
            questionsAttempted: 2,
            correctAnswers: 1,
            xpAwarded: 40,
            xpBreakdown: {
              correctAnswerXp: 10,
              completionXp: 30,
              victoryBonusXp: 0,
              totalXp: 40,
            },
          },
        ],
        stats: {
          totalMatches: 1,
          wins: 0,
          losses: 0,
          draws: 1,
          totalGatesCleared: 1,
          totalQuestionsAttempted: 2,
          totalCorrectAnswers: 1,
          accuracyPercent: 50,
        },
      }),
    });

    vi.stubGlobal('window', { localStorage: aiStorage });

    const confirmedOnlineResult: OnlineMatchFinishedPayload['progression'] = {
      matchId: 'online-match-win-1',
      userId: '11111111-1111-4111-8111-111111111111',
      slot: 'player1',
      outcome: 'WIN',
      xpBreakdown: {
        correctAnswerXp: 50,
        completionXp: 30,
        victoryBonusXp: 50,
        totalXp: 130,
      },
      previousTotalXp: 0,
      newTotalXp: 130,
      previousLevel: 1,
      newLevel: 2,
      leveledUp: true,
      levelProgress: getLevelProgress(130),
      newlyUnlockedBadges: [LEVEL_REWARD_MILESTONES[0]],
      unlockedBadges: ['badge-starter'],
      stats: {
        totalMatches: 1,
        wins: 1,
        losses: 0,
        draws: 0,
        totalGatesCleared: 5,
        totalQuestionsAttempted: 5,
        totalCorrectAnswers: 5,
        accuracyPercent: 100,
      },
      credited: true,
      alreadyCredited: false,
    };

    const mockOnlineState: { -readonly [K in keyof OnlineState]: OnlineState[K] } = {
      status: 'CONNECTED',
      user: makeFakeUser({ totalXp: 130, level: 2 }),
      progression: {
        status: 'READY',
        loaded: true,
        error: null,
        totalXp: 130,
        levelProgress: getLevelProgress(130),
        stats: confirmedOnlineResult.stats,
        unlockedBadges: ['badge-starter'],
        history: makeFakeProgressionApi().history,
        learning: createEmptyLearningAnalytics(),
        lastMatchResult: confirmedOnlineResult,
        updatedAtMs: Date.now(),
      },
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      roomInvitations: [],
      activeRoom: null,
      activeMatch: {
        phase: 'FINISHED',
        matchId: 'online-match-win-1',
        roomId: 'room-1',
        difficulty: 'medium',
        courseProfile: 'full',
        trackSeed: 42,
        countdownMs: 0,
        countdownRemainingMs: 0,
        serverTimeMs: 10_000,
        startAtServerMs: 1000,
        localPlayerId: 'player1',
        players: makeOnlineInitPayload('online-match-win-1').players,
        latestSnapshot: makeFinishedSanitizedSnapshot('online-match-win-1', 'player1', 'RACE_FINISH'),
        finishedResult: {
          matchId: 'online-match-win-1',
          roomId: 'room-1',
          serverTimeMs: 96_000,
          elapsedSeconds: 95.5,
          finishReason: 'RACE_FINISH',
          winnerId: 'player1',
          localPlayerId: 'player1',
          players: makeOnlineInitPayload('online-match-win-1').players,
          snapshot: makeFinishedSanitizedSnapshot('online-match-win-1', 'player1', 'RACE_FINISH'),
          progression: confirmedOnlineResult,
        },
        rematch: null,
        connections: null,
        reconnecting: false,
        localReconnectDeadlineMs: null,
        localGraceRemainingMs: 0,
        recoveryNotice: null,
        lastInputSeq: 0,
        pendingAnswerCheckpointIndex: null,
        error: null,
      },
      notice: null,
      error: null,
    };

    vi.doMock('./onlineStore', () => ({
      ONLINE_SESSION_STORAGE_KEY: 'dsa-arena.online-session.v1',
      createEmptyOnlineProgressionState,
      createOnlineStore,
      onlineStore: {
        getState: () => mockOnlineState,
        subscribe: () => () => {},
        refreshProgression: vi.fn(async () => {}),
        requestRematch: vi.fn(),
        respondRematch: vi.fn(),
      },
      useOnlineState: () => mockOnlineState,
    }));

    const uiMatchSnap = {
      matchId: 'online-match-win-1',
      startedAt: '',
      completedAt: '2026-12-30T10:02:00.000Z',
      initialPlayer2Mode: 'ONLINE_HUMAN' as const,
      initialDifficulty: 'medium' as const,
      localPlayerId: 'player1' as const,
      playerAppearances: {},
      status: 'FINISHED' as const,
      finishReason: 'RACE_FINISH' as const,
      seed: 42,
      elapsedSeconds: 95.5,
      countdownRemainingSeconds: 0,
      hasCountdown: false,
      difficulty: 'medium' as const,
      player2Mode: 'ONLINE_HUMAN' as const,
      winnerId: 'player1' as const,
      checkpointCount: 5,
      checkpointPuzzles: [],
      track: {} as never,
      players: {
        player1: {
          ...makeFinishedSanitizedSnapshot('online-match-win-1').players.player1,
          progress: 1,
          timeRemainingSeconds: 0,
          cooldownRemainingSeconds: 0,
          attempts: 1,
          timedOutCount: 0,
          feedback: { kind: 'NONE' as const, message: '' },
          lastUnlockedCheckpoint: null,
          activeCheckpoint: null,
        },
        player2: {
          ...makeFinishedSanitizedSnapshot('online-match-win-1').players.player2,
          progress: 0.8,
          timeRemainingSeconds: 0,
          cooldownRemainingSeconds: 0,
          attempts: 1,
          timedOutCount: 0,
          feedback: { kind: 'NONE' as const, message: '' },
          lastUnlockedCheckpoint: null,
          activeCheckpoint: null,
        },
      },
    };

    vi.doMock('../ui/useMatchSnapshot', () => ({
      useMatchSnapshot: () => uiMatchSnap,
    }));

    const [{ LobbyUI }, { GarageScreen }, { MatchHistoryDrawer }, { VictoryOverlay }, profileMod, progMod] =
      await Promise.all([
        import('../lobby/LobbyUI'),
        import('../lobby/GarageScreen'),
        import('../lobby/MatchHistoryDrawer'),
        import('../ui/VictoryOverlay'),
        import('../profile'),
        import('../progression'),
      ]);
    progMod.progressionStore.reload();

    // 1. Lobby shows separate AI Mode (40 XP, LVL 1) AND Online 1v1 (130 XP, LVL 2 + Circuit Rookie Badge)
    const lobbyHtml = decodeHtml(renderToStaticMarkup(<LobbyUI onPlay={() => {}} />));
    expect(lobbyHtml).toContain('data-testid="lobby-level">LVL 1<');
    expect(lobbyHtml).toContain('40 TOTAL XP');
    expect(lobbyHtml).toContain('data-testid="lobby-online-level">LVL 2<');
    expect(lobbyHtml).toContain('130 ONLINE XP');
    expect(lobbyHtml).toContain('Connected');
    expect(lobbyHtml).not.toContain('lobby-online-offline');

    const synced = mockOnlineState.progression;
    mockOnlineState.progression = createEmptyOnlineProgressionState();
    const waiting = renderToStaticMarkup(<LobbyUI onPlay={() => {}} />);
    expect(waiting).toContain('lobby-online-loading');
    expect(waiting).not.toContain('lobby-online-offline');
    mockOnlineState.progression = synced;

    mockOnlineState.status = 'DISCONNECTED';
    const disconnected = renderToStaticMarkup(<LobbyUI onPlay={() => {}} />);
    expect(disconnected).toContain('Showing last synced stats.');
    expect(disconnected).toContain('130 ONLINE XP');
    mockOnlineState.status = 'CONNECTED';
    expect(lobbyHtml).toContain('Circuit Rookie Badge');
    expect(lobbyHtml).toContain(`History (2)`);

    // 2. Garage shows both AI Mode HUD and Online 1v1 chip separately
    const profile = profileMod.createDefaultProfile();
    const garageHtml = decodeHtml(
      renderToStaticMarkup(
        <GarageScreen
          savedProfile={profile}
          draftAppearance={profile.appearance}
          autoRotate={true}
          onChangeDraftAppearance={() => {}}
          onRotateLeft={() => {}}
          onRotateRight={() => {}}
          onToggleAutoRotate={() => {}}
          onSave={() => ({ ok: true })}
          onResetAppearance={() => {}}
          onBackToLobby={() => {}}
        />,
      ),
    );
    expect(garageHtml).toContain('data-testid="garage-level">LVL 1<');
    expect(garageHtml).toContain('40 XP');
    expect(garageHtml).toContain('data-testid="garage-online-hud"');
    expect(garageHtml).toContain('ONLINE 1V1');
    expect(garageHtml).toContain('LVL 2');
    expect(garageHtml).toContain('130 XP');

    // 3. VictoryOverlay shows confirmed Online XP breakdown, level-up badge, and unlocked Online badge
    const victoryHtml = decodeHtml(renderToStaticMarkup(<VictoryOverlay />));
    expect(victoryHtml).toContain('ONLINE XP EARNED');
    expect(victoryHtml).toContain('data-testid="victory-xp-earned">+130 XP<');
    expect(victoryHtml).toContain('data-testid="victory-levelup-badge">LEVEL UP!<');
    expect(victoryHtml).toContain('data-testid="victory-level">LVL 2<');
    expect(victoryHtml).toContain('130 Online Total XP');
    expect(victoryHtml).toContain('Circuit Rookie Badge');

    // Also verify delayed-persistence pending view shows ZERO XP & Retry when confirmation is absent
    mockOnlineState.progression = {
      ...mockOnlineState.progression,
      status: 'ERROR',
      error: 'Network timeout',
      lastMatchResult: null,
      history: [],
    };
    mockOnlineState.activeMatch = {
      ...mockOnlineState.activeMatch,
      finishedResult: {
        ...mockOnlineState.activeMatch.finishedResult!,
        progression: null,
      },
    };
    const pendingVictoryHtml = decodeHtml(renderToStaticMarkup(<VictoryOverlay />));
    expect(pendingVictoryHtml).toContain('data-testid="victory-online-pending"');
    expect(pendingVictoryHtml).toContain('data-testid="victory-online-retry-btn"');
    expect(pendingVictoryHtml).not.toContain('data-testid="victory-xp-earned"');

    mockOnlineState.progression = { ...mockOnlineState.progression, status: 'READY', error: null };
    const awaiting = renderToStaticMarkup(<VictoryOverlay />);
    expect(awaiting).toContain('victory-online-retry-btn');
    expect(awaiting).not.toContain('data-testid="victory-xp-earned"');

    // Restore mockOnlineState for History Drawer assertions
    mockOnlineState.progression = {
      ...mockOnlineState.progression,
      status: 'READY',
      error: null,
      history: makeFakeProgressionApi().history,
    };

    // 4. MatchHistoryDrawer: All filter shows both AI + Online entries without merging XP
    const allHistHtml = decodeHtml(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} initialFilter="ALL" />),
    );
    expect(allHistHtml).toContain(`2/${MAX_MATCH_HISTORY_RECORDS}`);
    expect(allHistHtml).toContain('history-record-online-match-1');
    expect(allHistHtml).toContain('history-record-ai-local-1');
    expect(allHistHtml).toContain('vs RIVAL_BOT');
    expect(allHistHtml).toContain('40'); // AI XP
    expect(allHistHtml).toContain('130'); // Online XP
    expect(allHistHtml).not.toContain('170'); // NEVER summed into 170 XP!

    // Online 1v1 filter shows only Online entries + Online summary + Online badges
    const onlineOnlyHtml = decodeHtml(
      renderToStaticMarkup(
        <MatchHistoryDrawer isOpen={true} onClose={() => {}} initialFilter="ONLINE" />,
      ),
    );
    expect(onlineOnlyHtml).toContain(`1/${MAX_MATCH_HISTORY_RECORDS}`);
    expect(onlineOnlyHtml).toContain('history-record-online-match-1');
    expect(onlineOnlyHtml).not.toContain('history-record-ai-local-1');
    expect(onlineOnlyHtml).toContain('data-testid="history-online-badges"');

    // AI Mode filter shows only AI entries
    const aiOnlyHtml = decodeHtml(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} initialFilter="AI" />),
    );
    expect(aiOnlyHtml).toContain(`1/${MAX_MATCH_HISTORY_RECORDS}`);
    expect(aiOnlyHtml).toContain('history-record-ai-local-1');
    expect(aiOnlyHtml).not.toContain('history-record-online-match-1');

    // Error state in Online filter renders recoverable retry banner cleanly without substituting AI stats
    mockOnlineState.progression = {
      status: 'ERROR',
      loaded: false,
      error: 'Could not reach progression API',
      totalXp: 0,
      levelProgress: getLevelProgress(0),
      stats: createEmptyProgressionStats(),
      unlockedBadges: [],
      history: [],
      learning: createEmptyLearningAnalytics(),
      lastMatchResult: null,
      updatedAtMs: null,
    };
    const errorOnlineHist = decodeHtml(
      renderToStaticMarkup(
        <MatchHistoryDrawer isOpen={true} onClose={() => {}} initialFilter="ONLINE" />,
      ),
    );
    expect(errorOnlineHist).not.toContain('data-testid="history-empty"');
    expect(errorOnlineHist).toContain('data-testid="history-online-error"');
    expect(errorOnlineHist).toContain('data-testid="history-online-retry-btn"');
    expect(errorOnlineHist).not.toContain('40');
    const onlineDrawer = () => renderToStaticMarkup(
      <MatchHistoryDrawer isOpen onClose={() => {}} initialFilter="ONLINE" />,
    );
    mockOnlineState.progression = { ...synced, status: 'ERROR', error: 'Refresh failed' };
    expect(onlineDrawer()).toContain('Refresh failed');
    expect(onlineDrawer()).toContain('history-record-online-match-1');
    mockOnlineState.progression = { ...createEmptyOnlineProgressionState(), status: 'LOADING' };
    expect(onlineDrawer()).toContain('history-online-loading');
    expect(onlineDrawer()).not.toContain('history-empty');
    mockOnlineState.progression = { ...synced, history: [] };
    expect(onlineDrawer()).toContain('history-empty');
  });
});
