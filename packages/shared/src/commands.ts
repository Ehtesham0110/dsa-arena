import { WRONG_ANSWER_COOLDOWN_SECONDS } from './constants';
import { toPublicPuzzlePrompt } from './puzzles';
import type {
  MatchState,
  PlayerCheckpointState,
  PlayerId,
  PlayerState,
  PublicPuzzlePrompt,
  SubmitAnswerRejectReason,
  SubmitAnswerResult,
  TickAnswerSubmissions,
} from './types';

function rejectSubmission(
  state: MatchState,
  reason: SubmitAnswerRejectReason,
): SubmitAnswerResult {
  return {
    state,
    accepted: false,
    correct: false,
    unlockedCheckpointIndex: null,
    eliminated: false,
    reason,
  };
}

function replaceCheckpointState(
  checkpoints: readonly PlayerCheckpointState[],
  index: number,
  updated: PlayerCheckpointState,
): readonly PlayerCheckpointState[] {
  return checkpoints.map((cp, i) => (i === index ? updated : cp));
}

function replacePlayerState(
  players: Readonly<Record<PlayerId, PlayerState>>,
  playerId: PlayerId,
  updated: PlayerState,
): Readonly<Record<PlayerId, PlayerState>> {
  return {
    ...players,
    [playerId]: updated,
  };
}

function freezePlayerOnMatchEnd(player: PlayerState): PlayerState {
  if (
    player.velocityY === 0 &&
    player.velocityZ === 0 &&
    player.fallRespawnRemainingSeconds === 0 &&
    player.slideRemainingSeconds === 0 &&
    player.slideCooldownRemainingSeconds === 0 &&
    player.staggerRemainingSeconds === 0
  ) {
    return player;
  }
  return {
    ...player,
    velocityY: 0,
    velocityZ: 0,
    fallRespawnRemainingSeconds: 0,
    slideRemainingSeconds: 0,
    slideCooldownRemainingSeconds: 0,
    staggerRemainingSeconds: 0,
  };
}

function resolveFinishLineWinner(
  p1: PlayerState,
  p2: PlayerState,
): PlayerId | null {
  if (p1.status !== 'FINISHED' && p2.status !== 'FINISHED') {
    return null;
  }
  if (p1.status === 'FINISHED' && p2.status !== 'FINISHED') {
    return 'player1';
  }
  if (p2.status === 'FINISHED' && p1.status !== 'FINISHED') {
    return 'player2';
  }
  const t1 = p1.finishTimeSeconds ?? Number.POSITIVE_INFINITY;
  const t2 = p2.finishTimeSeconds ?? Number.POSITIVE_INFINITY;
  return t1 <= t2 ? 'player1' : 'player2';
}

/**
 * Authoritative match-end resolver evaluated once at the end of a submission or tick:
 * - Simultaneous elimination of both players in the same tick yields a DRAW.
 * - Single-player elimination immediately awards victory to the surviving player.
 * - Course completion awards victory to the finisher (exact crossing-time tiebreak).
 */
export function resolveMatchOutcomeState(state: MatchState): MatchState {
  const p1 = state.players.player1;
  const p2 = state.players.player2;
  const p1Eliminated = p1.status === 'ELIMINATED';
  const p2Eliminated = p2.status === 'ELIMINATED';

  if (p1Eliminated && p2Eliminated) {
    return {
      ...state,
      status: 'FINISHED',
      winnerId: null,
      finishReason: 'DRAW',
      players: {
        player1: freezePlayerOnMatchEnd(p1),
        player2: freezePlayerOnMatchEnd(p2),
      },
    };
  }

  const finishWinner = resolveFinishLineWinner(p1, p2);
  if (finishWinner !== null) {
    return {
      ...state,
      status: 'FINISHED',
      winnerId: finishWinner,
      finishReason: 'RACE_FINISH',
      players: {
        player1: freezePlayerOnMatchEnd(p1),
        player2: freezePlayerOnMatchEnd(p2),
      },
    };
  }

  if (p1Eliminated || p2Eliminated) {
    return {
      ...state,
      status: 'FINISHED',
      winnerId: p1Eliminated ? 'player2' : 'player1',
      finishReason: 'ELIMINATION',
      players: {
        player1: freezePlayerOnMatchEnd(p1),
        player2: freezePlayerOnMatchEnd(p2),
      },
    };
  }

  return state;
}

