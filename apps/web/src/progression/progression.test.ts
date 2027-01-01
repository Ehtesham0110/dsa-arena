import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LEVEL_CURVE_CONFIG,
  DEFAULT_XP_REWARD_RULES,
  MAX_MATCH_HISTORY_RECORDS,
  calculateMatchXp,
  createInitialProgressionState,
  getLevelProgress,
  getUnlockedLevelRewards,
  getXpRequiredForLevelUp,
  hasMatchBeenRewarded,
  processCompletedMatch,
} from './index';
import type { Player2Mode } from '@dsa-arena/shared';
import type { CompletedMatchInput } from './index';

function makeCompletedMatch(
  overrides: Partial<CompletedMatchInput> = {},
): CompletedMatchInput {
  return {
    matchId: 'match-001',
    completedAt: '2026-12-20T12:00:00.000Z',
    matchStatus: 'FINISHED',
    winnerId: 'player1',
    localPlayerId: 'player1',
    mode: 'AUTO_RIVAL',
    difficulty: 'medium',
    completionTimeSeconds: 24.5,
    checkpointCount: 5,
    gatesCleared: 5,
    questionsAttempted: 6,
    correctAnswers: 5,
    ...overrides,
  };
}

describe('Milestone 3.5.1: XP Rules & Level Curve', () => {
  it('rejects Online finishes before the local reward processor can grant AI XP', () => {
    const state = createInitialProgressionState();
    const result = processCompletedMatch(state, makeCompletedMatch({ mode: 'ONLINE_HUMAN' }));
    expect(result.reason).toBe('INELIGIBLE_MODE');
    expect(result.state).toBe(state);
  });

  it('computes itemized XP per correct answer, completion bonus, and victory bonus', () => {
    expect(DEFAULT_XP_REWARD_RULES).toEqual({
      xpPerCorrectAnswer: 10,
      raceCompletionXp: 30,
      victoryBonusXp: 50,
    });

    const win = calculateMatchXp(5, 'WIN');
    expect(win).toEqual({
      correctAnswerXp: 50,
      completionXp: 30,
      victoryBonusXp: 50,
      totalXp: 130,
    });

    const loss = calculateMatchXp(3, 'LOSS');
    expect(loss).toEqual({
      correctAnswerXp: 30,
      completionXp: 0,
      victoryBonusXp: 0,
      totalXp: 30,
    });

    const zeroAnswerLoss = calculateMatchXp(0, 'LOSS');
    expect(zeroAnswerLoss).toEqual({
      correctAnswerXp: 0,
      completionXp: 0,
      victoryBonusXp: 0,
      totalXp: 0,
    });

    const draw = calculateMatchXp(2, 'DRAW');
    expect(draw).toEqual({
      correctAnswerXp: 20,
      completionXp: 30,
      victoryBonusXp: 0,
      totalXp: 50,
    });
  });

  it('derives deterministic level progression, XP remaining, and progress percentage', () => {
    expect(DEFAULT_LEVEL_CURVE_CONFIG).toEqual({
      baseXpPerLevel: 100,
      xpStepPerLevel: 50,
    });

    expect(getXpRequiredForLevelUp(1)).toBe(100);
    expect(getXpRequiredForLevelUp(2)).toBe(150);
    expect(getXpRequiredForLevelUp(3)).toBe(200);

    expect(getLevelProgress(0)).toEqual({
      totalXp: 0,
      level: 1,
      xpIntoLevel: 0,
      xpRequiredForNextLevel: 100,
      xpToNextLevel: 100,
      progressPercent: 0,
      currentLevelFloorXp: 0,
      nextLevelThresholdXp: 100,
    });

    expect(getLevelProgress(75)).toMatchObject({
      level: 1,
      xpIntoLevel: 75,
      xpToNextLevel: 25,
      progressPercent: 75,
    });

    // Exact threshold advances cleanly to Level 2 (100 XP -> 0/150)
    expect(getLevelProgress(100)).toMatchObject({
      level: 2,
      xpIntoLevel: 0,
      xpRequiredForNextLevel: 150,
      xpToNextLevel: 150,
      progressPercent: 0,
    });

    // 130 XP (one 5-gate win) -> Level 2 with 30/150 = 20%
    expect(getLevelProgress(130)).toMatchObject({
      level: 2,
      xpIntoLevel: 30,
      xpToNextLevel: 120,
      progressPercent: 20,
    });

    // 450 XP (100 + 150 + 200) -> Level 4 with 0/250
    expect(getLevelProgress(450)).toMatchObject({
      level: 4,
      xpIntoLevel: 0,
      xpRequiredForNextLevel: 250,
      xpToNextLevel: 250,
      progressPercent: 0,
    });

    // Negative / NaN total XP normalize safely to 0
    expect(getLevelProgress(-50).level).toBe(1);
    expect(getLevelProgress(Number.NaN).totalXp).toBe(0);

    // Future level-up reward hook reports crossed milestones only
    expect(getUnlockedLevelRewards(1, 2).map((r) => r.level)).toEqual([2]);
    expect(getUnlockedLevelRewards(2, 5).map((r) => r.level)).toEqual([5]);
    expect(getUnlockedLevelRewards(2, 2)).toEqual([]);
  });
});

