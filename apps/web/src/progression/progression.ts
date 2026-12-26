import {
  createEmptyLearningAnalytics,
  updateLearningAnalytics,
} from './learningAnalytics';
import type {
  CompletedMatchInput,
  LevelCurveConfig,
  MatchHistoryRecord,
  MatchOutcome,
  ProcessMatchRejectReason,
  ProcessMatchResult,
  ProgressionState,
  ProgressionStats,
  XpRewardRules,
} from './progressionTypes';
import {
  DEFAULT_LEVEL_CURVE_CONFIG,
  DEFAULT_XP_REWARD_RULES,
  MAX_MATCH_HISTORY_RECORDS,
  calculateMatchXp,
  getLevelProgress,
  getUnlockedLevelRewards,
  isEligibleGameMode,
} from './xpRules';

export function createEmptyProgressionStats(): ProgressionStats {
  return {
    totalMatches: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    totalGatesCleared: 0,
    totalQuestionsAttempted: 0,
    totalCorrectAnswers: 0,
    accuracyPercent: null,
  };
}

export function createInitialProgressionState(): ProgressionState {
  return {
    totalXp: 0,
    rewardedMatchIds: [],
    history: [],
    stats: createEmptyProgressionStats(),
    learning: createEmptyLearningAnalytics(),
  };
}

export function hasMatchBeenRewarded(
  state: ProgressionState,
  matchId: string,
): boolean {
  const normalized = matchId.trim();
  if (!normalized) {
    return false;
  }
  return state.rewardedMatchIds.includes(normalized);
}

export function isNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

export function isValidTimestamp(timestamp: string): boolean {
  if (typeof timestamp !== 'string' || !timestamp.trim()) {
    return false;
  }
  return Number.isFinite(Date.parse(timestamp));
}

export function resolveMatchOutcome(input: CompletedMatchInput): MatchOutcome | null {
  if (input.finishReason === 'DRAW') {
    return input.winnerId === null ? 'DRAW' : null;
  }
  if (input.winnerId === null) {
    return null;
  }
  const localPlayerId = input.localPlayerId ?? 'player1';
  return input.winnerId === localPlayerId ? 'WIN' : 'LOSS';
}

export function validateCompletedMatchInput(
  state: ProgressionState,
  input: CompletedMatchInput,
): ProcessMatchRejectReason | null {
  if (typeof input.matchId !== 'string' || !input.matchId.trim()) {
    return 'INVALID_MATCH_ID';
  }
  if (hasMatchBeenRewarded(state, input.matchId)) {
    return 'ALREADY_REWARDED';
  }
  if (!isValidTimestamp(input.completedAt)) {
    return 'INVALID_TIMESTAMP';
  }
  if (input.matchStatus !== 'FINISHED') {
    return 'MATCH_INCOMPLETE';
  }
  if (input.finishReason === 'DRAW') {
    if (input.winnerId !== null) {
      return 'NO_WINNER';
    }
  } else if (input.winnerId !== 'player1' && input.winnerId !== 'player2') {
    return 'NO_WINNER';
  }
  if (!isEligibleGameMode(input.mode)) {
    return 'INELIGIBLE_MODE';
  }
  if (
    !isNonNegativeInteger(input.checkpointCount) ||
    !isNonNegativeInteger(input.gatesCleared) ||
    !isNonNegativeInteger(input.questionsAttempted) ||
    !isNonNegativeInteger(input.correctAnswers)
  ) {
    return 'INVALID_COUNTS';
  }
  if (
    input.gatesCleared > input.checkpointCount ||
    input.correctAnswers > input.questionsAttempted ||
    (input.completionTimeSeconds !== null &&
      (!Number.isFinite(input.completionTimeSeconds) || input.completionTimeSeconds < 0))
  ) {
    return 'INVALID_COUNTS';
  }

  if (input.questionOutcomes !== undefined) {
    let sumAttempts = 0;
    let sumCorrect = 0;
    for (const outcome of input.questionOutcomes) {
      if (
        !isNonNegativeInteger(outcome.checkpointIndex) ||
        !isNonNegativeInteger(outcome.attempts) ||
        !isNonNegativeInteger(outcome.timedOutCount) ||
        typeof outcome.puzzleId !== 'string' ||
        !outcome.puzzleId.trim() ||
        typeof outcome.topic !== 'string' ||
        !outcome.topic.trim() ||
        (outcome.correct && outcome.attempts <= 0)
      ) {
        return 'INVALID_COUNTS';
      }
      sumAttempts += outcome.attempts;
      if (outcome.correct) {
        sumCorrect += 1;
      }
    }
    if (
      sumAttempts !== input.questionsAttempted ||
      sumCorrect !== input.correctAnswers
    ) {
      return 'INVALID_COUNTS';
    }
  }

  return null;
}

