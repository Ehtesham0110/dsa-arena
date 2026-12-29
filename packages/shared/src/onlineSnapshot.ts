import { toPublicPuzzlePrompt } from './puzzles';
import type {
  AnswerFeedback,
  CheckpointGateStatus,
  CourseProfile,
  Difficulty,
  MatchFinishReason,
  MatchState,
  MatchStatus,
  Player2Mode,
  PlayerFallPhase,
  PlayerId,
  PlayerStatus,
  PublicPuzzlePrompt,
  PuzzleCategory,
  Vec3,
} from './types';

export type OnlineMatchPhase = 'COUNTDOWN' | 'RACING' | 'FINISHED';

export interface OnlinePlayerConnectionState {
  readonly connected: boolean;
  readonly disconnectedAtMs: number | null;
  readonly reconnectDeadlineMs: number | null;
  readonly graceRemainingMs: number;
}

export interface OnlinePlayerIdentity {
  readonly userId: string;
  readonly username: string;
  readonly friendCode?: string;
  readonly level?: number;
  readonly slot: PlayerId;
}

export interface SanitizedOnlineCheckpointState {
  readonly checkpointIndex: number;
  readonly status: CheckpointGateStatus;
  readonly timeRemainingSeconds: number;
  readonly cooldownRemainingSeconds: number;
  readonly attempts: number;
  readonly timedOutCount: number;
  readonly lastSelectedOptionIndex: number | null;
  readonly feedback: AnswerFeedback;
}

export interface SanitizedOnlinePlayerState {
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
  readonly checkpoints: readonly SanitizedOnlineCheckpointState[];
  /**
   * Public prompt for this player's active unresolved checkpoint only.
   * Never includes `correctOptionIndex` or `explanation`, and is `null`
   * for non-active checkpoints or other viewers when scoped to `viewerPlayerId`.
   */
  readonly activePuzzle: PublicPuzzlePrompt | null;
  readonly finishTimeSeconds: number | null;
}

export interface PostMatchPuzzleDisclosure {
  readonly checkpointIndex: number;
  readonly id: string;
  readonly category: PuzzleCategory;
  readonly topic: string;
  readonly difficulty: Difficulty;
  readonly question: string;
  readonly options: readonly string[];
  readonly correctOptionIndex: number;
  readonly explanation: string;
}

export interface SanitizedOnlineMatchSnapshot {
  readonly matchId: string;
  readonly phase: OnlineMatchPhase;
  readonly tick: number;
  readonly elapsedSeconds: number;
  readonly difficulty: Difficulty;
  readonly player2Mode: Player2Mode;
  readonly courseProfile: CourseProfile;
  readonly checkpointCount: number;
  /** Public track/obstacle seed so both clients reconstruct identical course geometry without knowing `puzzleSeed`. */
  readonly trackSeed: number;
  readonly status: MatchStatus;
  readonly finishReason: MatchFinishReason | null;
  readonly winnerId: PlayerId | null;
  readonly players: Readonly<Record<PlayerId, SanitizedOnlinePlayerState>>;
  /** Revealed exclusively once `status === 'FINISHED'` for post-race review. */
  readonly disclosures?: readonly PostMatchPuzzleDisclosure[];
}

export interface SerializeOnlineMatchOptions {
  readonly matchId: string;
  readonly tick: number;
  readonly phase?: OnlineMatchPhase;
  /** When specified, exposes active puzzle prompt/explanations strictly to that viewer slot. */
  readonly viewerPlayerId?: PlayerId;
  /**
   * Explicitly opt in to post-match disclosure bundles once both `state.status === 'FINISHED'`
   * and `phase === 'FINISHED'`. Defaults to `true` only for finished matches.
   */
  readonly includePostMatchDisclosures?: boolean;
}

const PRIVATE_PUZZLE_KEYS = new Set([
  'correctOptionIndex',
  'correctAnswer',
  'answerKey',
  'expectedOptionIndex',
  'solutionIndex',
  'puzzleSeed',
  'rngState',
  'autoRivalState',
  'puzzles',
  'puzzlePool',
  'serverPuzzlePool',
  'onlinePuzzlePool',
  'milestonePuzzles',
  'offlineAiPuzzles',
]);

function sanitizeCheckpointFeedback(
  feedback: AnswerFeedback,
  allowExplanation: boolean,
): AnswerFeedback {
  if (!allowExplanation || feedback.explanation === undefined) {
    return {
      kind: feedback.kind,
      message: feedback.message,
    };
  }
  return {
    kind: feedback.kind,
    message: feedback.message,
    explanation: feedback.explanation,
  };
}

