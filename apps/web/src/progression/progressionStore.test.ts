import { describe, expect, it, vi } from 'vitest';
import { createMatchStore } from '../bridge/matchStore';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import type { StorageLike } from '../profile/playerProfile';
import {
  MAX_MATCH_HISTORY_RECORDS,
  PROGRESSION_STORAGE_KEY,
  buildCompletedMatchInput,
  createInitialProgressionState,
  createProgressionStore,
  parseStoredProgression,
} from './index';

const TEST_PUZZLE: PuzzleDefinition = {
  id: 'prog-test-puzzle',
  category: 'COMPLEXITY',
  topic: 'Arrays',
  difficulty: 'easy',
  question: 'What is array index access complexity?',
  options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
  correctOptionIndex: 0,
  explanation: 'Direct memory offset takes O(1).',
  timeLimitSeconds: 20,
};

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function buildCleanObstacleInput(
  store: ReturnType<typeof createMatchStore>,
  playerId: 'player1' | 'player2',
) {
  const r = store.getRenderSnapshot();
  const p = r.players[playerId];
  const staticObs = r.track.obstacles.find(
    (o) =>
      o.kind !== 'MOVING_BARRIER' &&
      o.z < p.position.z &&
      p.position.z - o.z < 3.6,
  );
  const movingObs = r.track.obstacles.find(
    (o) =>
      o.kind === 'MOVING_BARRIER' &&
      o.z < p.position.z &&
      p.position.z - o.z < 3.6,
  );
  return {
    forward: true,
    slide: staticObs?.kind === 'OVERHEAD_BARRIER',
    left: movingObs !== undefined,
    right: false,
    jump: p.isGrounded && staticObs?.kind === 'STATIC_HURDLE',
  };
}

function advancePlayerToCheckpoint(
  store: ReturnType<typeof createMatchStore>,
  playerId: 'player1' | 'player2',
): void {
  for (let i = 0; i < 140; i += 1) {
    const snap = store.getUiSnapshot();
    if (snap.status === 'FINISHED' || snap.players[playerId].status === 'AT_CHECKPOINT') {
      return;
    }
    store.step(0.05, { [playerId]: buildCleanObstacleInput(store, playerId) });
  }
}

function advanceUntilFinished(
  store: ReturnType<typeof createMatchStore>,
  driverPlayerId: 'player1' | 'player2' = 'player1',
): void {
  for (let i = 0; i < 180; i += 1) {
    if (store.getUiSnapshot().status === 'FINISHED') {
      return;
    }
    store.step(0.05, { [driverPlayerId]: buildCleanObstacleInput(store, driverPlayerId) });
  }
}

