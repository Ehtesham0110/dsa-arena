import type { Difficulty, PuzzleCategory } from './types';

export type MatchOutcome = 'WIN' | 'LOSS' | 'DRAW';

export interface XpRewardRules {
  readonly xpPerCorrectAnswer: number;
  readonly raceCompletionXp: number;
  readonly victoryBonusXp: number;
}

export interface LevelCurveConfig {
  /** XP required to advance from Level 1 to Level 2. */
  readonly baseXpPerLevel: number;
  /** Additional XP added to the requirement for each subsequent level. */
  readonly xpStepPerLevel: number;
}

export interface LevelRewardMetadata {
  readonly level: number;
  readonly rewardKey: string;
  readonly label: string;
}

export interface LevelProgress {
  readonly totalXp: number;
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpRequiredForNextLevel: number;
  readonly xpToNextLevel: number;
  readonly progressPercent: number;
  readonly currentLevelFloorXp: number;
  readonly nextLevelThresholdXp: number;
}

export interface XpBreakdown {
  readonly correctAnswerXp: number;
  readonly completionXp: number;
  readonly victoryBonusXp: number;
  readonly totalXp: number;
}

export interface MatchQuestionOutcome {
  readonly checkpointIndex: number;
  readonly puzzleId: string;
  readonly category: PuzzleCategory;
  readonly topic: string;
  readonly difficulty: Difficulty;
  readonly question: string;
  readonly explanation?: string;
  readonly attempts: number;
  readonly correct: boolean;
  readonly timedOutCount: number;
}

export interface LearningDimensionStats {
  readonly attempted: number;
  readonly correct: number;
  readonly accuracyPercent: number | null;
}

export interface LearningAnalyticsState {
  /** Number of completed matches with genuine topic/category/difficulty breakdown. */
  readonly trackedMatches: number;
  /** Number of legacy/unclassified matches predating topic-level tracking. */
  readonly legacyUnclassifiedMatches: number;
  readonly byTopic: Readonly<Record<string, LearningDimensionStats>>;
  readonly byCategory: Readonly<Partial<Record<PuzzleCategory, LearningDimensionStats>>>;
  readonly byDifficulty: Readonly<Partial<Record<Difficulty, LearningDimensionStats>>>;
}

export interface ProgressionStats {
  readonly totalMatches: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly totalGatesCleared: number;
  readonly totalQuestionsAttempted: number;
  readonly totalCorrectAnswers: number;
  readonly accuracyPercent: number | null;
}

export const MAX_MATCH_HISTORY_RECORDS = 100;

export const DEFAULT_XP_REWARD_RULES: XpRewardRules = {
  xpPerCorrectAnswer: 10,
  raceCompletionXp: 30,
  victoryBonusXp: 50,
};

/**
 * Simple linear-step XP curve:
 * - Level 1 -> 2: 100 XP (cumulative 100)
 * - Level 2 -> 3: 150 XP (cumulative 250)
 * - Level 3 -> 4: 200 XP (cumulative 450)
 * - Level L -> L+1: baseXpPerLevel + (L - 1) * xpStepPerLevel
 */
export const DEFAULT_LEVEL_CURVE_CONFIG: LevelCurveConfig = {
  baseXpPerLevel: 100,
  xpStepPerLevel: 50,
};

/**
 * Placeholder reward milestone hooks for progression badges.
 */
export const LEVEL_REWARD_MILESTONES: readonly LevelRewardMetadata[] = [
  { level: 2, rewardKey: 'badge-starter', label: 'Circuit Rookie Badge' },
  { level: 5, rewardKey: 'badge-sprinter', label: 'Gate Sprinter Badge' },
  { level: 10, rewardKey: 'badge-master', label: 'Arena Tactician Badge' },
] as const;

export function normalizeTotalXp(totalXp: number): number {
  if (!Number.isFinite(totalXp) || totalXp < 0) {
    return 0;
  }
  return Math.floor(totalXp);
}

/**
 * XP required solely to advance from `level` to `level + 1`.
 */
export function getXpRequiredForLevelUp(
  level: number,
  curve: LevelCurveConfig = DEFAULT_LEVEL_CURVE_CONFIG,
): number {
  const safeLevel = Math.max(1, Math.floor(level));
  const base = Math.max(1, Math.floor(curve.baseXpPerLevel));
  const step = Math.max(0, Math.floor(curve.xpStepPerLevel));
  return base + (safeLevel - 1) * step;
}

/**
 * Deterministically derives player level, remaining XP, and progress percentage
 * from permanent cumulative XP.
 */
