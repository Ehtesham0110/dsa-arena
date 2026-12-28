import {
  CHECKPOINT_CATEGORY_ORDER,
  DIFFICULTY_PROGRESSION,
  DSA_TOPICS,
} from './constants';
import type {
  AdaptiveDifficultyInput,
  Difficulty,
  PublicPuzzlePrompt,
  PuzzleCategory,
  PuzzleDefinition,
  PuzzleValidationError,
  PuzzleValidationResult,
} from './types';

const DEFAULT_SEED = 0x5f3759df;
let nonDeterministicSeedSeq = 0;

/**
 * Pure, deterministic 32-bit PRNG (Mulberry32 step).
 * Accepts and returns an unsigned 32-bit state so MatchState stays serializable.
 */
export function normalizeSeed(seed?: number): number {
  if (seed === undefined || !Number.isFinite(seed)) {
    return DEFAULT_SEED;
  }
  return Math.trunc(seed) >>> 0;
}

interface CryptoRandomSource {
  readonly getRandomValues?: (array: Uint32Array) => Uint32Array;
}

/**
 * Produces a fresh non-fixed 32-bit seed for new matches and rematches
 * when an explicit deterministic seed is not supplied.
 */
export function generateFreshSeed(): number {
  nonDeterministicSeedSeq = (nonDeterministicSeedSeq + 1) >>> 0;
  let randomBits = 0;
  const cryptoObj = (globalThis as { readonly crypto?: CryptoRandomSource }).crypto;

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    randomBits = buf[0] ?? 0;
  } else {
    randomBits = Math.floor(Math.random() * 0xffffffff) >>> 0;
  }

  const timeBits = Math.imul(Date.now() >>> 0, 0x9e3779b1) >>> 0;
  const mixed = (randomBits ^ timeBits ^ Math.imul(nonDeterministicSeedSeq, 0x85ebca6b)) >>> 0;
  return mixed === 0 ? DEFAULT_SEED : mixed;
}

export function resolveMatchSeed(seed?: number): number {
  if (seed !== undefined && Number.isFinite(seed)) {
    return normalizeSeed(seed);
  }
  return generateFreshSeed();
}

export function nextRandom(rngState: number): {
  readonly value: number;
  readonly rngState: number;
} {
  const nextState = (rngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, rngState: nextState };
}

export function randomRange(
  rngState: number,
  min: number,
  max: number,
): { readonly value: number; readonly rngState: number } {
  const next = nextRandom(rngState);
  if (max <= min) {
    return { value: min, rngState: next.rngState };
  }
  return {
    value: min + next.value * (max - min),
    rngState: next.rngState,
  };
}

/**
 * Selects match-level difficulty once for both players.
 * Guarantees both lanes play under the exact same difficulty tier.
 */
export function selectMatchDifficulty(input?: AdaptiveDifficultyInput): Difficulty {
  if (!input) {
    return 'easy';
  }

  if (input.explicitDifficulty) {
    return input.explicitDifficulty;
  }

  const hasAccuracy =
    input.averageAccuracy !== undefined && Number.isFinite(input.averageAccuracy);
  const hasRating =
    input.averageRating !== undefined && Number.isFinite(input.averageRating);

  if (hasAccuracy && hasRating) {
    const accuracy = Math.min(1, Math.max(0, input.averageAccuracy!));
    const ratingNormalized = Math.min(1, Math.max(0, (input.averageRating! - 800) / 800));
    const combined = accuracy * 0.65 + ratingNormalized * 0.35;
    if (combined >= 0.75) {
      return 'hard';
    }
    if (combined >= 0.45) {
      return 'medium';
    }
    return 'easy';
  }

  if (hasAccuracy) {
    const accuracy = Math.min(1, Math.max(0, input.averageAccuracy!));
    if (accuracy >= 0.8) {
      return 'hard';
    }
    if (accuracy >= 0.55) {
      return 'medium';
    }
    return 'easy';
  }

  if (hasRating) {
    const rating = input.averageRating!;
    if (rating >= 1400) {
      return 'hard';
    }
    if (rating >= 1050) {
      return 'medium';
    }
    return 'easy';
  }

  return 'easy';
}

const VALID_DIFFICULTIES = new Set<Difficulty>(['easy', 'medium', 'hard']);
const VALID_CATEGORIES = new Set<PuzzleCategory>(CHECKPOINT_CATEGORY_ORDER);
const CANONICAL_TOPICS = new Set<string>(DSA_TOPICS);

