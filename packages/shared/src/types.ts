import type { DSA_TOPICS } from './constants';

export type PlayerId = 'player1' | 'player2';

export type Player2Mode = 'AUTO_RIVAL' | 'LOCAL_HUMAN' | 'ONLINE_HUMAN';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type DsaTopic = (typeof DSA_TOPICS)[number];

export type PuzzleCategory =
  | 'CODE_TRACING'
  | 'DATA_STRUCTURES'
  | 'DEBUGGING'
  | 'ALGORITHM_TRACING'
  | 'COMPLEXITY';

export interface PuzzleValidationError {
  readonly puzzleId: string;
  readonly index: number;
  readonly field: string;
  readonly message: string;
}

export interface PuzzleValidationResult {
  readonly valid: boolean;
  readonly errors: readonly PuzzleValidationError[];
}

export type MatchStatus = 'RACING' | 'FINISHED';

export type MatchFinishReason =
  | 'RACE_FINISH'
  | 'ELIMINATION'
  | 'DRAW'
  | 'DISCONNECT_FORFEIT';

export type PlayerStatus = 'RACING' | 'AT_CHECKPOINT' | 'FINISHED' | 'ELIMINATED';

export type CheckpointGateStatus = 'LOCKED' | 'UNLOCKED';

export type AnswerFeedbackKind = 'NONE' | 'INCORRECT' | 'TIMED_OUT' | 'UNLOCKED';

/**
 * Configurable timeout behavior when a player's checkpoint puzzle timer reaches 0.
 *
 * - 'COOLDOWN_RETRY': Locks submissions for `cooldownSeconds` with TIMED_OUT feedback,
 *   then resets the puzzle timer so the player can retry without softlocking.
 * - 'RESPAWN_SEGMENT': Moves the player back to the start of the current track segment
 *   and sets status to RACING while keeping the checkpoint LOCKED.
 * - 'HARD_EXPIRE': Keeps timeRemainingSeconds at 0 and blocks further submissions
 *   until an explicit reset or external handler intervenes.
 */
export type TimeoutPolicy =
  | {
      mode: 'COOLDOWN_RETRY';
      cooldownSeconds: number;
    }
  | {
      mode: 'RESPAWN_SEGMENT';
    }
  | {
      mode: 'HARD_EXPIRE';
    };

export interface PuzzleDefinition {
  readonly id: string;
  readonly category: PuzzleCategory;
  readonly topic: string;
  readonly difficulty: Difficulty;
  readonly question: string;
  readonly codeSnippet?: string;
  readonly options: readonly string[];
  readonly correctOptionIndex: number;
  readonly explanation: string;
  readonly timeLimitSeconds: number;
}

/**
 * Sanitized puzzle view safe for presentation/UI or future client transport
 * without exposing `correctOptionIndex`.
 */
export interface PublicPuzzlePrompt {
  readonly id: string;
  readonly category: PuzzleCategory;
  readonly topic: string;
  readonly difficulty: Difficulty;
  readonly question: string;
  readonly codeSnippet?: string;
  readonly options: readonly string[];
  readonly timeLimitSeconds: number;
}