/**
 * Applies a single player's puzzle answer attempt without yet terminating the global match
 * unless requested (allowing same-tick multi-player submissions to resolve simultaneous draws fairly).
 */
export function applyPlayerAnswerSubmission(
  state: MatchState,
  playerId: PlayerId,
  selectedOptionIndex: number,
  options?: { readonly ignoreMatchFinished?: boolean },
): SubmitAnswerResult {
  const player = state.players[playerId];

  if (player.status === 'ELIMINATED') {
    return rejectSubmission(state, 'PLAYER_ELIMINATED');
  }

  if (
    (!options?.ignoreMatchFinished && state.status === 'FINISHED') ||
    player.status === 'FINISHED'
  ) {
    return rejectSubmission(state, 'MATCH_FINISHED');
  }

  const cpIndex = player.currentCheckpointIndex;
  if (cpIndex < 0 || cpIndex >= player.checkpoints.length) {
    return rejectSubmission(state, 'NOT_AT_CHECKPOINT');
  }

  const cpState = player.checkpoints[cpIndex];
  if (cpState.status === 'UNLOCKED') {
    return rejectSubmission(state, 'ALREADY_UNLOCKED');
  }

  if (player.status !== 'AT_CHECKPOINT') {
    return rejectSubmission(state, 'NOT_AT_CHECKPOINT');
  }

  const puzzle = state.puzzles[cpIndex];
  if (
    !Number.isInteger(selectedOptionIndex) ||
    selectedOptionIndex < 0 ||
    selectedOptionIndex >= puzzle.options.length
  ) {
    return rejectSubmission(state, 'INVALID_OPTION');
  }

  if (
    cpState.lastSelectedOptionIndex === selectedOptionIndex &&
    cpState.feedback.kind === 'INCORRECT'
  ) {
    return rejectSubmission(state, 'DUPLICATE_SUBMISSION');
  }

  if (cpState.cooldownRemainingSeconds > 0) {
    return rejectSubmission(state, 'COOLDOWN_ACTIVE');
  }

  if (cpState.timeRemainingSeconds <= 0) {
    return rejectSubmission(state, 'TIMER_EXPIRED');
  }

  const attempts = cpState.attempts + 1;
  const isCorrect = selectedOptionIndex === puzzle.correctOptionIndex;

  if (isCorrect) {
    const updatedCheckpoint: PlayerCheckpointState = {
      ...cpState,
      status: 'UNLOCKED',
      cooldownRemainingSeconds: 0,
      attempts,
      lastSelectedOptionIndex: selectedOptionIndex,
      feedback: {
        kind: 'UNLOCKED',
        message: 'Correct! Gate unlocked.',
        explanation: puzzle.explanation,
      },
    };

    const updatedPlayer: PlayerState = {
      ...player,
      status: 'RACING',
      currentCheckpointIndex: cpIndex + 1,
      checkpoints: replaceCheckpointState(player.checkpoints, cpIndex, updatedCheckpoint),
    };

    const updatedState: MatchState = {
      ...state,
      players: replacePlayerState(state.players, playerId, updatedPlayer),
      autoRivalState:
        playerId === 'player2'
          ? {
              thinkTimerSeconds: 0,
              targetThinkSeconds: 0,
              triedOptionIndices: [],
            }
          : state.autoRivalState,
    };

    return {
      state: updatedState,
      accepted: true,
      correct: true,
      unlockedCheckpointIndex: cpIndex,
      eliminated: false,
    };
  }

  const nextHearts = Math.max(0, player.hearts - 1);
  const eliminated = nextHearts === 0;

  const updatedCheckpoint: PlayerCheckpointState = {
    ...cpState,
    status: 'LOCKED',
    attempts,
    cooldownRemainingSeconds: eliminated ? 0 : WRONG_ANSWER_COOLDOWN_SECONDS,
    lastSelectedOptionIndex: selectedOptionIndex,
    feedback: {
      kind: 'INCORRECT',
      message: eliminated
        ? 'Eliminated! Out of hearts.'
        : `Incorrect! ${nextHearts} ${nextHearts === 1 ? 'heart' : 'hearts'} left — wait briefly before retrying.`,
    },
  };

  const updatedPlayer: PlayerState = {
    ...player,
    hearts: nextHearts,
    status: eliminated ? 'ELIMINATED' : player.status,
    velocityY: eliminated ? 0 : player.velocityY,
    velocityZ: eliminated ? 0 : player.velocityZ,
    slideRemainingSeconds: eliminated ? 0 : player.slideRemainingSeconds,
    slideCooldownRemainingSeconds: eliminated ? 0 : player.slideCooldownRemainingSeconds,
    staggerRemainingSeconds: eliminated ? 0 : player.staggerRemainingSeconds,
    checkpoints: replaceCheckpointState(player.checkpoints, cpIndex, updatedCheckpoint),
  };

  const updatedState: MatchState = {
    ...state,
    players: replacePlayerState(state.players, playerId, updatedPlayer),
  };

  return {
    state: updatedState,
    accepted: true,
    correct: false,
    unlockedCheckpointIndex: null,
    eliminated,
  };
}