export interface ValidatePuzzleOptions {
  /** When true, `topic` must belong to the canonical `DSA_TOPICS` list. */
  readonly requireCanonicalTopic?: boolean;
}

export function isCanonicalDsaTopic(topic: string): boolean {
  return CANONICAL_TOPICS.has(topic);
}

export function validatePuzzleDefinition(
  puzzle: PuzzleDefinition,
  index = 0,
  options: ValidatePuzzleOptions = {},
): readonly PuzzleValidationError[] {
  const errors: PuzzleValidationError[] = [];
  const puzzleId = typeof puzzle.id === 'string' && puzzle.id.trim() ? puzzle.id.trim() : `<index:${index}>`;

  if (typeof puzzle.id !== 'string' || !puzzle.id.trim()) {
    errors.push({
      puzzleId,
      index,
      field: 'id',
      message: 'Puzzle id must be a non-empty string.',
    });
  }

  if (!VALID_CATEGORIES.has(puzzle.category)) {
    errors.push({
      puzzleId,
      index,
      field: 'category',
      message: `Invalid puzzle category "${String(puzzle.category)}".`,
    });
  }

  if (!VALID_DIFFICULTIES.has(puzzle.difficulty)) {
    errors.push({
      puzzleId,
      index,
      field: 'difficulty',
      message: `Invalid puzzle difficulty "${String(puzzle.difficulty)}".`,
    });
  }

  if (typeof puzzle.topic !== 'string' || !puzzle.topic.trim()) {
    errors.push({
      puzzleId,
      index,
      field: 'topic',
      message: 'Puzzle topic must be a non-empty string.',
    });
  } else if (options.requireCanonicalTopic && !CANONICAL_TOPICS.has(puzzle.topic)) {
    errors.push({
      puzzleId,
      index,
      field: 'topic',
      message: `Topic "${puzzle.topic}" is not a canonical DSA topic.`,
    });
  }

  if (typeof puzzle.question !== 'string' || !puzzle.question.trim()) {
    errors.push({
      puzzleId,
      index,
      field: 'question',
      message: 'Puzzle question must be non-empty.',
    });
  }

  if (!Array.isArray(puzzle.options) || puzzle.options.length < 2) {
    errors.push({
      puzzleId,
      index,
      field: 'options',
      message: 'Puzzle must have at least 2 options.',
    });
  } else {
    const seenOptions = new Set<string>();
    puzzle.options.forEach((opt, optIdx) => {
      if (typeof opt !== 'string' || !opt.trim()) {
        errors.push({
          puzzleId,
          index,
          field: `options[${optIdx}]`,
          message: `Option at index ${optIdx} must be non-empty.`,
        });
        return;
      }
      const normalized = opt.trim().toLowerCase();
      if (seenOptions.has(normalized)) {
        errors.push({
          puzzleId,
          index,
          field: `options[${optIdx}]`,
          message: `Duplicate option "${opt}" detected.`,
        });
      } else {
        seenOptions.add(normalized);
      }
    });
  }

  if (
    !Number.isInteger(puzzle.correctOptionIndex) ||
    puzzle.correctOptionIndex < 0 ||
    !Array.isArray(puzzle.options) ||
    puzzle.correctOptionIndex >= puzzle.options.length
  ) {
    errors.push({
      puzzleId,
      index,
      field: 'correctOptionIndex',
      message: 'Puzzle has an out-of-range correctOptionIndex.',
    });
  }

  if (typeof puzzle.explanation !== 'string' || !puzzle.explanation.trim()) {
    errors.push({
      puzzleId,
      index,
      field: 'explanation',
      message: 'Puzzle explanation must be non-empty.',
    });
  }

  if (!Number.isFinite(puzzle.timeLimitSeconds) || puzzle.timeLimitSeconds <= 0) {
    errors.push({
      puzzleId,
      index,
      field: 'timeLimitSeconds',
      message: 'Puzzle must have a positive timeLimitSeconds.',
    });
  }

  return errors;
}

export function validatePuzzleBank(
  pool: readonly PuzzleDefinition[],
  options: ValidatePuzzleOptions = {},
): PuzzleValidationResult {
  const errors: PuzzleValidationError[] = [];

  if (pool.length === 0) {
    errors.push({
      puzzleId: '<bank>',
      index: -1,
      field: 'pool',
      message: 'Puzzle pool must contain at least one puzzle.',
    });
    return { valid: false, errors };
  }

  const seenIds = new Set<string>();
  pool.forEach((puzzle, index) => {
    errors.push(...validatePuzzleDefinition(puzzle, index, options));

    if (typeof puzzle.id === 'string' && puzzle.id.trim()) {
      const normalizedId = puzzle.id.trim();
      if (seenIds.has(normalizedId)) {
        errors.push({
          puzzleId: normalizedId,
          index,
          field: 'id',
          message: `Duplicate puzzle id "${normalizedId}".`,
        });
      } else {
        seenIds.add(normalizedId);
      }
    }
  });

  return {
    valid: errors.length === 0,
    errors,
  };
}

