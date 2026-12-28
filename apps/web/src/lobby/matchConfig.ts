import {
  CHECKPOINT_CATEGORY_ORDER,
  DEFAULT_CHECKPOINT_COUNT,
  DIFFICULTY_PROGRESSION,
  PUZZLE_CATEGORY_LABELS,
} from '@dsa-arena/shared';
import type { CreateMatchOptions, Difficulty, Player2Mode } from '@dsa-arena/shared';

export type GameModeId = 'SOLO_RACE' | 'LOCAL_2_PLAYER' | 'FRIENDS_RACE';
export type SupportedGameModeId = 'SOLO_RACE';

export interface GameModeOption {
  readonly id: GameModeId;
  readonly title: string;
  readonly badge: string;
  readonly description: string;
  readonly supported: boolean;
  readonly hiddenFromPublic?: boolean;
  readonly comingSoon?: boolean;
  readonly player2Mode?: Player2Mode;
  readonly opponentLabel?: string;
}

export interface DifficultyOption {
  readonly id: Difficulty;
  readonly label: string;
  readonly description: string;
  readonly gateDifficulties: readonly Difficulty[];
}

export interface SelectedMatchConfig {
  readonly mode: GameModeId;
  readonly difficulty: Difficulty;
  readonly checkpointCount: number;
}

export interface MatchConfigSummary {
  readonly modeId: GameModeId;
  readonly modeTitle: string;
  readonly difficulty: Difficulty;
  readonly difficultyLabel: string;
  readonly gateDifficulties: readonly Difficulty[];
  readonly checkpointCount: number;
  readonly checkpointLabels: readonly string[];
  readonly player1Label: string;
  readonly opponentLabel: string;
}

export const DEFAULT_GAME_MODE: SupportedGameModeId = 'SOLO_RACE';
export const DEFAULT_DIFFICULTY: Difficulty = 'medium';
export const LOCAL_HOST_NAME = 'RUNNER_01';

export const GAME_MODE_OPTIONS: readonly GameModeOption[] = [
  {
    id: 'SOLO_RACE',
    title: 'AI MODE',
    badge: '1P VS AI',
    description:
      'Race through 5 DSA checkpoint gates and obstacles against the AI Rival.',
    supported: true,
    player2Mode: 'AUTO_RIVAL',
    opponentLabel: 'Auto-Rival (AI)',
  },
  {
    id: 'LOCAL_2_PLAYER',
    title: 'LOCAL 2 PLAYER',
    badge: '2P SHARED',
    description:
      'Head-to-head on one keyboard. P1 uses WASD + Space; P2 uses Arrows + R-Shift.',
    supported: false,
    hiddenFromPublic: true,
    player2Mode: 'LOCAL_HUMAN',
    opponentLabel: 'Player 2 (Local)',
  },
  {
    id: 'FRIENDS_RACE',
    title: 'ONLINE 1V1',
    badge: 'ONLINE 1V1',
    description:
      'Compete live against a friend or online challenger on separate screens.',
    supported: false,
    comingSoon: true,
    opponentLabel: 'Online Opponent',
  },
] as const;

export const PUBLIC_GAME_MODE_OPTIONS: readonly GameModeOption[] =
  GAME_MODE_OPTIONS.filter((option) => !option.hiddenFromPublic);

export const DIFFICULTY_OPTIONS: readonly DifficultyOption[] = [
  {
    id: 'easy',
    label: 'Easy',
    description: 'Starts with foundational gates and ramps up gently to one Hard finale.',
    gateDifficulties: DIFFICULTY_PROGRESSION.easy,
  },
  {
    id: 'medium',
    label: 'Medium',
    description: 'Balanced 5-gate progression from an Easy opener to Hard final challenges.',
    gateDifficulties: DIFFICULTY_PROGRESSION.medium,
  },
  {
    id: 'hard',
    label: 'Hard',
    description: 'No Easy gates—begins at Medium and closes with three Hard checkpoints.',
    gateDifficulties: DIFFICULTY_PROGRESSION.hard,
  },
] as const;

