import {
  containsPrivateMatchSecrets,
  createInitialMatchState,
  nextRandom,
  normalizeSeed,
  selectMatchPuzzles,
  serializeOnlineMatchSnapshot,
  submitPuzzleAnswer,
  validatePuzzleBank,
} from '@dsa-arena/shared';
import type {
  CourseProfile,
  Difficulty,
  MatchState,
  PlayerId,
  PuzzleDefinition,
  SanitizedOnlineMatchSnapshot,
  SubmitAnswerResult,
} from '@dsa-arena/shared';
import type { OnlineMatchPhase } from '@dsa-arena/shared';
import { ONLINE_PUZZLE_POOL } from './onlinePuzzlePool';

export interface CreateServerOnlineMatchOptions {
  readonly matchId: string;
  readonly difficulty: Difficulty;
  readonly trackSeed?: number;
  readonly puzzleSeed?: number;
  readonly checkpointCount?: number;
  readonly courseProfile?: CourseProfile;
  readonly excludePuzzleIds?: readonly string[];
  readonly player1Label?: string;
  readonly player2Label?: string;
}

export interface ServerOnlineMatchSnapshots {
  readonly player1: SanitizedOnlineMatchSnapshot;
  readonly player2: SanitizedOnlineMatchSnapshot;
}

export interface ServerOnlineMatchSetup {
  readonly state: MatchState;
  readonly snapshots: ServerOnlineMatchSnapshots;
}

export interface SubmitServerOnlineAnswerOptions {
  readonly matchId: string;
  readonly tick: number;
  readonly playerId: PlayerId;
  readonly optionIndex: number;
  readonly phase?: OnlineMatchPhase;
}

export interface SubmitServerOnlineAnswerResult {
  readonly result: SubmitAnswerResult;
  readonly state: MatchState;
  readonly snapshots: ServerOnlineMatchSnapshots;
}

function deriveQuestionShuffleSeed(
  puzzleSeed: number,
  puzzleId: string,
  checkpointIndex: number,
): number {
  let hash = normalizeSeed(puzzleSeed) ^ Math.imul(checkpointIndex + 1, 0x9e3779b1);
  for (let i = 0; i < puzzleId.length; i += 1) {
    hash = Math.imul(hash ^ puzzleId.charCodeAt(i), 0x01000193);
  }
  let state = (hash >>> 0) || 0x5f3759df;
  // Warm up PRNG state so nearby seeds/IDs decouple cleanly across questions
  for (let w = 0; w < 3; w += 1) {
    state = nextRandom(state).rngState;
  }
  return state;
}

/**
 * Deterministically shuffles a puzzle's options using Fisher-Yates seeded by
 * `(puzzleSeed, checkpointIndex, puzzle.id)` and remaps `correctOptionIndex`.
 * Returns a fresh PuzzleDefinition without mutating the source pool entry.
 */