function validatePuzzlePool(pool: readonly PuzzleDefinition[]): void {
  const result = validatePuzzleBank(pool);
  if (!result.valid) {
    throw new Error(result.errors[0].message);
  }
}

function shuffleWithRng<T>(
  items: readonly T[],
  initialRngState: number,
): { readonly items: T[]; readonly rngState: number } {
  const result = [...items];
  let rngState = initialRngState;

  for (let i = result.length - 1; i > 0; i -= 1) {
    const roll = nextRandom(rngState);
    rngState = roll.rngState;
    const j = Math.floor(roll.value * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }

  return { items: result, rngState };
}

/**
 * Selects a shared ordered sequence of puzzles for the match.
 * Follows the 5-stage category order and progressive difficulty curve while
 * keeping both players on the exact same puzzle sequence.
 */
export function selectMatchPuzzles(
  difficulty: Difficulty,
  checkpointCount: number,
  puzzlePool?: readonly PuzzleDefinition[],
  initialRngState = DEFAULT_SEED,
  excludePuzzleIds: readonly string[] = [],
): { readonly puzzles: readonly PuzzleDefinition[]; readonly rngState: number } {
  if (!Number.isInteger(checkpointCount) || checkpointCount < 1) {
    throw new Error(`checkpointCount must be an integer >= 1, received ${checkpointCount}`);
  }
  if (!puzzlePool || puzzlePool.length === 0) {
    throw new Error(
      'Explicit puzzlePool is required; @dsa-arena/shared does not bundle server-private answer keys.',
    );
  }
  validatePuzzlePool(puzzlePool);

  const shuffled = shuffleWithRng(puzzlePool, initialRngState);
  const candidates = shuffled.items;
  const usedIds = new Set<string>();
  const recentIds = new Set<string>(excludePuzzleIds);
  const progression = DIFFICULTY_PROGRESSION[difficulty];
  const selected: PuzzleDefinition[] = [];

  for (let i = 0; i < checkpointCount; i += 1) {
    const targetCategory =
      CHECKPOINT_CATEGORY_ORDER[i % CHECKPOINT_CATEGORY_ORDER.length];
    const targetDifficulty =
      progression[Math.min(i, progression.length - 1)];

    const pick =
      candidates.find(
        (p) =>
          !usedIds.has(p.id) &&
          !recentIds.has(p.id) &&
          p.category === targetCategory &&
          p.difficulty === targetDifficulty,
      ) ??
      candidates.find(
        (p) =>
          !usedIds.has(p.id) &&
          p.category === targetCategory &&
          p.difficulty === targetDifficulty,
      ) ??
      candidates.find(
        (p) =>
          !usedIds.has(p.id) &&
          !recentIds.has(p.id) &&
          p.category === targetCategory,
      ) ??
      candidates.find((p) => !usedIds.has(p.id) && p.category === targetCategory) ??
      candidates.find(
        (p) =>
          !usedIds.has(p.id) &&
          !recentIds.has(p.id) &&
          p.difficulty === targetDifficulty,
      ) ??
      candidates.find((p) => !usedIds.has(p.id) && p.difficulty === targetDifficulty) ??
      candidates.find((p) => !usedIds.has(p.id) && !recentIds.has(p.id)) ??
      candidates.find((p) => !usedIds.has(p.id)) ??
      candidates[i % candidates.length];

    usedIds.add(pick.id);
    selected.push(pick);
  }

  return {
    puzzles: selected,
    rngState: shuffled.rngState,
  };
}

/**
 * Strips answer key and explanation before exposing a puzzle prompt to UI/clients.
 */
export function toPublicPuzzlePrompt(puzzle: PuzzleDefinition): PublicPuzzlePrompt {
  return {
    id: puzzle.id,
    category: puzzle.category,
    topic: puzzle.topic,
    difficulty: puzzle.difficulty,
    question: puzzle.question,
    ...(puzzle.codeSnippet !== undefined ? { codeSnippet: puzzle.codeSnippet } : {}),
    options: [...puzzle.options],
    timeLimitSeconds: puzzle.timeLimitSeconds,
  };
}