export function createDefaultMatchConfig(): SelectedMatchConfig {
  return {
    mode: DEFAULT_GAME_MODE,
    difficulty: DEFAULT_DIFFICULTY,
    checkpointCount: DEFAULT_CHECKPOINT_COUNT,
  };
}

export function getGameModeOption(modeId: GameModeId): GameModeOption {
  const option = GAME_MODE_OPTIONS.find((item) => item.id === modeId);
  if (!option) {
    throw new Error(`Unknown game mode: ${modeId}`);
  }
  return option;
}

export function getDifficultyOption(difficulty: Difficulty): DifficultyOption {
  const option = DIFFICULTY_OPTIONS.find((item) => item.id === difficulty);
  if (!option) {
    throw new Error(`Unknown difficulty: ${difficulty}`);
  }
  return option;
}

export function isSupportedGameMode(
  modeId: GameModeId,
  options?: { readonly allowFriendsRace?: boolean },
): boolean {
  if (modeId === 'FRIENDS_RACE' && options?.allowFriendsRace) {
    return true;
  }
  return getGameModeOption(modeId).supported;
}

export function selectGameMode(
  config: SelectedMatchConfig,
  modeId: GameModeId,
  options?: { readonly allowFriendsRace?: boolean },
): SelectedMatchConfig {
  if (!isSupportedGameMode(modeId, options) || config.mode === modeId) {
    return config;
  }
  return {
    ...config,
    mode: modeId,
  };
}

export function selectDifficulty(
  config: SelectedMatchConfig,
  difficulty: Difficulty,
): SelectedMatchConfig {
  if (
    difficulty !== 'easy' &&
    difficulty !== 'medium' &&
    difficulty !== 'hard'
  ) {
    return config;
  }
  if (config.difficulty === difficulty) {
    return config;
  }
  return {
    ...config,
    difficulty,
  };
}

export function formatDifficultyInitial(difficulty: Difficulty): string {
  if (difficulty === 'easy') return 'E';
  if (difficulty === 'medium') return 'M';
  return 'H';
}

export function getMatchSummary(
  config: SelectedMatchConfig,
  player1Name: string = LOCAL_HOST_NAME,
): MatchConfigSummary {
  const modeOption = getGameModeOption(config.mode);
  const diffOption = getDifficultyOption(config.difficulty);
  const checkpointLabels = CHECKPOINT_CATEGORY_ORDER.slice(0, config.checkpointCount).map(
    (category) => PUZZLE_CATEGORY_LABELS[category],
  );

  return {
    modeId: config.mode,
    modeTitle: modeOption.title,
    difficulty: config.difficulty,
    difficultyLabel: diffOption.label,
    gateDifficulties: diffOption.gateDifficulties,
    checkpointCount: config.checkpointCount,
    checkpointLabels,
    player1Label: `${player1Name} (Blue Lane)`,
    opponentLabel: `${
      modeOption.opponentLabel ?? (config.mode === 'FRIENDS_RACE' ? 'Online Friend' : 'Opponent')
    } (Coral Lane)`,
  };
}

/**
 * Converts a validated UI match configuration into existing engine `CreateMatchOptions`.
 * Returns null defensively if given an unsupported mode.
 */
export function toCreateMatchOptions(
  config: SelectedMatchConfig,
): CreateMatchOptions | null {
  const modeOption = GAME_MODE_OPTIONS.find((item) => item.id === config.mode);
  if (!modeOption || !modeOption.supported || !modeOption.player2Mode) {
    return null;
  }

  return {
    checkpointCount: config.checkpointCount,
    player2Mode: modeOption.player2Mode,
    adaptiveDifficulty: {
      explicitDifficulty: config.difficulty,
    },
  };
}
