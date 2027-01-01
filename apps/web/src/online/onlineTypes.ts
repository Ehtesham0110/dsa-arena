import type {
  CourseProfile,
  Difficulty,
  LearningAnalyticsState,
  LevelProgress,
  LevelRewardMetadata,
  MatchFinishReason,
  MatchOutcome,
  MatchQuestionOutcome,
  OnlinePlayerConnectionState,
  PlayerId,
  ProgressionStats,
  SanitizedOnlineMatchSnapshot,
  XpBreakdown,
} from '@dsa-arena/shared';
import type { CharacterAppearance } from '../profile';

export type OnlineFriendStatus = 'ONLINE' | 'IN_PARTY' | 'OFFLINE';

export type OnlineConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'UNAVAILABLE';

export interface OnlineUserProfile {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly totalXp: number;
  readonly appearance: CharacterAppearance;
}

export interface OnlineFriendSummary extends OnlineUserProfile {
  readonly status: OnlineFriendStatus;
}

export interface OnlineFriendRequest {
  readonly requesterId: string;
  readonly recipientId: string;
  readonly friend: OnlineUserProfile;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly createdAt: string;
}

export interface OnlineRoomInvitation {
  readonly inviteId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly sender: OnlineUserProfile;
  readonly recipient: OnlineUserProfile;
  readonly difficulty: Difficulty;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly expiresAt: string;
}

export interface OnlineRoomParticipant {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly appearance: CharacterAppearance;
  readonly slot: PlayerId;
  readonly isHost: boolean;
  readonly isReady: boolean;
}

export interface OnlineRoomSnapshot {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly difficulty: Difficulty;
  readonly status: 'OPEN' | 'READY';
  readonly capacity: number;
  readonly participants: readonly OnlineRoomParticipant[];
  readonly slots: {
    readonly player1: OnlineRoomParticipant | null;
    readonly player2: OnlineRoomParticipant | null;
  };
}

export interface OnlineMatchParticipantInfo {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly slot: PlayerId;
  readonly appearance: CharacterAppearance;
}

export interface OnlineStartMatchResult {
  readonly matchId: string;
  readonly roomId: string;
  readonly phase: 'COUNTDOWN' | 'RUNNING' | 'FINISHED';
  readonly countdownMs: number;
  readonly startAtServerMs: number;
  readonly trackSeed: number;
}

export interface OnlineSubmitAnswerAck {
  readonly queued: true;
  readonly checkpointIndex: number;
}

export interface OnlineMatchInitPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly difficulty: Difficulty;
  readonly courseProfile: CourseProfile;
  readonly trackSeed: number;
  readonly countdownMs: number;
  readonly countdownRemainingMs?: number;
  readonly serverTimeMs: number;
  readonly startAtServerMs: number;
  readonly localPlayerId: PlayerId;
  readonly lastInputSeq?: number;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  };
  readonly snapshot: SanitizedOnlineMatchSnapshot;
}

export interface OnlineMatchStatePayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly countdownRemainingMs: number;
  readonly localPlayerId: PlayerId;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly snapshot: SanitizedOnlineMatchSnapshot;
}

export interface OnlineMatchProgressionResult {
  readonly matchId: string;
  readonly userId: string;
  readonly slot: PlayerId;
  readonly outcome: MatchOutcome;
  readonly xpBreakdown: XpBreakdown;
  readonly previousTotalXp: number;
  readonly newTotalXp: number;
  readonly previousLevel: number;
  readonly newLevel: number;
  readonly leveledUp: boolean;
  readonly levelProgress: LevelProgress;
  readonly newlyUnlockedBadges: readonly LevelRewardMetadata[];
  readonly unlockedBadges: readonly string[];
  readonly stats: ProgressionStats;
  readonly credited: boolean;
  readonly alreadyCredited: boolean;
}

export interface OnlineMatchHistoryEntry {
  readonly matchId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly mode: 'ONLINE_HUMAN';
  readonly difficulty: Difficulty;
  readonly courseProfile: CourseProfile;
  readonly finishReason: MatchFinishReason;
  readonly result: MatchOutcome;
  readonly completionTimeSeconds: number | null;
  readonly durationSeconds: number;
  readonly gatesCleared: number;
  readonly checkpointCount: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly heartsRemaining: number;
  readonly xpAwarded: number;
  readonly xpBreakdown: XpBreakdown;
  readonly opponent: {
    readonly userId: string;
    readonly username: string;
    readonly outcome: MatchOutcome;
  } | null;
  readonly questionOutcomes: readonly MatchQuestionOutcome[];
}

