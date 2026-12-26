import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatchStore } from '../bridge/matchStore';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import type { StorageLike } from '../profile/playerProfile';
import {
  PROGRESSION_STORAGE_KEY,
  buildCompletedMatchInput,
  createInitialProgressionState,
  createProgressionStore,
  parseStoredProgression,
  processCompletedMatch,
  summarizeMatchLearning,
} from './index';
import type { MatchQuestionOutcome } from './index';

const PUZZLE_ARRAYS: PuzzleDefinition = {
  id: 'learn-arrays',
  category: 'CODE_TRACING',
  topic: 'Arrays',
  difficulty: 'easy',
  question: 'What is nums[2] in [10, 20, 30, 40]?',
  options: ['10', '20', '30', '40'],
  correctOptionIndex: 2,
  explanation: 'Arrays are 0-indexed, so index 2 holds 30.',
  timeLimitSeconds: 20,
};

const PUZZLE_TREES: PuzzleDefinition = {
  id: 'learn-trees',
  category: 'DATA_STRUCTURES',
  topic: 'Trees',
  difficulty: 'medium',
  question: 'Which traversal visits a BST in ascending order?',
  options: ['Pre-order', 'In-order', 'Post-order', 'Level-order'],
  correctOptionIndex: 1,
  explanation: 'In-order traversal visits Left -> Root -> Right.',
  timeLimitSeconds: 25,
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

function cleanInputForPlayer(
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
    store.step(0.05, { [playerId]: cleanInputForPlayer(store, playerId) });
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
    store.step(0.05, { [driverPlayerId]: cleanInputForPlayer(store, driverPlayerId) });
  }
}

