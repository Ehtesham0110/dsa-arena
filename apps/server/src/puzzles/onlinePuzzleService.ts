import {
  containsPrivateMatchSecrets,
  createInitialMatchState,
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

/**
 * Selects an authoritative puzzle sequence exclusively from the server-private pool.
 */
export function selectServerOnlinePuzzles(
  difficulty: Difficulty,
  checkpointCount: number,
  puzzleSeed: number,
  excludePuzzleIds: readonly string[] = [],
): { readonly puzzles: readonly PuzzleDefinition[]; readonly rngState: number } {
  return selectMatchPuzzles(
    difficulty,
    checkpointCount,
    ONLINE_PUZZLE_POOL,
    puzzleSeed,
    excludePuzzleIds,
  );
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

  const state: MatchState = {
    ...baseState,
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
