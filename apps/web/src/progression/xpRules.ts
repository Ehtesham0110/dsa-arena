import type {
  EligibleGameMode,
  LevelCurveConfig,
  LevelProgress,
  LevelRewardMetadata,
  MatchOutcome,
  XpBreakdown,
  XpRewardRules,
} from './progressionTypes';

export const MAX_MATCH_HISTORY_RECORDS = 100;

export const ELIGIBLE_GAME_MODES: readonly EligibleGameMode[] = [
  'AUTO_RIVAL',
  'LOCAL_HUMAN',
  'ONLINE_HUMAN',
] as const;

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
 * Placeholder reward milestone hooks for future progression rewards (no shop yet).
 */
export const LEVEL_REWARD_MILESTONES: readonly LevelRewardMetadata[] = [
  { level: 2, rewardKey: 'badge-starter', label: 'Circuit Rookie Badge' },
  { level: 5, rewardKey: 'badge-sprinter', label: 'Gate Sprinter Badge' },
  { level: 10, rewardKey: 'badge-master', label: 'Arena Tactician Badge' },
] as const;

export function isEligibleGameMode(mode: string): mode is EligibleGameMode {
  return mode === 'AUTO_RIVAL' || mode === 'LOCAL_HUMAN' || mode === 'ONLINE_HUMAN';
}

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
 * Returns future level-up reward metadata crossed between `previousLevel` (exclusive)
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
