import type { PuzzleDefinition } from '@dsa-arena/shared';
import { ALGORITHM_TRACING_ONLINE_PUZZLES } from './poolAlgorithmTracing';
import { CODE_TRACING_ONLINE_PUZZLES } from './poolCodeTracing';
import { COMPLEXITY_ONLINE_PUZZLES } from './poolComplexity';
import { DATA_STRUCTURES_ONLINE_PUZZLES } from './poolDataStructures';
import { DEBUGGING_ONLINE_PUZZLES } from './poolDebugging';

/**
 * Server-private competitive puzzle bank for authoritative Online 1v1 matches.
 * Contains 150 puzzles (50 Easy, 60 Medium, 40 Hard; 10/12/8 per category) whose
 * IDs, prompts, option sets, answer keys, and explanations are strictly
 * independent of `apps/web/src/data/offlineAiPuzzles.ts` and must NEVER be
 * imported by `@dsa-arena/shared` or `apps/web`.
 */
export const ONLINE_PUZZLE_POOL: readonly PuzzleDefinition[] = [
  ...CODE_TRACING_ONLINE_PUZZLES,
  ...DATA_STRUCTURES_ONLINE_PUZZLES,
  ...DEBUGGING_ONLINE_PUZZLES,
  ...ALGORITHM_TRACING_ONLINE_PUZZLES,
  ...COMPLEXITY_ONLINE_PUZZLES,
];
