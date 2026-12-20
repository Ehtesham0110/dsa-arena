import type { Difficulty, MatchStatus, Player2Mode, PlayerId } from '../engine/types';

export type MatchOutcome = 'WIN' | 'LOSS';

export type EligibleGameMode = Player2Mode;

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

export interface CompletedMatchInput {
  readonly matchId: string;
  readonly completedAt: string;
  readonly matchStatus: MatchStatus;
  readonly winnerId: PlayerId | null;
  readonly localPlayerId?: PlayerId;
  readonly mode: Player2Mode;
  readonly difficulty: Difficulty;
  readonly completionTimeSeconds: number | null;
  readonly checkpointCount: number;
  readonly gatesCleared: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
}

export interface XpBreakdown {
  readonly correctAnswerXp: number;
  readonly completionXp: number;
  readonly victoryBonusXp: number;
  readonly totalXp: number;
}

export interface MatchHistoryRecord {
  readonly matchId: string;
  readonly completedAt: string;
  readonly mode: EligibleGameMode;
  readonly difficulty: Difficulty;
  readonly result: MatchOutcome;
  readonly completionTimeSeconds: number | null;
  readonly gatesCleared: number;
  readonly checkpointCount: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly xpAwarded: number;
  readonly xpBreakdown: XpBreakdown;
}

export interface ProgressionStats {
  readonly totalMatches: number;
  readonly wins: number;
  readonly losses: number;
  readonly totalGatesCleared: number;
  readonly totalQuestionsAttempted: number;
  readonly totalCorrectAnswers: number;
  readonly accuracyPercent: number | null;
}

export interface ProgressionState {
  readonly totalXp: number;
  readonly rewardedMatchIds: readonly string[];
  /** Most recent completed matches ordered newest-first, capped at MAX_MATCH_HISTORY_RECORDS. */
  readonly history: readonly MatchHistoryRecord[];
  /** Cumulative lifetime statistics across all rewarded matches. */
  readonly stats: ProgressionStats;
}

export type ProcessMatchRejectReason =
  | 'INVALID_MATCH_ID'
  | 'INVALID_TIMESTAMP'
  | 'MATCH_INCOMPLETE'
  | 'NO_WINNER'
  | 'INELIGIBLE_MODE'
  | 'ALREADY_REWARDED'
  | 'INVALID_COUNTS';

export interface ProcessMatchResult {
  readonly state: ProgressionState;
  readonly rewarded: boolean;
  readonly reason?: ProcessMatchRejectReason;
  readonly record?: MatchHistoryRecord;
  readonly xpBreakdown?: XpBreakdown;
  readonly previousLevel: number;
  readonly newLevel: number;
  readonly leveledUp: boolean;
  readonly pendingLevelRewards: readonly LevelRewardMetadata[];
}