export interface AdaptiveDifficultyInput {
  /** Explicit override if a match difficulty is forced (e.g., menu selection or tests). */
  readonly explicitDifficulty?: Difficulty;
  /** Combined historical accuracy across participants in [0, 1]. */
  readonly averageAccuracy?: number;
  /** Combined MMR / skill rating if available. */
  readonly averageRating?: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PlayerInput {
  readonly forward: boolean;
  readonly slide: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly jump?: boolean;
}

export type ObstacleKind =
  | 'STATIC_HURDLE'
  | 'MOVING_BARRIER'
  | 'OVERHEAD_BARRIER'
  | 'ROTATING_SWEEPER';

export type CourseProfile = 'compact' | 'full';

export type PlatformStyle = 'ANCHOR_ISLAND' | 'FLOATING_ISLAND' | 'SKY_BRIDGE' | 'CLOCK_ARENA';

export type PlatformShape = 'RECT' | 'CIRCLE';

export interface TrackPlatform {
  readonly id: string;
  readonly segmentIndex: number;
  /** Leading edge closest to start (`startZ >= endZ` along `-Z` progression). */
  readonly startZ: number;
  /** Trailing edge closest to finish (`startZ >= endZ`). */
  readonly endZ: number;
  /** Walkable deck elevation in meters (0 at start and checkpoint anchor platforms). */
  readonly topY: number;
  readonly style: PlatformStyle;
  /** Geometry footprint shape (`'RECT'` default, or `'CIRCLE'` for giant shared clock arenas). */
  readonly shape?: PlatformShape;
  /** Radius in meters when `shape === 'CIRCLE'`, centered at `(0, (startZ + endZ) * 0.5)`. */
  readonly circleRadius?: number;
  /** Optional half-width override; defaults to `track.laneHalfWidth` when omitted. */
  readonly halfWidth?: number;
  /** True when an open void gap follows immediately past `endZ`. */
  readonly hasGapAfter?: boolean;
  /** True when an open void gap precedes `startZ`. */
  readonly hasGapBefore?: boolean;
}

export type ObstacleSequencePattern =
  | 'SINGLE_INTRO'
  | 'DOUBLE_COMBO'
  | 'TRIPLE_CHALLENGE'
  | 'FINALE_GAUNTLET';

export interface CreateTrackConfigOptions {
  readonly checkpointCount?: number;
  readonly seed?: number;
  readonly courseProfile?: CourseProfile;
  readonly difficulty?: Difficulty;
  readonly segmentLength?: number;
  readonly finishSegmentLength?: number;
  readonly platforms?: readonly TrackPlatform[];
  readonly fallThresholdY?: number;
  readonly fallRespawnDelaySeconds?: number;
}

export interface TrackObstacle {
  readonly id: string;
  readonly segmentIndex: number;
  readonly kind: ObstacleKind;
  readonly z: number;
  /** Offset from each player's lane center X so both lanes share identical layouts. */
  readonly laneOffsetX: number;
  readonly width: number;
  /** Optional bottom clearance height for overhead obstacles (defaults to 0). */
  readonly minY?: number;
  readonly height: number;
  readonly depth: number;
  /** Optional horizontal oscillation parameters synchronized to match elapsedSeconds. */
  readonly moveRangeX?: number;
  readonly movePeriodSeconds?: number;
  readonly movePhaseOffset?: number;
  /** Optional rotating sweeper / clock-hand parameters synchronized to match elapsedSeconds. */
  readonly sweeperRadius?: number;
  readonly sweeperHubRadius?: number;
  readonly sweeperArmRadius?: number;
  readonly sweeperArmHeight?: number;
  readonly sweeperArmCount?: 1 | 2;
  readonly sweeperPeriodSeconds?: number;
  readonly sweeperPhaseOffset?: number;
  readonly sweeperDirection?: 1 | -1;
  /** `'LANE'` renders per-lane at `laneCenter + laneOffsetX`; `'COURSE_CENTER'` renders once centrally across both lanes. */
  readonly sweeperSpace?: 'LANE' | 'COURSE_CENTER';
}

export interface TrackCheckpoint {
  readonly index: number;
  readonly z: number;
}

export interface CourseCurveSample {
  readonly arcS: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CourseCurveData {
  readonly stepMeters: number;
  readonly minArcS: number;
  readonly maxArcS: number;
  readonly samples: readonly CourseCurveSample[];
}

export interface CourseWorldFrame {
  readonly centerPosition: Vec3;
  readonly worldPosition: Vec3;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly tangent3D: Vec3;
  readonly headingRadians: number;
  readonly pitchRadians: number;
}

export interface TrackConfig {
  readonly courseProfile: CourseProfile;
  readonly startZ: number;
  readonly finishZ: number;
  readonly fallThresholdY: number;
  readonly fallRespawnDelaySeconds: number;
  readonly laneCenters: Readonly<Record<PlayerId, number>>;
  readonly laneHalfWidth: number;
  readonly forwardSpeed: number;
  readonly slideSpeedMultiplier: number;
  readonly slideDurationSeconds: number;
  readonly slideCooldownSeconds: number;
  readonly strafeSpeed: number;
  readonly jumpVelocity: number;
  readonly gravity: number;
  readonly curve: CourseCurveData | null;
  readonly checkpoints: readonly TrackCheckpoint[];
  readonly platforms: readonly TrackPlatform[];
  readonly obstacles: readonly TrackObstacle[];
}

export interface AnswerFeedback {
  readonly kind: AnswerFeedbackKind;
  readonly message: string;
  readonly explanation?: string;
}

export interface PlayerCheckpointState {
  readonly checkpointIndex: number;
  readonly status: CheckpointGateStatus;
  readonly timeRemainingSeconds: number;
  readonly cooldownRemainingSeconds: number;
  readonly attempts: number;
  readonly timedOutCount: number;
  readonly lastSelectedOptionIndex: number | null;
  readonly feedback: AnswerFeedback;
}

export interface AutoRivalConfig {
  /** Speed multiplier in (0, 1] relative to standard player forwardSpeed. */
  readonly speedFactor: number;
  /** Probability in [0, 1] that Auto-Rival selects the correct option on an attempt. */
  readonly accuracy: number;
  /** Simulated thinking time range in seconds before Auto-Rival submits an answer. */
  readonly minThinkSeconds: number;
  readonly maxThinkSeconds: number;
}

export interface AutoRivalState {
  readonly thinkTimerSeconds: number;
  readonly targetThinkSeconds: number;
  readonly triedOptionIndices: readonly number[];
  readonly committedObstacleId?: string | null;
  readonly committedTargetOffsetX?: number | null;
}

export type PlayerFallPhase = 'NONE' | 'FALLING' | 'RESPAWNING';

export interface PlayerState {
  readonly id: PlayerId;
  readonly label: string;
  readonly position: Vec3;
  readonly worldPosition: Vec3;
  readonly headingRadians: number;
  readonly velocityY: number;
  readonly velocityZ: number;
  readonly isGrounded: boolean;
  readonly fallPhase: PlayerFallPhase;
  readonly fallRespawnRemainingSeconds: number;
  readonly fallStartedAtSeconds: number | null;
  readonly lastRespawnedAtSeconds: number | null;
  readonly slideRemainingSeconds: number;
  readonly slideCooldownRemainingSeconds: number;
  readonly staggerRemainingSeconds: number;
  readonly invulnerableRemainingSeconds: number;
  readonly lastLandedAtSeconds: number | null;
  readonly lastHitAtSeconds: number | null;
  readonly hearts: number;
  readonly maxHearts: number;
  readonly status: PlayerStatus;
  readonly currentCheckpointIndex: number;
  readonly checkpoints: readonly PlayerCheckpointState[];
  readonly finishTimeSeconds: number | null;
}

export interface MatchConfig {
  readonly courseProfile: CourseProfile;
  readonly hasCustomPlatforms?: boolean;
  readonly checkpointCount: number;
  readonly timeoutPolicy: TimeoutPolicy;
  readonly autoRival: AutoRivalConfig;
  readonly track: TrackConfig;
}

export interface MatchState {
  readonly status: MatchStatus;
  readonly finishReason: MatchFinishReason | null;
  readonly seed: number;
  readonly elapsedSeconds: number;
  readonly difficulty: Difficulty;
  readonly player2Mode: Player2Mode;
  readonly winnerId: PlayerId | null;
  readonly rngState: number;
  readonly config: MatchConfig;
  readonly puzzles: readonly PuzzleDefinition[];
  readonly players: Readonly<Record<PlayerId, PlayerState>>;
  readonly autoRivalState: AutoRivalState;
}

export type SubmitAnswerRejectReason =
  | 'MATCH_FINISHED'
  | 'PLAYER_ELIMINATED'
  | 'NOT_AT_CHECKPOINT'
  | 'ALREADY_UNLOCKED'
  | 'INVALID_OPTION'
  | 'TIMER_EXPIRED'
  | 'COOLDOWN_ACTIVE'
  | 'DUPLICATE_SUBMISSION';

export interface SubmitAnswerResult {
  readonly state: MatchState;
  readonly accepted: boolean;
  readonly correct: boolean;
  readonly unlockedCheckpointIndex: number | null;
  readonly eliminated?: boolean;
  readonly reason?: SubmitAnswerRejectReason;
}

export type TickAnswerSubmissions = Partial<Record<PlayerId, number>>;

export interface CreateMatchOptions {
  readonly checkpointCount?: number;
  readonly courseProfile?: CourseProfile;
  readonly trackOptions?: Omit<
    CreateTrackConfigOptions,
    'checkpointCount' | 'seed' | 'courseProfile'
  >;
  readonly player2Mode?: Player2Mode;
  readonly adaptiveDifficulty?: AdaptiveDifficultyInput;
  readonly timeoutPolicy?: TimeoutPolicy;
  readonly autoRival?: Partial<AutoRivalConfig>;
  readonly puzzlePool?: readonly PuzzleDefinition[];
  readonly excludePuzzleIds?: readonly string[];
  /** Public track/obstacle RNG seed (defaults to fresh seed). */
  readonly seed?: number;
  /** Optional server-private puzzle RNG seed (defaults to `seed` for deterministic offline matches). */
  readonly puzzleSeed?: number;
}