export function getLevelProgress(
  rawTotalXp: number,
  curve: LevelCurveConfig = DEFAULT_LEVEL_CURVE_CONFIG,
): LevelProgress {
  const totalXp = normalizeTotalXp(rawTotalXp);
  let level = 1;
  let currentLevelFloorXp = 0;
  let xpRequiredForNextLevel = getXpRequiredForLevelUp(level, curve);

  while (totalXp >= currentLevelFloorXp + xpRequiredForNextLevel) {
    currentLevelFloorXp += xpRequiredForNextLevel;
    level += 1;
    xpRequiredForNextLevel = getXpRequiredForLevelUp(level, curve);
  }

  const xpIntoLevel = totalXp - currentLevelFloorXp;
  const xpToNextLevel = xpRequiredForNextLevel - xpIntoLevel;
  const progressPercent = Math.round((xpIntoLevel / xpRequiredForNextLevel) * 100);

  return {
    totalXp,
    level,
    xpIntoLevel,
    xpRequiredForNextLevel,
    xpToNextLevel,
    progressPercent,
    currentLevelFloorXp,
    nextLevelThresholdXp: currentLevelFloorXp + xpRequiredForNextLevel,
  };
}

/**
 * Returns level-up reward metadata crossed between `previousLevel` (exclusive)
 * and `newLevel` (inclusive).
 */
export function getUnlockedLevelRewards(
  previousLevel: number,
  newLevel: number,
  milestones: readonly LevelRewardMetadata[] = LEVEL_REWARD_MILESTONES,
): readonly LevelRewardMetadata[] {
  if (newLevel <= previousLevel) {
    return [];
  }
  return milestones.filter(
    (item) => item.level > previousLevel && item.level <= newLevel,
  );
}

/**
 * Returns all badge reward keys unlocked up to and including `level`.
 */
export function getBadgeKeysForLevel(
  level: number,
  milestones: readonly LevelRewardMetadata[] = LEVEL_REWARD_MILESTONES,
): readonly string[] {
  const safeLevel = Math.max(1, Math.floor(level));
  return milestones
    .filter((item) => item.level <= safeLevel)
    .map((item) => item.rewardKey);
}

/**
 * Computes itemized XP earned for a validated completed match.
 */
export function calculateMatchXp(
  correctAnswers: number,
  outcome: MatchOutcome,
  rules: XpRewardRules = DEFAULT_XP_REWARD_RULES,
): XpBreakdown {
  const safeCorrect = Number.isFinite(correctAnswers)
    ? Math.max(0, Math.floor(correctAnswers))
    : 0;
  const correctAnswerXp = safeCorrect * Math.max(0, Math.floor(rules.xpPerCorrectAnswer));
  const completionXp =
    outcome === 'LOSS' ? 0 : Math.max(0, Math.floor(rules.raceCompletionXp));
  const victoryBonusXp =
    outcome === 'WIN' ? Math.max(0, Math.floor(rules.victoryBonusXp)) : 0;

  return {
    correctAnswerXp,
    completionXp,
    victoryBonusXp,
    totalXp: correctAnswerXp + completionXp + victoryBonusXp,
  };
}

export function computeAccuracyPercent(
  correct: number,
  attempted: number,
): number | null {
  if (attempted <= 0) {
    return null;
  }
  return Math.round((correct / attempted) * 100);
}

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

export function createEmptyLearningAnalytics(): LearningAnalyticsState {
  return {
    trackedMatches: 0,
    legacyUnclassifiedMatches: 0,
    byTopic: {},
    byCategory: {},
    byDifficulty: {},
  };
}

function addToLearningBucket(
  existing: LearningDimensionStats | undefined,
  attempts: number,
  correctDelta: number,
): LearningDimensionStats {
  const nextAttempted = (existing?.attempted ?? 0) + attempts;
  const nextCorrect = (existing?.correct ?? 0) + correctDelta;
  return {
    attempted: nextAttempted,
    correct: nextCorrect,
    accuracyPercent: computeAccuracyPercent(nextCorrect, nextAttempted),
  };
}

/**
 * Updates topic-, category-, and difficulty-wise learning analytics from a completed
 * match's genuine question outcomes.
 */
export function updateLearningAnalytics(
  current: LearningAnalyticsState,
  questionOutcomes?: readonly MatchQuestionOutcome[],
): LearningAnalyticsState {
  if (!questionOutcomes) {
    return {
      ...current,
      legacyUnclassifiedMatches: current.legacyUnclassifiedMatches + 1,
    };
  }

  const nextByTopic: Record<string, LearningDimensionStats> = { ...current.byTopic };
  const nextByCategory: Partial<Record<PuzzleCategory, LearningDimensionStats>> = {
    ...current.byCategory,
  };
  const nextByDifficulty: Partial<Record<Difficulty, LearningDimensionStats>> = {
    ...current.byDifficulty,
  };

  for (const item of questionOutcomes) {
    if (item.attempts <= 0) {
      continue;
    }
    const correctDelta = item.correct ? 1 : 0;
    nextByTopic[item.topic] = addToLearningBucket(
      nextByTopic[item.topic],
      item.attempts,
      correctDelta,
    );
    nextByCategory[item.category] = addToLearningBucket(
      nextByCategory[item.category],
      item.attempts,
      correctDelta,
    );
    nextByDifficulty[item.difficulty] = addToLearningBucket(
      nextByDifficulty[item.difficulty],
      item.attempts,
      correctDelta,
    );
  }

  return {
    trackedMatches: current.trackedMatches + 1,
    legacyUnclassifiedMatches: current.legacyUnclassifiedMatches,
    byTopic: nextByTopic,
    byCategory: nextByCategory,
    byDifficulty: nextByDifficulty,
  };
}
