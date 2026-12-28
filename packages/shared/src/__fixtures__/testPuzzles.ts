import { CHECKPOINT_CATEGORY_ORDER, DSA_TOPICS } from '../constants';
import type { Difficulty, PuzzleDefinition } from '../types';

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/**
 * Minimal synthetic puzzle bank strictly for `@dsa-arena/shared` unit tests.
 * Never exported by `packages/shared/src/index.ts` or `package.json`.
 */
export const TEST_PUZZLE_POOL: readonly PuzzleDefinition[] = CHECKPOINT_CATEGORY_ORDER.flatMap(
  (category, catIdx) =>
    DIFFICULTIES.flatMap((difficulty, diffIdx) =>
      [0, 1].map((variant): PuzzleDefinition => {
        const idx = catIdx * 6 + diffIdx * 2 + variant;
        return {
          id: `test-${category.toLowerCase()}-${difficulty}-${variant}`,
          category,
          topic: DSA_TOPICS[idx % DSA_TOPICS.length],
          difficulty,
          question: `Synthetic test prompt ${category} ${difficulty} #${variant}`,
          ...(category === 'CODE_TRACING' || category === 'DEBUGGING'
            ? { codeSnippet: `const v = ${idx};` }
            : {}),
          options: [`OptA-${idx}`, `OptB-${idx}`, `OptC-${idx}`, `OptD-${idx}`],
          correctOptionIndex: idx % 4,
          explanation: `Synthetic test explanation #${idx}`,
          timeLimitSeconds: difficulty === 'easy' ? 20 : difficulty === 'medium' ? 25 : 30,
        };
      }),
    ),
);