function serializeOnlinePlayer(
  state: MatchState,
  playerId: PlayerId,
  viewerPlayerId?: PlayerId,
): SanitizedOnlinePlayerState {
  const player = state.players[playerId];
  const isViewerOrPublic =
    viewerPlayerId === undefined || viewerPlayerId === playerId;
  const activePuzzleDef =
    isViewerOrPublic && player.status === 'AT_CHECKPOINT'
      ? state.puzzles[player.currentCheckpointIndex]
      : undefined;

  return {
    id: player.id,
    label: player.label,
    position: { ...player.position },
    worldPosition: { ...player.worldPosition },
    headingRadians: player.headingRadians,
    velocityY: player.velocityY,
    velocityZ: player.velocityZ,
    isGrounded: player.isGrounded,
    fallPhase: player.fallPhase,
    fallRespawnRemainingSeconds: player.fallRespawnRemainingSeconds,
    fallStartedAtSeconds: player.fallStartedAtSeconds,
    lastRespawnedAtSeconds: player.lastRespawnedAtSeconds,
    slideRemainingSeconds: player.slideRemainingSeconds,
    slideCooldownRemainingSeconds: player.slideCooldownRemainingSeconds,
    staggerRemainingSeconds: player.staggerRemainingSeconds,
    invulnerableRemainingSeconds: player.invulnerableRemainingSeconds,
    lastLandedAtSeconds: player.lastLandedAtSeconds,
    lastHitAtSeconds: player.lastHitAtSeconds,
    hearts: player.hearts,
    maxHearts: player.maxHearts,
    status: player.status,
    currentCheckpointIndex: player.currentCheckpointIndex,
    checkpoints: player.checkpoints.map((cp) => ({
      checkpointIndex: cp.checkpointIndex,
      status: cp.status,
      timeRemainingSeconds: cp.timeRemainingSeconds,
      cooldownRemainingSeconds: cp.cooldownRemainingSeconds,
      attempts: cp.attempts,
      timedOutCount: cp.timedOutCount,
      lastSelectedOptionIndex: cp.lastSelectedOptionIndex,
      feedback: sanitizeCheckpointFeedback(
        cp.feedback,
        isViewerOrPublic && cp.status === 'UNLOCKED',
      ),
    })),
    activePuzzle: activePuzzleDef ? toPublicPuzzlePrompt(activePuzzleDef) : null,
    finishTimeSeconds: player.finishTimeSeconds,
  };
}

/**
 * Produces a strictly sanitized, JSON-serializable online snapshot without mutating `state`.
 * Excludes answer keys, private puzzle seeds, internal server PRNG state, and pre-finish explanations.
 */
export function serializeOnlineMatchSnapshot(
  state: MatchState,
  options: SerializeOnlineMatchOptions,
): SanitizedOnlineMatchSnapshot {
  const phase: OnlineMatchPhase =
    options.phase ?? (state.status === 'FINISHED' ? 'FINISHED' : 'RACING');
  const isFinished = state.status === 'FINISHED' && phase === 'FINISHED';
  const emitDisclosures =
    isFinished && (options.includePostMatchDisclosures ?? true);

  const snapshot: SanitizedOnlineMatchSnapshot = {
    matchId: options.matchId,
    phase,
    tick: Math.max(0, Math.floor(options.tick)),
    elapsedSeconds: state.elapsedSeconds,
    difficulty: state.difficulty,
    player2Mode: state.player2Mode,
    courseProfile: state.config.courseProfile,
    checkpointCount: state.config.checkpointCount,
    trackSeed: state.seed,
    status: state.status,
    finishReason: state.finishReason,
    winnerId: state.winnerId,
    players: {
      player1: serializeOnlinePlayer(state, 'player1', options.viewerPlayerId),
      player2: serializeOnlinePlayer(state, 'player2', options.viewerPlayerId),
    },
    ...(emitDisclosures
      ? {
          disclosures: state.puzzles.map((puzzle, idx) => ({
            checkpointIndex: idx,
            id: puzzle.id,
            category: puzzle.category,
            topic: puzzle.topic,
            difficulty: puzzle.difficulty,
            question: puzzle.question,
            options: [...puzzle.options],
            correctOptionIndex: puzzle.correctOptionIndex,
            explanation: puzzle.explanation,
          })),
        }
      : {}),
  };

  return snapshot;
}

/**
 * Recursive guard verifying that an active-match serialized payload contains
 * zero server-private keys (`correctOptionIndex`, `puzzleSeed`, `rngState`, etc.),
 * zero alternate answer-key field names, and zero explanations inside `activePuzzle`.
 */
export function containsPrivateMatchSecrets(
  value: unknown,
  options?: { readonly allowPostMatchDisclosures?: boolean },
): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsPrivateMatchSecrets(item, options));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_PUZZLE_KEYS.has(key)) {
      return true;
    }
    if (key === 'activePuzzle' && nested && typeof nested === 'object') {
      if ('explanation' in (nested as Record<string, unknown>)) {
        return true;
      }
    }
    if (key === 'disclosures') {
      if (options?.allowPostMatchDisclosures) {
        continue;
      }
      return true;
    }
    if (containsPrivateMatchSecrets(nested, options)) {
      return true;
    }
  }
  return false;
}