export function shufflePuzzleOptions(
  puzzle: PuzzleDefinition,
  puzzleSeed: number,
  checkpointIndex = 0,
): PuzzleDefinition {
  if (puzzle.options.length <= 1) {
    return {
      ...puzzle,
      options: [...puzzle.options],
    };
  }

  let rngState = deriveQuestionShuffleSeed(puzzleSeed, puzzle.id, checkpointIndex);
  const indices = puzzle.options.map((_, idx) => idx);

  for (let i = indices.length - 1; i > 0; i -= 1) {
    const roll = nextRandom(rngState);
    rngState = roll.rngState;
    const j = Math.floor(roll.value * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  const shuffledOptions = indices.map((origIdx) => puzzle.options[origIdx]);
  const remappedCorrectIndex = indices.indexOf(puzzle.correctOptionIndex);

  return {
    ...puzzle,
    options: shuffledOptions,
    correctOptionIndex: remappedCorrectIndex,
  };
}

function shuffleMatchPuzzles(
  puzzles: readonly PuzzleDefinition[],
  puzzleSeed: number,
): readonly PuzzleDefinition[] {
  return puzzles.map((puzzle, checkpointIndex) =>
    shufflePuzzleOptions(puzzle, puzzleSeed, checkpointIndex),
  );
}

/**
 * Selects an authoritative puzzle sequence exclusively from the server-private pool
 * with match-seeded shuffled answer options and remapped `correctOptionIndex`.
 */
export function selectServerOnlinePuzzles(
  difficulty: Difficulty,
  checkpointCount: number,
  puzzleSeed: number,
  excludePuzzleIds: readonly string[] = [],
): { readonly puzzles: readonly PuzzleDefinition[]; readonly rngState: number } {
  const selection = selectMatchPuzzles(
    difficulty,
    checkpointCount,
    ONLINE_PUZZLE_POOL,
    puzzleSeed,
    excludePuzzleIds,
  );
  return {
    puzzles: shuffleMatchPuzzles(selection.puzzles, puzzleSeed),
    rngState: selection.rngState,
  };
}

/**
 * Produces a strictly sanitized viewer-scoped snapshot and asserts that no
 * server-private answer keys or secrets are present in the serialized payload.
 */
export function serializeSafeViewerSnapshot(
  state: MatchState,
  options: {
    readonly matchId: string;
    readonly tick: number;
    readonly viewerPlayerId: PlayerId;
    readonly phase?: OnlineMatchPhase;
  },
): SanitizedOnlineMatchSnapshot {
  const phase: OnlineMatchPhase =
    options.phase ?? (state.status === 'FINISHED' ? 'FINISHED' : 'RACING');
  const allowPostMatchDisclosures =
    state.status === 'FINISHED' && phase === 'FINISHED';

  const snapshot = serializeOnlineMatchSnapshot(state, {
    matchId: options.matchId,
    tick: options.tick,
    phase,
    viewerPlayerId: options.viewerPlayerId,
    includePostMatchDisclosures: allowPostMatchDisclosures,
  });

  if (containsPrivateMatchSecrets(snapshot, { allowPostMatchDisclosures })) {
    throw new Error('Refusing to emit online snapshot containing server-private secrets.');
  }

  return snapshot;
}

/**
 * Initializes an authoritative Online 1v1 MatchState using ONLY the server-private
 * puzzle pool and returns client-safe initial snapshots for both player slots.
 */
export function createServerOnlineMatch(
  options: CreateServerOnlineMatchOptions,
): ServerOnlineMatchSetup {
  const baseState = createInitialMatchState({
    player2Mode: 'ONLINE_HUMAN',
    adaptiveDifficulty: { explicitDifficulty: options.difficulty },
    checkpointCount: options.checkpointCount,
    courseProfile: options.courseProfile,
    seed: options.trackSeed,
    puzzleSeed: options.puzzleSeed,
    excludePuzzleIds: options.excludePuzzleIds,
    puzzlePool: ONLINE_PUZZLE_POOL,
  });

  const effectivePuzzleSeed =
    options.puzzleSeed !== undefined && Number.isFinite(options.puzzleSeed)
      ? normalizeSeed(options.puzzleSeed)
      : baseState.seed;

  const shuffledPuzzles = shuffleMatchPuzzles(baseState.puzzles, effectivePuzzleSeed);

  const state: MatchState = {
    ...baseState,
    puzzles: shuffledPuzzles,
    players: {
      player1: options.player1Label
        ? { ...baseState.players.player1, label: options.player1Label }
        : baseState.players.player1,
      player2: options.player2Label
        ? { ...baseState.players.player2, label: options.player2Label }
        : baseState.players.player2,
    },
  };

  return {
    state,
    snapshots: {
      player1: serializeSafeViewerSnapshot(state, {
        matchId: options.matchId,
        tick: 0,
        phase: 'COUNTDOWN',
        viewerPlayerId: 'player1',
      }),
      player2: serializeSafeViewerSnapshot(state, {
        matchId: options.matchId,
        tick: 0,
        phase: 'COUNTDOWN',
        viewerPlayerId: 'player2',
      }),
    },
  };
}

/**
 * Authoritatively validates a player's submitted answer option against the
 * server-held MatchState puzzle key and returns sanitized snapshots for both viewers.
 */
export function submitServerOnlineAnswer(
  state: MatchState,
  options: SubmitServerOnlineAnswerOptions,
): SubmitServerOnlineAnswerResult {
  const result = submitPuzzleAnswer(state, options.playerId, options.optionIndex);
  const nextState = result.state;
  const resolvedPhase: OnlineMatchPhase =
    nextState.status === 'FINISHED' ? 'FINISHED' : (options.phase ?? 'RACING');

  return {
    result,
    state: nextState,
    snapshots: {
      player1: serializeSafeViewerSnapshot(nextState, {
        matchId: options.matchId,
        tick: options.tick,
        phase: resolvedPhase,
        viewerPlayerId: 'player1',
      }),
      player2: serializeSafeViewerSnapshot(nextState, {
        matchId: options.matchId,
        tick: options.tick,
        phase: resolvedPhase,
        viewerPlayerId: 'player2',
      }),
    },
  };
}

export function validateServerOnlinePuzzleBank() {
  return validatePuzzleBank(ONLINE_PUZZLE_POOL, {
    requireCanonicalTopic: true,
  });
}