function updateStatsWithRecord(
  stats: ProgressionStats,
  record: MatchHistoryRecord,
): ProgressionStats {
  const totalMatches = stats.totalMatches + 1;
  const wins = stats.wins + (record.result === 'WIN' ? 1 : 0);
  const losses = stats.losses + (record.result === 'LOSS' ? 1 : 0);
  const draws = stats.draws + (record.result === 'DRAW' ? 1 : 0);
  const totalGatesCleared = stats.totalGatesCleared + record.gatesCleared;
  const totalQuestionsAttempted =
    stats.totalQuestionsAttempted + record.questionsAttempted;
  const totalCorrectAnswers = stats.totalCorrectAnswers + record.correctAnswers;
  const accuracyPercent =
    totalQuestionsAttempted > 0
      ? Math.round((totalCorrectAnswers / totalQuestionsAttempted) * 100)
      : null;

  return {
    totalMatches,
    wins,
    losses,
    draws,
    totalGatesCleared,
    totalQuestionsAttempted,
    totalCorrectAnswers,
    accuracyPercent,
  };
}

/**
 * Sorts records newest-first by completion timestamp (falling back to matchId for
 * deterministic tie-breaking) and enforces the history record cap.
 */
export function appendHistoryRecord(
  existing: readonly MatchHistoryRecord[],
  record: MatchHistoryRecord,
  maxRecords: number = MAX_MATCH_HISTORY_RECORDS,
): readonly MatchHistoryRecord[] {
  const safeMax = Math.max(0, Math.floor(maxRecords));
  if (safeMax === 0) {
    return [];
  }
  const combined = [record, ...existing];
  combined.sort((a, b) => {
    const timeDiff = Date.parse(b.completedAt) - Date.parse(a.completedAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return b.matchId.localeCompare(a.matchId);
  });
  return combined.slice(0, safeMax);
}

/**
 * Pure, deterministic match-reward processor.
 *
 * Exactly-once design for Milestone 3.5.2 persistence store:
 * 1. `matchStore` assigns a unique `matchId` on every `initialize()` and `reset()`,
 *    so rematches always produce distinct IDs even with identical seed/settings.
 * 2. When a match transitions to `FINISHED`, the progression store calls
 *    `processCompletedMatch(state, input)` using that unique `matchId`.
 * 3. `state.rewardedMatchIds` is persisted atomically alongside `totalXp`, `stats`,
 *    and `history` in the same localStorage key. Re-renders, VictoryOverlay remounts,
 *    or duplicate completion events with the same `matchId` are rejected cleanly
 *    with `reason: 'ALREADY_REWARDED'` and return the previous `state` unchanged.
 */
export function processCompletedMatch(
  state: ProgressionState,
  input: CompletedMatchInput,
  rules: XpRewardRules = DEFAULT_XP_REWARD_RULES,
  curve: LevelCurveConfig = DEFAULT_LEVEL_CURVE_CONFIG,
  maxHistoryRecords: number = MAX_MATCH_HISTORY_RECORDS,
): ProcessMatchResult {
  const previousLevel = getLevelProgress(state.totalXp, curve).level;
  const rejectReason = validateCompletedMatchInput(state, input);

  if (rejectReason !== null) {
    return {
      state,
      rewarded: false,
      reason: rejectReason,
      previousLevel,
      newLevel: previousLevel,
      leveledUp: false,
      pendingLevelRewards: [],
    };
  }

  const normalizedMatchId = input.matchId.trim();
  const result = resolveMatchOutcome(input)!;
  const xpBreakdown = calculateMatchXp(input.correctAnswers, result, rules);

  const record: MatchHistoryRecord = {
    matchId: normalizedMatchId,
    completedAt: input.completedAt,
    mode: input.mode,
    difficulty: input.difficulty,
    result,
    completionTimeSeconds: input.completionTimeSeconds,
    gatesCleared: input.gatesCleared,
    checkpointCount: input.checkpointCount,
    questionsAttempted: input.questionsAttempted,
    correctAnswers: input.correctAnswers,
    xpAwarded: xpBreakdown.totalXp,
    xpBreakdown,
    ...(input.questionOutcomes
      ? {
          questionOutcomes: input.questionOutcomes.map((item) => ({ ...item })),
        }
      : {}),
  };

  const nextTotalXp = state.totalXp + xpBreakdown.totalXp;
  const nextLevel = getLevelProgress(nextTotalXp, curve).level;
  const nextState: ProgressionState = {
    totalXp: nextTotalXp,
    rewardedMatchIds: [normalizedMatchId, ...state.rewardedMatchIds],
    history: appendHistoryRecord(state.history, record, maxHistoryRecords),
    stats: updateStatsWithRecord(state.stats, record),
    learning: updateLearningAnalytics(state.learning, input.questionOutcomes),
  };

  return {
    state: nextState,
    rewarded: true,
    record,
    xpBreakdown,
    previousLevel,
    newLevel: nextLevel,
    leveledUp: nextLevel > previousLevel,
    pendingLevelRewards: getUnlockedLevelRewards(previousLevel, nextLevel),
  };
}
