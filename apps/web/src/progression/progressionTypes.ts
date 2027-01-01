import type {
  Difficulty,
  LearningAnalyticsState,
  LearningDimensionStats,
  LevelCurveConfig,
  LevelProgress,
  LevelRewardMetadata,
  MatchFinishReason,
  MatchOutcome,
  MatchQuestionOutcome,
  MatchStatus,
  Player2Mode,
  PlayerId,
  ProgressionStats,
  PuzzleCategory,
  XpBreakdown,
  XpRewardRules,
} from '@dsa-arena/shared';

export type {
  LearningAnalyticsState,
  LearningDimensionStats,
  LevelCurveConfig,
  LevelProgress,
  LevelRewardMetadata,
  MatchOutcome,
  MatchQuestionOutcome,
  ProgressionStats,
  XpBreakdown,
  XpRewardRules,
};

export type EligibleGameMode = Player2Mode;

export interface StruggledTopicInsight {
  readonly topic: string;
  readonly category: PuzzleCategory;
  readonly difficulty: Difficulty;
  readonly attempts: number;
  readonly solved: boolean;
  readonly timedOutCount: number;
  readonly explanation?: string;
}

export interface MatchLearningSummary {
  readonly hasTopicBreakdown: boolean;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly matchAccuracyPercent: number | null;
  readonly masteredTopics: readonly string[];
  readonly struggledTopics: readonly StruggledTopicInsight[];
}

export interface CompletedMatchInput {
  readonly matchId: string;
  readonly completedAt: string;
  readonly matchStatus: MatchStatus;
  readonly finishReason?: MatchFinishReason | null;
  readonly winnerId: PlayerId | null;
  readonly localPlayerId?: PlayerId;
  readonly mode: Player2Mode;
  readonly difficulty: Difficulty;
  readonly completionTimeSeconds: number | null;
  readonly checkpointCount: number;
  readonly gatesCleared: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly questionOutcomes?: readonly MatchQuestionOutcome[];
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
  readonly questionOutcomes?: readonly MatchQuestionOutcome[];
}

export interface ProgressionState {
  readonly totalXp: number;
  readonly rewardedMatchIds: readonly string[];
  /** Most recent completed matches ordered newest-first, capped at MAX_MATCH_HISTORY_RECORDS. */
  readonly history: readonly MatchHistoryRecord[];
  /** Cumulative lifetime statistics across all rewarded matches. */
  readonly stats: ProgressionStats;
  /** Topic-, category-, and difficulty-wise learning analytics from genuine match attempts. */
  readonly learning: LearningAnalyticsState;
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