export interface OnlineProgressionApiResponse {
  readonly user: OnlineUserProfile;
  readonly levelProgress: LevelProgress;
  readonly stats: ProgressionStats;
  readonly unlockedBadges: readonly string[];
  readonly history: readonly OnlineMatchHistoryEntry[];
  readonly learning: LearningAnalyticsState;
}

export type OnlineProgressionStatus = 'IDLE' | 'LOADING' | 'READY' | 'ERROR';

// History confirms the award and current progress, but supplies no prior level.
type OnlineRewardReceipt = Pick<OnlineMatchProgressionResult,
  'matchId' | 'userId' | 'outcome' | 'xpBreakdown' | 'levelProgress'
> & Partial<Pick<OnlineMatchProgressionResult,
  'previousLevel' | 'leveledUp' | 'newlyUnlockedBadges'
>>;

export interface OnlineProgressionState {
  readonly status: OnlineProgressionStatus;
  readonly loaded: boolean;
  readonly error: string | null;
  readonly totalXp: number;
  readonly levelProgress: LevelProgress;
  readonly stats: ProgressionStats;
  readonly unlockedBadges: readonly string[];
  readonly history: readonly OnlineMatchHistoryEntry[];
  readonly learning: LearningAnalyticsState;
  readonly lastMatchResult: OnlineRewardReceipt | null;
  readonly updatedAtMs: number | null;
}

export interface OnlineMatchFinishedPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly elapsedSeconds: number;
  readonly finishReason: MatchFinishReason | null;
  readonly winnerId: PlayerId | null;
  readonly localPlayerId: PlayerId;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  };
  readonly snapshot: SanitizedOnlineMatchSnapshot;
  readonly progression?: OnlineMatchProgressionResult | null;
}

export interface OnlineMatchConnectionStatusPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly graceMs: number;
  readonly connections: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
}

export interface OnlineReconnectMatchResult {
  readonly match: OnlineMatchInitPayload;
  readonly restored: true;
}

export type OnlineRematchStatus =
  | 'REQUESTED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'CANCELLED';

export type OnlineRematchVote = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface OnlineRematchStatePayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly status: OnlineRematchStatus;
  readonly requestedBy: PlayerId;
  readonly declinedBy: PlayerId | null;
  readonly votes: Readonly<Record<PlayerId, OnlineRematchVote>>;
  readonly expiresAtMs: number | null;
  readonly remainingMs: number;
  readonly serverTimeMs: number;
  readonly reason?: string;
  readonly newMatchId?: string | null;
}

export interface OnlineRematchActionResult {
  readonly rematch: OnlineRematchStatePayload;
  readonly startedMatch: OnlineStartMatchResult | null;
}

export type OnlineClientMatchPhase = 'IDLE' | 'COUNTDOWN' | 'RACING' | 'FINISHED';

export interface OnlineMatchClientError {
  readonly code: string;
  readonly message: string;
}

export interface OnlineMatchClientState {
  readonly phase: OnlineClientMatchPhase;
  readonly matchId: string | null;
  readonly roomId: string | null;
  readonly difficulty: Difficulty | null;
  readonly courseProfile: CourseProfile | null;
  readonly trackSeed: number | null;
  readonly countdownMs: number;
  readonly countdownRemainingMs: number;
  readonly serverTimeMs: number | null;
  readonly startAtServerMs: number | null;
  readonly localPlayerId: PlayerId | null;
  readonly players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  } | null;
  readonly latestSnapshot: SanitizedOnlineMatchSnapshot | null;
  readonly finishedResult: OnlineMatchFinishedPayload | null;
  readonly rematch: OnlineRematchStatePayload | null;
  readonly connections: Readonly<Record<PlayerId, OnlinePlayerConnectionState>> | null;
  readonly reconnecting: boolean;
  readonly localReconnectDeadlineMs: number | null;
  readonly localGraceRemainingMs: number;
  readonly recoveryNotice: string | null;
  readonly lastInputSeq: number;
  readonly pendingAnswerCheckpointIndex: number | null;
  readonly error: OnlineMatchClientError | null;
}

export interface OnlineState {
  readonly status: OnlineConnectionStatus;
  readonly user: OnlineUserProfile | null;
  readonly progression: OnlineProgressionState;
  readonly friends: readonly OnlineFriendSummary[];
  readonly incomingRequests: readonly OnlineFriendRequest[];
  readonly outgoingRequests: readonly OnlineFriendRequest[];
  readonly roomInvitations: readonly OnlineRoomInvitation[];
  readonly activeRoom: OnlineRoomSnapshot | null;
  readonly activeMatch: OnlineMatchClientState;
  readonly notice: string | null;
  readonly error: string | null;
}