/**
 * Validates and applies a puzzle answer submission for one player.
 * Unlocks only the answering player's current checkpoint when correct,
 * deducts 1 heart on wrong answers, and terminates the match on elimination.
 */
export function submitPuzzleAnswer(
  state: MatchState,
  playerId: PlayerId,
  selectedOptionIndex: number,
): SubmitAnswerResult {
  const applied = applyPlayerAnswerSubmission(state, playerId, selectedOptionIndex);
  if (!applied.accepted) {
    return applied;
  }

  return {
    ...applied,
    state: resolveMatchOutcomeState(applied.state),
  };
}

/**
 * Evaluates all player submissions belonging to the same authoritative simulation tick
 * before resolving elimination, ensuring simultaneous 3rd-wrong answers yield a DRAW.
 */
export function submitTickAnswers(
  state: MatchState,
  submissions: TickAnswerSubmissions,
): {
  readonly state: MatchState;
  readonly results: Readonly<Partial<Record<PlayerId, SubmitAnswerResult>>>;
} {
  if (state.status === 'FINISHED') {
    const results: Partial<Record<PlayerId, SubmitAnswerResult>> = {};
    for (const playerId of ['player1', 'player2'] as const) {
      if (submissions[playerId] !== undefined) {
        results[playerId] = rejectSubmission(state, 'MATCH_FINISHED');
      }
    }
    return { state, results };
  }

  let currentState = state;
  let anyAccepted = false;
  const results: Partial<Record<PlayerId, SubmitAnswerResult>> = {};

  for (const playerId of ['player1', 'player2'] as const) {
    const optionIndex = submissions[playerId];
    if (optionIndex === undefined) {
      continue;
    }
    const res = applyPlayerAnswerSubmission(currentState, playerId, optionIndex, {
      ignoreMatchFinished: true,
    });
    results[playerId] = res;
    if (res.accepted) {
      currentState = res.state;
      anyAccepted = true;
    }
  }

  if (!anyAccepted) {
    return { state, results };
  }

  return {
    state: resolveMatchOutcomeState(currentState),
    results,
  };
}

/**
 * Returns the sanitized puzzle prompt for a player's active checkpoint,
 * or null if the player is not currently at an unresolved checkpoint.
 */
export function getPlayerActivePuzzlePrompt(
  state: MatchState,
  playerId: PlayerId,
): PublicPuzzlePrompt | null {
  const player = state.players[playerId];
  if (player.status !== 'AT_CHECKPOINT') {
    return null;
  }

  const puzzle = state.puzzles[player.currentCheckpointIndex];
  if (!puzzle) {
    return null;
  }

  return toPublicPuzzlePrompt(puzzle);
}

/**
 * Computes a normalized [0, 1] forward progress fraction along the track.
 */
export function getPlayerTrackProgress(state: MatchState, playerId: PlayerId): number {
  const { startZ, finishZ } = state.config.track;
  const totalDistance = startZ - finishZ;
  if (totalDistance <= 0) {
    return 1;
  }

  const player = state.players[playerId];
  const traveled = startZ - player.position.z;
  return Math.min(1, Math.max(0, traveled / totalDistance));
}