describe('Milestone 3.5.2: Match Identity, Metadata & Persistent Progression Store', () => {
  it('assigns unique deterministic match IDs across initialize and rematch reset', () => {
    let seq = 0;
    let tick = 0;
    const match = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => `det-match-${++seq}`,
      getTimestamp: () => `2026-12-20T12:00:0${tick++}.000Z`,
    });

    const s1 = match.getUiSnapshot();
    expect(s1.matchId).toBe('det-match-1');
    expect(s1.startedAt).toBe('2026-12-20T12:00:00.000Z');
    expect(s1.completedAt).toBeNull();

    const s2 = match.reset();
    expect(s2.matchId).toBe('det-match-2');
    expect(s2.matchId).not.toBe(s1.matchId);

    const s3 = match.initialize({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });
    expect(s3.matchId).toBe('det-match-3');
    expect(s3.initialPlayer2Mode).toBe('LOCAL_HUMAN');
  });

  it('preserves original match-start mode and difficulty even if toggled mid-match', () => {
    let seq = 0;
    let clock = 10;
    const match = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'hard' },
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => `meta-${++seq}`,
      getTimestamp: () => `2026-12-20T12:00:${String(clock++).padStart(2, '0')}.000Z`,
    });

    // Mid-match toggle to LOCAL_HUMAN changes active control mode, NOT initial attribution
    match.setPlayer2Mode('LOCAL_HUMAN');
    const mid = match.getUiSnapshot();
    expect(mid.player2Mode).toBe('LOCAL_HUMAN');
    expect(mid.initialPlayer2Mode).toBe('AUTO_RIVAL');
    expect(mid.initialDifficulty).toBe('hard');

    // Finish match as Player 1
    match.setKeyState('KeyW', true);
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 0);
    advanceUntilFinished(match);

    const finished = match.getUiSnapshot();
    expect(finished.status).toBe('FINISHED');
    expect(finished.completedAt).not.toBeNull();

    const input = buildCompletedMatchInput(finished);
    expect(input.mode).toBe('AUTO_RIVAL');
    expect(input.difficulty).toBe('hard');
    expect(input.matchId).toBe('meta-1');
  });

  it('records a completed winning match with accurate attempts, correct answers, XP breakdown, and prevents duplicate finish awards', () => {
    let seq = 0;
    let clock = 0;
    const storage = createMemoryStorage();
    const progStore = createProgressionStore({ storage });
    const listener = vi.fn();
    progStore.subscribe(listener);

    const match = createMatchStore({
      checkpointCount: 2,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => `win-match-${++seq}`,
      getTimestamp: () => `2026-12-20T12:01:${String(clock++).padStart(2, '0')}.000Z`,
    });

    match.setKeyState('KeyW', true);
    // Gate 1: 1 wrong + 1 right (2 attempts, 1 correct)
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 2); // wrong
    for (let i = 0; i < 16; i += 1) match.step(0.05);
    match.submitAnswer('player1', 0); // right

    // Gate 2: 1 right (1 attempt, 1 correct)
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 0); // right
    advanceUntilFinished(match);

    const finished = match.getUiSnapshot();
    expect(finished.status).toBe('FINISHED');
    expect(finished.winnerId).toBe('player1');

    // First processing awards XP and persists
    const first = progStore.recordMatchSnapshot(finished);
    expect(first.rewarded).toBe(true);
    expect(first.persisted).toBe(true);
    expect(first.xpBreakdown).toEqual({
      correctAnswerXp: 20, // 2 correct * 10
      completionXp: 30,
      victoryBonusXp: 50,
      totalXp: 100,
    });
    expect(first.record).toMatchObject({
      matchId: 'win-match-1',
      mode: 'LOCAL_HUMAN',
      difficulty: 'medium',
      result: 'WIN',
      gatesCleared: 2,
      checkpointCount: 2,
      questionsAttempted: 3,
      correctAnswers: 2,
      xpAwarded: 100,
    });
    expect(first.record?.completionTimeSeconds).not.toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);

    // Duplicate finish processing for same match is rejected with zero extra XP or notification
    const dup = progStore.recordMatchSnapshot(finished);
    expect(dup.rewarded).toBe(false);
    expect(dup.reason).toBe('ALREADY_REWARDED');
    expect(progStore.getState().totalXp).toBe(100);
    expect(listener).toHaveBeenCalledTimes(1);

    // Reload into a brand-new store instance backed by the same storage
    const reloadedStore = createProgressionStore({ storage });
    expect(reloadedStore.getState().totalXp).toBe(100);
    expect(reloadedStore.getLevelProgress().level).toBe(2);
    expect(reloadedStore.getState().history).toHaveLength(1);
    expect(reloadedStore.getState().stats).toEqual({
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 2,
      totalQuestionsAttempted: 3,
      totalCorrectAnswers: 2,
      accuracyPercent: 67,
    });

    // Replaying the finish event after reload still cannot double-award XP
    const dupAfterReload = reloadedStore.recordMatchSnapshot(finished);
    expect(dupAfterReload.rewarded).toBe(false);
    expect(dupAfterReload.reason).toBe('ALREADY_REWARDED');
    expect(reloadedStore.getState().totalXp).toBe(100);
  });

  it('records a completed losing match honestly when Player 2 wins before Player 1 finishes', () => {
    const storage = createMemoryStorage();
    const progStore = createProgressionStore({ storage });
    const match = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => 'loss-match-1',
      getTimestamp: () => '2026-12-20T12:05:00.000Z',
    });

    // Only Player 2 drives and wins; Player 1 never clears Gate 1
    match.setKeyState('ArrowUp', true);
    advancePlayerToCheckpoint(match, 'player2');
    match.submitAnswer('player2', 0);
    advanceUntilFinished(match, 'player2');

    const finished = match.getUiSnapshot();
    expect(finished.status).toBe('FINISHED');
    expect(finished.winnerId).toBe('player2');
    expect(finished.players.player1.finishTimeSeconds).toBeNull();

    const res = progStore.recordMatchSnapshot(finished);
    expect(res.rewarded).toBe(true);
    expect(res.record).toMatchObject({
      matchId: 'loss-match-1',
      result: 'LOSS',
      completionTimeSeconds: null,
      gatesCleared: 0,
      questionsAttempted: 0,
      correctAnswers: 0,
      xpAwarded: 0,
    });
    expect(progStore.getState().stats).toEqual({
      totalMatches: 1,
      wins: 0,
      losses: 1,
      draws: 0,
      totalGatesCleared: 0,
      totalQuestionsAttempted: 0,
      totalCorrectAnswers: 0,
      accuracyPercent: null,
    });
  });

  it('rejects abandoned / unfinished matches and grants no XP', () => {
    const storage = createMemoryStorage();
    const progStore = createProgressionStore({ storage });
    const match = createMatchStore({
      checkpointCount: 5,
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
    });

    // Player 1 clears Gate 1 then abandons the race
    match.setKeyState('KeyW', true);
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 0);

    const abandoned = match.getUiSnapshot();
    expect(abandoned.status).toBe('RACING');
    const res = progStore.recordMatchSnapshot(abandoned);
    expect(res.rewarded).toBe(false);
    expect(res.reason).toBe('MATCH_INCOMPLETE');
    expect(progStore.getState().totalXp).toBe(0);
    expect(progStore.getState().history).toHaveLength(0);
    expect(storage.getItem(PROGRESSION_STORAGE_KEY)).toBeNull();
  });

  it('treats rematches as distinct matches and accumulates XP across multiple races', () => {
    let seq = 0;
    let clock = 0;
    const storage = createMemoryStorage();
    const progStore = createProgressionStore({ storage });

    const match = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => `rm-${++seq}`,
      getTimestamp: () => `2026-12-20T12:10:${String(clock++).padStart(2, '0')}.000Z`,
    });

    // Race 1
    match.setKeyState('KeyW', true);
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 0);
    advanceUntilFinished(match);
    expect(progStore.recordMatchSnapshot(match.getUiSnapshot()).rewarded).toBe(true);

    // Rematch (Race 2)
    match.reset();
    match.setKeyState('KeyW', true);
    advancePlayerToCheckpoint(match, 'player1');
    match.submitAnswer('player1', 0);
    advanceUntilFinished(match);
    expect(progStore.recordMatchSnapshot(match.getUiSnapshot()).rewarded).toBe(true);

    expect(progStore.getState().history.map((h) => h.matchId)).toEqual(['rm-2', 'rm-1']);
    expect(progStore.getState().totalXp).toBe(180); // 2 * (10 + 30 + 50)
    expect(progStore.getState().stats.totalMatches).toBe(2);
  });

  it('recovers safely from malformed saved data while keeping valid entries', () => {
    expect(parseStoredProgression(null).totalXp).toBe(0);
    expect(parseStoredProgression('{bad-json')).toEqual(
      createProgressionStore({ storage: createMemoryStorage() }).getState(),
    );
    expect(parseStoredProgression('[]').totalXp).toBe(0);

    const partialCorrupt = JSON.stringify({
      version: 1,
      totalXp: 90,
      rewardedMatchIds: ['valid-1', '', 42, 'valid-1'],
      history: [
        {
          matchId: 'valid-1',
          completedAt: '2026-12-20T12:00:00.000Z',
          mode: 'AUTO_RIVAL',
          difficulty: 'easy',
          result: 'WIN',
          completionTimeSeconds: 20,
          gatesCleared: 1,
          checkpointCount: 1,
          questionsAttempted: 1,
          correctAnswers: 1,
          xpAwarded: 90,
          xpBreakdown: {
            correctAnswerXp: 10,
            completionXp: 30,
            victoryBonusXp: 50,
            totalXp: 90,
          },
        },
        { matchId: 'corrupt-2', completedAt: 'not-a-date' },
      ],
      stats: {
        totalMatches: 1,
        wins: 1,
        losses: 0,
        totalGatesCleared: 1,
        totalQuestionsAttempted: 1,
        totalCorrectAnswers: 1,
      },
    });

    const parsed = parseStoredProgression(partialCorrupt);
    expect(parsed.totalXp).toBe(90);
    expect(parsed.rewardedMatchIds).toEqual(['valid-1']);
    expect(parsed.history).toHaveLength(1);
    expect(parsed.history[0].matchId).toBe('valid-1');
    expect(parsed.stats.accuracyPercent).toBe(100);
  });

  it('distinguishes session-only state when storage fails to read or write', () => {
    const failingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    const progStore = createProgressionStore({ storage: failingStorage });
    expect(progStore.getSnapshot().persistence.persisted).toBe(false);
    expect(progStore.getSnapshot().persistence.storageUnavailable).toBe(true);
    expect(progStore.getSnapshot().persistence.lastError).toContain('SecurityError');

    const res = progStore.recordMatchResult({
      matchId: 'offline-1',
      completedAt: '2026-12-20T12:20:00.000Z',
      matchStatus: 'FINISHED',
      winnerId: 'player1',
      mode: 'AUTO_RIVAL',
      difficulty: 'easy',
      completionTimeSeconds: 18,
      checkpointCount: 5,
      gatesCleared: 5,
      questionsAttempted: 5,
      correctAnswers: 5,
    });

    expect(res.rewarded).toBe(true);
    expect(res.persisted).toBe(false);
    expect(res.persistenceError).toContain('QuotaExceededError');
    expect(progStore.getState().totalXp).toBe(130);
    expect(progStore.getSnapshot().persistence.persisted).toBe(false);
  });

  it('rejects unsupported, unknown, or missing schema versions without misinterpreting data as v1', () => {
    const empty = createInitialProgressionState();
    const validRecord = {
      matchId: 'future-1',
      completedAt: '2026-12-20T12:00:00.000Z',
      mode: 'AUTO_RIVAL',
      difficulty: 'easy',
      result: 'WIN',
      completionTimeSeconds: 20,
      gatesCleared: 1,
      checkpointCount: 1,
      questionsAttempted: 1,
      correctAnswers: 1,
      xpAwarded: 90,
      xpBreakdown: {
        correctAnswerXp: 10,
        completionXp: 30,
        victoryBonusXp: 50,
        totalXp: 90,
      },
    };

    for (const badVersion of [2, 0, -1, '1', null, undefined]) {
      const payload =
        badVersion === undefined
          ? { totalXp: 500, rewardedMatchIds: ['future-1'], history: [validRecord] }
          : {
              version: badVersion,
              totalXp: 500,
              rewardedMatchIds: ['future-1'],
              history: [validRecord],
            };
      expect(parseStoredProgression(JSON.stringify(payload))).toEqual(empty);
    }
  });

  it('recovers missing or invalid totalXp from valid v1 history records', () => {
    const history = [
      {
        matchId: 'rec-1',
        completedAt: '2026-12-20T12:00:00.000Z',
        mode: 'AUTO_RIVAL',
        difficulty: 'easy',
        result: 'WIN',
        completionTimeSeconds: 21,
        gatesCleared: 1,
        checkpointCount: 1,
        questionsAttempted: 1,
        correctAnswers: 1,
        xpAwarded: 90,
        xpBreakdown: {
          correctAnswerXp: 10,
          completionXp: 30,
          victoryBonusXp: 50,
          totalXp: 90,
        },
      },
      {
        matchId: 'rec-2',
        completedAt: '2026-12-20T12:05:00.000Z',
        mode: 'LOCAL_HUMAN',
        difficulty: 'medium',
        result: 'LOSS',
        completionTimeSeconds: null,
        gatesCleared: 2,
        checkpointCount: 5,
        questionsAttempted: 3,
        correctAnswers: 2,
        xpAwarded: 50,
        xpBreakdown: {
          correctAnswerXp: 20,
          completionXp: 30,
          victoryBonusXp: 0,
          totalXp: 50,
        },
      },
    ];

    for (const badTotalXp of [undefined, null, 'corrupt', -100]) {
      const parsed = parseStoredProgression(
        JSON.stringify({
          version: 1,
          ...(badTotalXp !== undefined ? { totalXp: badTotalXp } : {}),
          history,
        }),
      );
      expect(parsed.totalXp).toBe(140);
      expect(parsed.history).toHaveLength(2);
      expect(parsed.rewardedMatchIds).toEqual(['rec-1', 'rec-2']);
      expect(parsed.stats).toEqual({
        totalMatches: 2,
        wins: 1,
        losses: 1,
        draws: 0,
        totalGatesCleared: 3,
        totalQuestionsAttempted: 4,
        totalCorrectAnswers: 3,
        accuracyPercent: 75,
      });
    }
  });

  it('recovers lifetime statistics and XP across more than 100 valid history records before applying the history cap', () => {
    const totalMatches = MAX_MATCH_HISTORY_RECORDS + 5; // 105
    const history = Array.from({ length: totalMatches }, (_, idx) => {
      const num = idx + 1;
      const minute = String(num % 60).padStart(2, '0');
      const hour = String(Math.floor(num / 60)).padStart(2, '0');
      const isWin = num % 2 === 0;
      const xpAwarded = isWin ? 90 : 40;
      return {
        matchId: `bulk-${String(num).padStart(3, '0')}`,
        completedAt: `2026-12-20T${hour}:${minute}:00.000Z`,
        mode: 'AUTO_RIVAL',
        difficulty: 'easy',
        result: isWin ? 'WIN' : 'LOSS',
        completionTimeSeconds: isWin ? 18 : null,
        gatesCleared: 1,
        checkpointCount: 1,
        questionsAttempted: 2,
        correctAnswers: 1,
        xpAwarded,
        xpBreakdown: {
          correctAnswerXp: 10,
          completionXp: 30,
          victoryBonusXp: isWin ? 50 : 0,
          totalXp: xpAwarded,
        },
      };
    });

    const parsed = parseStoredProgression(
      JSON.stringify({
        version: 1,
        totalXp: 'bad-xp',
        history,
        stats: 'corrupt-stats',
      }),
    );

    // 52 wins * 90 + 53 losses * 40 = 4680 + 2120 = 6800
    expect(parsed.totalXp).toBe(6800);
    expect(parsed.history).toHaveLength(MAX_MATCH_HISTORY_RECORDS);
    expect(parsed.history[0].matchId).toBe('bulk-105');
    expect(parsed.history[MAX_MATCH_HISTORY_RECORDS - 1].matchId).toBe('bulk-006');
    expect(parsed.rewardedMatchIds).toHaveLength(totalMatches);
    expect(parsed.stats).toEqual({
      totalMatches: 105,
      wins: 52,
      losses: 53,
      draws: 0,
      totalGatesCleared: 105,
      totalQuestionsAttempted: 210,
      totalCorrectAnswers: 105,
      accuracyPercent: 50,
    });
  });

  it('uses crypto.randomUUID when available and falls back reliably when unavailable', () => {
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    const uuidStore = createMatchStore({
      checkpointCount: 1,
      puzzlePool: [TEST_PUZZLE],
    });
    const u1 = uuidStore.getUiSnapshot().matchId;
    const u2 = uuidStore.reset().matchId;
    const u3 = uuidStore.initialize({ checkpointCount: 1, puzzlePool: [TEST_PUZZLE] }).matchId;
    expect(u1).toMatch(uuidPattern);
    expect(u2).toMatch(uuidPattern);
    expect(u3).toMatch(uuidPattern);
    expect(new Set([u1, u2, u3]).size).toBe(3);

    vi.stubGlobal('crypto', undefined);
    try {
      const fallbackStore = createMatchStore({
        checkpointCount: 1,
        puzzlePool: [TEST_PUZZLE],
      });
      const f1 = fallbackStore.getUiSnapshot().matchId;
      const f2 = fallbackStore.reset().matchId;
      const f3 = fallbackStore.initialize({
        checkpointCount: 1,
        puzzlePool: [TEST_PUZZLE],
      }).matchId;
      expect(f1).toMatch(/^match-\d+-/);
      expect(f2).toMatch(/^match-\d+-/);
      expect(f3).toMatch(/^match-\d+-/);
      expect(new Set([f1, f2, f3]).size).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('migrates legacy v1 stats without draws safely and records DRAW matches with completion XP', () => {
    const legacyV1 = JSON.stringify({
      version: 1,
      totalXp: 130,
      rewardedMatchIds: ['old-win'],
      history: [
        {
          matchId: 'old-win',
          completedAt: '2026-12-19T10:00:00.000Z',
          mode: 'AUTO_RIVAL',
          difficulty: 'easy',
          result: 'WIN',
          completionTimeSeconds: 21,
          gatesCleared: 1,
          checkpointCount: 1,
          questionsAttempted: 1,
          correctAnswers: 1,
          xpAwarded: 90,
          xpBreakdown: {
            correctAnswerXp: 10,
            completionXp: 30,
            victoryBonusXp: 50,
            totalXp: 90,
          },
        },
      ],
      stats: {
        totalMatches: 1,
        wins: 1,
        losses: 0,
        totalGatesCleared: 1,
        totalQuestionsAttempted: 1,
        totalCorrectAnswers: 1,
      },
    });

    const storage = createMemoryStorage({
      [PROGRESSION_STORAGE_KEY]: legacyV1,
    });
    const store = createProgressionStore({ storage });
    expect(store.getState().stats.draws).toBe(0);
    expect(store.getState().totalXp).toBe(130);

    const drawMatch = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      createMatchId: () => 'draw-1',
      getTimestamp: () => '2026-12-26T10:00:00.000Z',
    });

    for (let i = 0; i < 100; i += 1) {
      if (
        drawMatch.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT' &&
        drawMatch.getUiSnapshot().players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
      drawMatch.step(0.05, {
        player1: buildCleanObstacleInput(drawMatch, 'player1'),
        player2: buildCleanObstacleInput(drawMatch, 'player2'),
      });
    }

    drawMatch.submitTickAnswers({ player1: 1, player2: 1 });
    for (let i = 0; i < 16; i += 1) drawMatch.step(0.05);
    drawMatch.submitTickAnswers({ player1: 2, player2: 2 });
    for (let i = 0; i < 16; i += 1) drawMatch.step(0.05);
    drawMatch.submitTickAnswers({ player1: 3, player2: 3 });

    const finishedDraw = drawMatch.getUiSnapshot();
    expect(finishedDraw.finishReason).toBe('DRAW');
    expect(finishedDraw.winnerId).toBeNull();

    const drawRes = store.recordMatchSnapshot(finishedDraw);
    expect(drawRes.rewarded).toBe(true);
    expect(drawRes.record?.result).toBe('DRAW');
    expect(drawRes.xpBreakdown).toEqual({
      correctAnswerXp: 0,
      completionXp: 30,
      victoryBonusXp: 0,
      totalXp: 30,
    });
    expect(store.getState().stats.draws).toBe(1);
    expect(store.getState().totalXp).toBe(160);
  });
});