describe('Milestone 3.5.1: Pure Progression Processor & History', () => {
  it('rewards a completed Solo AUTO_RIVAL win and triggers level-up accurately', () => {
    const initial = createInitialProgressionState();
    const res = processCompletedMatch(initial, makeCompletedMatch());

    expect(res.rewarded).toBe(true);
    expect(res.previousLevel).toBe(1);
    expect(res.newLevel).toBe(2);
    expect(res.leveledUp).toBe(true);
    expect(res.pendingLevelRewards.map((r) => r.rewardKey)).toEqual(['badge-starter']);
    expect(res.xpBreakdown?.totalXp).toBe(130);
    expect(res.state.totalXp).toBe(130);
    expect(res.record).toMatchObject({
      matchId: 'match-001',
      mode: 'AUTO_RIVAL',
      difficulty: 'medium',
      result: 'WIN',
      gatesCleared: 5,
      questionsAttempted: 6,
      correctAnswers: 5,
      xpAwarded: 130,
    });
    expect(res.state.stats).toEqual({
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 5,
      totalQuestionsAttempted: 6,
      totalCorrectAnswers: 5,
      accuracyPercent: 83,
    });
  });

  it('rewards a completed Local 2 Player (LOCAL_HUMAN) match and handles losses properly', () => {
    let state = createInitialProgressionState();

    const localWin = processCompletedMatch(
      state,
      makeCompletedMatch({
        matchId: 'local-win-1',
        mode: 'LOCAL_HUMAN',
        difficulty: 'hard',
        correctAnswers: 5,
        questionsAttempted: 5,
      }),
    );
    expect(localWin.rewarded).toBe(true);
    expect(localWin.record?.mode).toBe('LOCAL_HUMAN');
    expect(localWin.record?.xpAwarded).toBe(130);
    state = localWin.state;

    const localLoss = processCompletedMatch(
      state,
      makeCompletedMatch({
        matchId: 'local-loss-2',
        completedAt: '2026-12-20T12:05:00.000Z',
        mode: 'LOCAL_HUMAN',
        winnerId: 'player2',
        completionTimeSeconds: null,
        gatesCleared: 2,
        questionsAttempted: 4,
        correctAnswers: 2,
      }),
    );
    expect(localLoss.rewarded).toBe(true);
    expect(localLoss.record?.result).toBe('LOSS');
    expect(localLoss.record?.completionTimeSeconds).toBeNull();
    expect(localLoss.record?.xpAwarded).toBe(20); // 20 + 0 + 0 (LOSS awards correct-answer XP only)
    expect(localLoss.state.totalXp).toBe(150);
    expect(localLoss.state.stats).toEqual({
      totalMatches: 2,
      wins: 1,
      losses: 1,
      draws: 0,
      totalGatesCleared: 7,
      totalQuestionsAttempted: 9,
      totalCorrectAnswers: 7,
      accuracyPercent: 78,
    });
  });

  it('rewards a zero-answer completed loss with 0 XP and keeps accuracy null if 0 attempts', () => {
    const res = processCompletedMatch(
      createInitialProgressionState(),
      makeCompletedMatch({
        matchId: 'zero-ans',
        winnerId: 'player2',
        completionTimeSeconds: null,
        gatesCleared: 0,
        questionsAttempted: 0,
        correctAnswers: 0,
      }),
    );

    expect(res.rewarded).toBe(true);
    expect(res.xpBreakdown).toEqual({
      correctAnswerXp: 0,
      completionXp: 0,
      victoryBonusXp: 0,
      totalXp: 0,
    });
    expect(res.state.stats.accuracyPercent).toBeNull();
  });

  it('rewards a simultaneous-elimination DRAW with correct-answer XP plus completion bonus and updates draws count', () => {
    const res = processCompletedMatch(
      createInitialProgressionState(),
      makeCompletedMatch({
        matchId: 'draw-match-1',
        finishReason: 'DRAW',
        winnerId: null,
        completionTimeSeconds: null,
        gatesCleared: 2,
        questionsAttempted: 8,
        correctAnswers: 2,
      }),
    );

    expect(res.rewarded).toBe(true);
    expect(res.record?.result).toBe('DRAW');
    expect(res.xpBreakdown).toEqual({
      correctAnswerXp: 20,
      completionXp: 30,
      victoryBonusXp: 0,
      totalXp: 50,
    });
    expect(res.state.stats).toEqual({
      totalMatches: 1,
      wins: 0,
      losses: 0,
      draws: 1,
      totalGatesCleared: 2,
      totalQuestionsAttempted: 8,
      totalCorrectAnswers: 2,
      accuracyPercent: 25,
    });
  });

  it('rejects incomplete, winnerless, ineligible, malformed timestamp, and invalid-count matches', () => {
    const initial = createInitialProgressionState();

    const incomplete = processCompletedMatch(
      initial,
      makeCompletedMatch({ matchStatus: 'RACING', winnerId: null }),
    );
    expect(incomplete.rewarded).toBe(false);
    expect(incomplete.reason).toBe('MATCH_INCOMPLETE');
    expect(incomplete.state).toBe(initial);

    const noWinner = processCompletedMatch(
      initial,
      makeCompletedMatch({ winnerId: null }),
    );
    expect(noWinner.rewarded).toBe(false);
    expect(noWinner.reason).toBe('NO_WINNER');

    const badMode = processCompletedMatch(
      initial,
      makeCompletedMatch({ mode: 'FRIENDS_RACE' as unknown as Player2Mode }),
    );
    expect(badMode.rewarded).toBe(false);
    expect(badMode.reason).toBe('INELIGIBLE_MODE');

    const badTimestamp = processCompletedMatch(
      initial,
      makeCompletedMatch({ completedAt: 'not-a-date' }),
    );
    expect(badTimestamp.rewarded).toBe(false);
    expect(badTimestamp.reason).toBe('INVALID_TIMESTAMP');

    const badCounts = processCompletedMatch(
      initial,
      makeCompletedMatch({ correctAnswers: 8, questionsAttempted: 5 }),
    );
    expect(badCounts.rewarded).toBe(false);
    expect(badCounts.reason).toBe('INVALID_COUNTS');

    const blankId = processCompletedMatch(initial, makeCompletedMatch({ matchId: '   ' }));
    expect(blankId.rewarded).toBe(false);
    expect(blankId.reason).toBe('INVALID_MATCH_ID');
  });

  it('prevents duplicate rewards for the same matchId while rewarding rematches with distinct IDs', () => {
    let state = createInitialProgressionState();

    const first = processCompletedMatch(state, makeCompletedMatch({ matchId: 'm-1' }));
    expect(first.rewarded).toBe(true);
    state = first.state;
    expect(hasMatchBeenRewarded(state, 'm-1')).toBe(true);

    const duplicate = processCompletedMatch(
      state,
      makeCompletedMatch({ matchId: 'm-1' }),
    );
    expect(duplicate.rewarded).toBe(false);
    expect(duplicate.reason).toBe('ALREADY_REWARDED');
    expect(duplicate.state).toBe(state);
    expect(duplicate.state.totalXp).toBe(130);
    expect(duplicate.state.history).toHaveLength(1);

    // Rematch with distinct ID rewards normally
    const rematch = processCompletedMatch(
      state,
      makeCompletedMatch({
        matchId: 'm-2',
        completedAt: '2026-12-20T12:10:00.000Z',
      }),
    );
    expect(rematch.rewarded).toBe(true);
    expect(rematch.state.totalXp).toBe(260);
    expect(rematch.state.history).toHaveLength(2);
  });

  it('orders match history newest-first and enforces the 100-record cap without losing lifetime stats/XP', () => {
    let state = createInitialProgressionState();
    const totalMatches = MAX_MATCH_HISTORY_RECORDS + 15; // 115

    for (let i = 1; i <= totalMatches; i += 1) {
      const minute = String(i % 60).padStart(2, '0');
      const hour = String(Math.floor(i / 60)).padStart(2, '0');
      const res = processCompletedMatch(
        state,
        makeCompletedMatch({
          matchId: `match-${String(i).padStart(3, '0')}`,
          completedAt: `2026-12-20T${hour}:${minute}:00.000Z`,
          correctAnswers: 1,
          questionsAttempted: 1,
          gatesCleared: 1,
          winnerId: i % 2 === 0 ? 'player1' : 'player2',
        }),
      );
      expect(res.rewarded).toBe(true);
      state = res.state;
    }

    expect(state.history).toHaveLength(MAX_MATCH_HISTORY_RECORDS);
    // Newest record is match-115; oldest retained record is match-016
    expect(state.history[0].matchId).toBe('match-115');
    expect(state.history[MAX_MATCH_HISTORY_RECORDS - 1].matchId).toBe('match-016');
    // Lifetime stats preserve all 115 rewarded matches
    expect(state.stats.totalMatches).toBe(115);
    expect(state.stats.wins).toBe(57);
    expect(state.stats.losses).toBe(58);
    expect(state.stats.totalCorrectAnswers).toBe(115);
    expect(state.rewardedMatchIds).toHaveLength(115);
  });
});