function decodeHtmlEntities(html: string): string {
  return html
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

describe('Milestone 3.6: Topic-Wise Learning Analytics & Post-Race Feedback', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks genuine topic-, category-, and difficulty-wise attempts and prevents duplicate match double-counting', () => {
    const storage = createMemoryStorage();
    const progStore = createProgressionStore({ storage });

    const match = createMatchStore({
      checkpointCount: 2,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: [PUZZLE_ARRAYS, PUZZLE_TREES],
      createMatchId: () => 'learn-match-1',
      getTimestamp: () => '2026-12-21T10:00:00.000Z',
    });

    // While RACING, checkpointPuzzles exposes topic/category/difficulty WITHOUT explanation or answer key
    const racingSnap = match.getUiSnapshot();
    expect(racingSnap.checkpointPuzzles).toHaveLength(2);
    expect(racingSnap.checkpointPuzzles[0].explanation).toBeUndefined();
    expect(JSON.stringify(racingSnap)).not.toContain('correctOptionIndex');

    match.setKeyState('KeyW', true);

    // Gate 1 (Arrays / CODE_TRACING / easy): 1st try solve
    advancePlayerToCheckpoint(match, 'player1');
    const p1G1Correct =
      match.getUiSnapshot().players.player1.activePuzzle!.id === PUZZLE_ARRAYS.id
        ? PUZZLE_ARRAYS.correctOptionIndex
        : PUZZLE_TREES.correctOptionIndex;
    match.submitAnswer('player1', p1G1Correct);

    // Gate 2 (Trees / DATA_STRUCTURES / medium): 1 wrong + 1 right = 2 attempts, 1 correct
    advancePlayerToCheckpoint(match, 'player1');
    const p1G2Puzzle = match.getUiSnapshot().players.player1.activePuzzle!;
    const p1G2Correct =
      p1G2Puzzle.id === PUZZLE_TREES.id
        ? PUZZLE_TREES.correctOptionIndex
        : PUZZLE_ARRAYS.correctOptionIndex;
    const p1G2Wrong = p1G2Correct === 0 ? 1 : 0;
    match.submitAnswer('player1', p1G2Wrong);
    for (let i = 0; i < 16; i += 1) match.step(0.05);
    match.submitAnswer('player1', p1G2Correct);

    advanceUntilFinished(match);
    const finished = match.getUiSnapshot();
    expect(finished.status).toBe('FINISHED');

    const res = progStore.recordMatchSnapshot(finished);
    expect(res.rewarded).toBe(true);

    const learning = progStore.getState().learning;
    expect(learning.trackedMatches).toBe(1);
    expect(learning.legacyUnclassifiedMatches).toBe(0);
    expect(learning.byTopic.Arrays).toEqual({
      attempted: 1,
      correct: 1,
      accuracyPercent: 100,
    });
    expect(learning.byTopic.Trees).toEqual({
      attempted: 2,
      correct: 1,
      accuracyPercent: 50,
    });
    expect(learning.byCategory.CODE_TRACING).toEqual({
      attempted: 1,
      correct: 1,
      accuracyPercent: 100,
    });
    expect(learning.byCategory.DATA_STRUCTURES).toEqual({
      attempted: 2,
      correct: 1,
      accuracyPercent: 50,
    });
    expect(learning.byDifficulty.easy).toEqual({
      attempted: 1,
      correct: 1,
      accuracyPercent: 100,
    });
    expect(learning.byDifficulty.medium).toEqual({
      attempted: 2,
      correct: 1,
      accuracyPercent: 50,
    });

    // Duplicate processing of the same match MUST NOT double-count learning analytics
    const dup = progStore.recordMatchSnapshot(finished);
    expect(dup.rewarded).toBe(false);
    expect(dup.reason).toBe('ALREADY_REWARDED');
    expect(progStore.getState().learning).toEqual(learning);

    // Reload preserves genuine topic/category/difficulty analytics
    const reloaded = createProgressionStore({ storage });
    expect(reloaded.getState().learning).toEqual(learning);
  });

  it('handles losing match analytics accurately without counting unattempted gates', () => {
    const progStore = createProgressionStore({ storage: createMemoryStorage() });

    // Case A: Player 2 wins while Player 1 attempted Gate 1 once (wrong) and never reached Gate 2
    const match = createMatchStore({
      checkpointCount: 2,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [PUZZLE_ARRAYS, PUZZLE_TREES],
      createMatchId: () => 'loss-analytics-1',
      getTimestamp: () => '2026-12-21T10:05:00.000Z',
    });

    match.setKeyState('KeyW', true);
    advancePlayerToCheckpoint(match, 'player1');
    const g1Puzzle = match.getUiSnapshot().players.player1.activePuzzle!;
    const g1Correct =
      g1Puzzle.id === PUZZLE_ARRAYS.id
        ? PUZZLE_ARRAYS.correctOptionIndex
        : PUZZLE_TREES.correctOptionIndex;
    // Submit 1 wrong answer and stay locked at Gate 1
    match.submitAnswer('player1', g1Correct === 0 ? 1 : 0);
    match.setKeyState('KeyW', false);

    // Player 2 clears both gates and wins
    match.setKeyState('ArrowUp', true);
    advancePlayerToCheckpoint(match, 'player2');
    const p2G1 = match.getUiSnapshot().players.player2.activePuzzle!;
    match.submitAnswer(
      'player2',
      p2G1.id === PUZZLE_ARRAYS.id
        ? PUZZLE_ARRAYS.correctOptionIndex
        : PUZZLE_TREES.correctOptionIndex,
    );
    advancePlayerToCheckpoint(match, 'player2');
    const p2G2 = match.getUiSnapshot().players.player2.activePuzzle!;
    match.submitAnswer(
      'player2',
      p2G2.id === PUZZLE_ARRAYS.id
        ? PUZZLE_ARRAYS.correctOptionIndex
        : PUZZLE_TREES.correctOptionIndex,
    );
    advanceUntilFinished(match, 'player2');

    const finished = match.getUiSnapshot();
    const res = progStore.recordMatchSnapshot(finished);
    expect(res.rewarded).toBe(true);
    expect(res.record?.result).toBe('LOSS');

    // Only Gate 1 topic (1 wrong attempt, 0 correct) is counted; unattempted Gate 2 is NOT counted
    const learning = progStore.getState().learning;
    expect(learning.trackedMatches).toBe(1);
    expect(Object.keys(learning.byTopic)).toEqual([g1Puzzle.topic]);
    expect(learning.byTopic[g1Puzzle.topic]).toEqual({
      attempted: 1,
      correct: 0,
      accuracyPercent: 0,
    });
  });

  it('loads old v1 progression data cleanly without fabricating missing historical topic analytics', () => {
    const legacyPayload = JSON.stringify({
      version: 1,
      totalXp: 220,
      rewardedMatchIds: ['old-1', 'old-2'],
      history: [
        {
          matchId: 'old-2',
          completedAt: '2026-12-19T12:00:00.000Z',
          mode: 'AUTO_RIVAL',
          difficulty: 'medium',
          result: 'WIN',
          completionTimeSeconds: 22,
          gatesCleared: 5,
          checkpointCount: 5,
          questionsAttempted: 6,
          correctAnswers: 5,
          xpAwarded: 130,
          xpBreakdown: {
            correctAnswerXp: 50,
            completionXp: 30,
            victoryBonusXp: 50,
            totalXp: 130,
          },
        },
        {
          matchId: 'old-1',
          completedAt: '2026-12-18T12:00:00.000Z',
          mode: 'AUTO_RIVAL',
          difficulty: 'easy',
          result: 'WIN',
          completionTimeSeconds: 19,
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
        totalMatches: 2,
        wins: 2,
        losses: 0,
        totalGatesCleared: 6,
        totalQuestionsAttempted: 7,
        totalCorrectAnswers: 6,
      },
    });

    const parsed = parseStoredProgression(legacyPayload);
    expect(parsed.totalXp).toBe(220);
    expect(parsed.stats.totalMatches).toBe(2);
    expect(parsed.stats.accuracyPercent).toBe(86);
    expect(parsed.learning).toEqual({
      trackedMatches: 0,
      legacyUnclassifiedMatches: 2,
      byTopic: {},
      byCategory: {},
      byDifficulty: {},
    });

    // Adding a new match with genuine outcomes tracks only the new match without altering legacy count
    const outcomes: readonly MatchQuestionOutcome[] = [
      {
        checkpointIndex: 0,
        puzzleId: 'learn-arrays',
        category: 'CODE_TRACING',
        topic: 'Arrays',
        difficulty: 'easy',
        question: PUZZLE_ARRAYS.question,
        explanation: PUZZLE_ARRAYS.explanation,
        attempts: 1,
        correct: true,
        timedOutCount: 0,
      },
    ];
    const next = processCompletedMatch(parsed, {
      matchId: 'new-tracked-1',
      completedAt: '2026-12-21T12:00:00.000Z',
      matchStatus: 'FINISHED',
      winnerId: 'player1',
      mode: 'AUTO_RIVAL',
      difficulty: 'easy',
      completionTimeSeconds: 15,
      checkpointCount: 1,
      gatesCleared: 1,
      questionsAttempted: 1,
      correctAnswers: 1,
      questionOutcomes: outcomes,
    });

    expect(next.rewarded).toBe(true);
    expect(next.state.learning.trackedMatches).toBe(1);
    expect(next.state.learning.legacyUnclassifiedMatches).toBe(2);
    expect(next.state.learning.byTopic).toEqual({
      Arrays: { attempted: 1, correct: 1, accuracyPercent: 100 },
    });
  });

  it('displays honest unavailable state in MatchHistoryDrawer for legacy-only history and accurate post-race feedback in VictoryOverlay', async () => {
    const legacyStorage = createMemoryStorage({
      [PROGRESSION_STORAGE_KEY]: JSON.stringify({
        version: 1,
        totalXp: 90,
        rewardedMatchIds: ['legacy-only-1'],
        history: [
          {
            matchId: 'legacy-only-1',
            completedAt: '2026-12-18T10:00:00.000Z',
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
        ],
        stats: {
          totalMatches: 1,
          wins: 1,
          losses: 0,
          totalGatesCleared: 1,
          totalQuestionsAttempted: 1,
          totalCorrectAnswers: 1,
        },
      }),
    });

    vi.stubGlobal('window', { localStorage: legacyStorage });

    const [{ matchStore }, { MatchHistoryDrawer }, { VictoryOverlay }, progressionMod] =
      await Promise.all([
        import('../bridge/matchStore'),
        import('../lobby/MatchHistoryDrawer'),
        import('../ui/VictoryOverlay'),
        import('./index'),
      ]);

    progressionMod.progressionStore.reload();

    // Legacy-only history shows honest unavailable notice instead of invented topic stats
    const legacyHistoryHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(legacyHistoryHtml).toContain('data-testid="history-topic-unavailable"');
    expect(legacyHistoryHtml).toContain(
      'Topic-level analytics are unavailable for older saved matches.',
    );
    expect(legacyHistoryHtml).not.toContain('data-testid="history-topic-analytics"');

    // Run a real 2-gate race where Player 1 aces Arrays (1 try) and struggles on Trees (2 tries)
    matchStore.initialize({
      checkpointCount: 2,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: [PUZZLE_ARRAYS, PUZZLE_TREES],
      seed: 55,
    });

    advancePlayerToCheckpoint(matchStore, 'player1');
    const g1 = matchStore.getUiSnapshot().players.player1.activePuzzle!;
    if (g1.id === PUZZLE_TREES.id) {
      matchStore.submitAnswer('player1', 0); // wrong on Trees
      for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
      matchStore.submitAnswer('player1', PUZZLE_TREES.correctOptionIndex);
    } else {
      matchStore.submitAnswer('player1', PUZZLE_ARRAYS.correctOptionIndex);
    }

    advancePlayerToCheckpoint(matchStore, 'player1');
    const g2 = matchStore.getUiSnapshot().players.player1.activePuzzle!;
    if (g2.id === PUZZLE_TREES.id) {
      matchStore.submitAnswer('player1', 0); // wrong on Trees
      for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
      matchStore.submitAnswer('player1', PUZZLE_TREES.correctOptionIndex);
    } else {
      matchStore.submitAnswer('player1', PUZZLE_ARRAYS.correctOptionIndex);
    }

    advanceUntilFinished(matchStore, 'player1');

    const finishedSnap = matchStore.getUiSnapshot();
    expect(finishedSnap.status).toBe('FINISHED');
    progressionMod.progressionStore.recordMatchSnapshot(finishedSnap);

    // Verify pure learning summary and rendered VictoryOverlay feedback match genuinely
    const completedInput = buildCompletedMatchInput(finishedSnap, 'player1');
    const summary = summarizeMatchLearning(
      completedInput.questionOutcomes,
      completedInput.questionsAttempted,
      completedInput.correctAnswers,
    );
    expect(summary.matchAccuracyPercent).toBe(67);
    expect(summary.masteredTopics).toEqual(['Arrays']);
    expect(summary.struggledTopics).toHaveLength(1);
    expect(summary.struggledTopics[0]).toMatchObject({
      topic: 'Trees',
      attempts: 2,
      solved: true,
      explanation: PUZZLE_TREES.explanation,
    });

    const victoryHtml = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(victoryHtml).toContain('data-testid="victory-learning-summary"');
    expect(victoryHtml).toContain('data-testid="victory-match-accuracy"');
    expect(victoryHtml).toContain('67%');
    expect(victoryHtml).toContain('data-testid="victory-mastered-topics"');
    expect(victoryHtml).toContain('Arrays');
    expect(victoryHtml).toContain('data-testid="victory-struggled-topics"');
    expect(victoryHtml).toContain('Trees (2 tries)');
    expect(victoryHtml).toContain('data-testid="victory-revision-notes"');
    expect(victoryHtml).toContain(PUZZLE_TREES.explanation);

    // MatchHistoryDrawer now shows real tracked topic accuracy + legacy note
    const updatedHistoryHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(updatedHistoryHtml).toContain('data-testid="history-topic-analytics"');
    expect(updatedHistoryHtml).toContain('1 legacy match untracked');
    expect(updatedHistoryHtml).toContain('Trees');
    expect(updatedHistoryHtml).toContain('50% (1/2)');
    expect(updatedHistoryHtml).toContain('Arrays');
    expect(updatedHistoryHtml).toContain('100% (1/1)');
  });

  it('rejects inconsistent questionOutcomes counts cleanly', () => {
    const res = processCompletedMatch(createInitialProgressionState(), {
      matchId: 'bad-outcomes',
      completedAt: '2026-12-21T12:00:00.000Z',
      matchStatus: 'FINISHED',
      winnerId: 'player1',
      mode: 'AUTO_RIVAL',
      difficulty: 'easy',
      completionTimeSeconds: 20,
      checkpointCount: 1,
      gatesCleared: 1,
      questionsAttempted: 1,
      correctAnswers: 1,
      questionOutcomes: [
        {
          checkpointIndex: 0,
          puzzleId: 'learn-arrays',
          category: 'CODE_TRACING',
          topic: 'Arrays',
          difficulty: 'easy',
          question: PUZZLE_ARRAYS.question,
          attempts: 3, // mismatches questionsAttempted: 1
          correct: true,
          timedOutCount: 0,
        },
      ],
    });
    expect(res.rewarded).toBe(false);
    expect(res.reason).toBe('INVALID_COUNTS');
  });
});
