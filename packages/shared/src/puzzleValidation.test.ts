import { describe, expect, it } from 'vitest';
import { TEST_PUZZLE_POOL } from './__fixtures__/testPuzzles';
import {
  DSA_TOPICS,
  createInitialMatchState,
  isCanonicalDsaTopic,
  validatePuzzleBank,
  validatePuzzleDefinition,
} from './index';
import type { PuzzleDefinition } from './index';

describe('Milestone 3.6 & 4.5: Question Intelligence & Quality Validation', () => {
  it('validates the full 15-slot synthetic fixture bank and rejects omitted puzzlePool in shared engine', () => {
    expect(TEST_PUZZLE_POOL).toHaveLength(30);

    const result = validatePuzzleBank(TEST_PUZZLE_POOL, {
      requireCanonicalTopic: true,
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);

    const slotCounts = new Map<string, number>();
    for (const puzzle of TEST_PUZZLE_POOL) {
      expect(isCanonicalDsaTopic(puzzle.topic)).toBe(true);
      expect(DSA_TOPICS).toContain(puzzle.topic);
      const slot = `${puzzle.category}:${puzzle.difficulty}`;
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }
    expect(slotCounts.size).toBe(15);
    for (const [, count] of slotCounts) {
      expect(count).toBeGreaterThanOrEqual(2);
    }

    expect(() => createInitialMatchState()).toThrow(/Explicit puzzlePool is required/);
  });

  it('rejects duplicate question IDs, blank IDs, invalid category/difficulty, and out-of-range answers', () => {
    const validBase: PuzzleDefinition = {
      id: 'q-1',
      category: 'DATA_STRUCTURES',
      topic: 'Trees',
      difficulty: 'easy',
      question: 'Which traversal visits BST nodes in sorted order?',
      options: ['Pre-order', 'In-order', 'Post-order', 'Level-order'],
      correctOptionIndex: 1,
      explanation: 'In-order visits Left, Root, Right.',
      timeLimitSeconds: 20,
    };

    const duplicateBank = validatePuzzleBank([validBase, { ...validBase }]);
    expect(duplicateBank.valid).toBe(false);
    expect(duplicateBank.errors.some((e) => e.field === 'id' && e.message.includes('Duplicate'))).toBe(
      true,
    );

    const invalidPuzzle = {
      ...validBase,
      id: '   ',
      category: 'INVALID_CAT',
      difficulty: 'impossible',
      topic: 'Arbitrary Made-Up Tag',
      question: '   ',
      options: ['Same', 'same', ''],
      correctOptionIndex: 9,
      explanation: '',
      timeLimitSeconds: 0,
    } as unknown as PuzzleDefinition;

    const fieldErrors = validatePuzzleDefinition(invalidPuzzle, 0, {
      requireCanonicalTopic: true,
    });
    const fields = new Set(fieldErrors.map((e) => e.field));
    expect(fields.has('id')).toBe(true);
    expect(fields.has('category')).toBe(true);
    expect(fields.has('difficulty')).toBe(true);
    expect(fields.has('topic')).toBe(true);
    expect(fields.has('question')).toBe(true);
    expect(fields.has('options[1]')).toBe(true); // duplicate "same"
    expect(fields.has('options[2]')).toBe(true); // empty option
    expect(fields.has('correctOptionIndex')).toBe(true);
    expect(fields.has('explanation')).toBe(true);
    expect(fields.has('timeLimitSeconds')).toBe(true);

    expect(() => createInitialMatchState({ puzzlePool: [invalidPuzzle] })).toThrow();
  });
});
