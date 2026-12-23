import { toPublicPuzzlePrompt } from './puzzles';
import type {
  MatchState,
  PlayerCheckpointState,
  PlayerId,
  PlayerState,
  PublicPuzzlePrompt,
  SubmitAnswerRejectReason,
  SubmitAnswerResult,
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

/**
 * Validates and applies a puzzle answer submission for one player.
 * Unlocks only the answering player's current checkpoint when correct.
 */
export function submitPuzzleAnswer(
  state: MatchState,
  playerId: PlayerId,
  selectedOptionIndex: number,
): SubmitAnswerResult {
  const player = state.players[playerId];

  if (state.status === 'FINISHED' || player.status === 'FINISHED') {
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

  if (cpState.cooldownRemainingSeconds > 0) {
    return rejectSubmission(state, 'COOLDOWN_ACTIVE');
  }

  if (cpState.timeRemainingSeconds <= 0) {
    return rejectSubmission(state, 'TIMER_EXPIRED');
  }

  if (
    cpState.lastSelectedOptionIndex === selectedOptionIndex &&
    cpState.feedback.kind === 'INCORRECT'
  ) {
    return rejectSubmission(state, 'DUPLICATE_SUBMISSION');
  }

  const attempts = cpState.attempts + 1;
  const isCorrect = selectedOptionIndex === puzzle.correctOptionIndex;

  if (isCorrect) {
    const updatedCheckpoint: PlayerCheckpointState = {
      ...cpState,
      status: 'UNLOCKED',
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
    };
  }

  const updatedCheckpoint: PlayerCheckpointState = {
    ...cpState,
    status: 'LOCKED',
    attempts,
    lastSelectedOptionIndex: selectedOptionIndex,
    feedback: {
      kind: 'INCORRECT',
      message: 'Incorrect answer — try again!',
    },
  };

  const updatedPlayer: PlayerState = {
    ...player,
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
