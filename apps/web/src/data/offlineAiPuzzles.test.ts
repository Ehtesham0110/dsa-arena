import { describe, expect, it } from 'vitest';
import { DSA_TOPICS, isCanonicalDsaTopic, validatePuzzleBank } from '@dsa-arena/shared';
import { createMatchStore } from '../bridge/matchStore';
import { OFFLINE_AI_PUZZLES } from './offlineAiPuzzles';

describe('Offline AI Mode Puzzle Bank & Store Isolation', () => {
  it('validates all 31 OFFLINE_AI_PUZZLES with unique IDs, canonical topics, and 15-slot coverage', () => {
    expect(OFFLINE_AI_PUZZLES).toHaveLength(31);

    const validation = validatePuzzleBank(OFFLINE_AI_PUZZLES, {
      requireCanonicalTopic: true,
    });
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const slotCounts = new Map<string, number>();
    for (const puzzle of OFFLINE_AI_PUZZLES) {
      expect(isCanonicalDsaTopic(puzzle.topic)).toBe(true);
      expect(DSA_TOPICS).toContain(puzzle.topic);
      const slot = `${puzzle.category}:${puzzle.difficulty}`;
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }
    expect(slotCounts.size).toBe(15);
    for (const [, count] of slotCounts) {
      expect(count).toBeGreaterThanOrEqual(2);
    }

    const byId = new Map(OFFLINE_AI_PUZZLES.map((p) => [p.id, p]));
    expect(byId.get('trace-easy-stack')?.topic).toBe('Stacks and Queues');
    expect(byId.get('trace-med-recursion')?.topic).toBe('Recursion');
    expect(byId.get('ds-easy-bst-inorder')?.topic).toBe('Trees');
    expect(byId.get('debug-easy-loop-bounds')?.topic).toBe('Arrays');
    expect(byId.get('debug-med-bsearch-infinite')?.topic).toBe('Searching');
    expect(byId.get('algo-med-bfs-order')?.topic).toBe('Graphs');
    expect(byId.get('algo-hard-dp-coins')?.topic).toBe('Dynamic Programming');
    expect(byId.get('comp-easy-array-access')?.topic).toBe('Time Complexity');
    expect(byId.get('comp-med-merge-sort')?.topic).toBe('Sorting');
    expect(byId.get('comp-hard-kahns-topo')?.topic).toBe('Space Complexity');
  });

  it('initializes offline AI Mode cleanly while refusing to load offline puzzles into ONLINE_HUMAN without an explicit pool', () => {
    const store = createMatchStore();
    const initial = store.getUiSnapshot();
    expect(initial.player2Mode).toBe('AUTO_RIVAL');
    expect(initial.status).toBe('RACING');
    expect(initial.players.player1.checkpoints).toHaveLength(5);

    expect(() =>
      store.initialize({
        player2Mode: 'ONLINE_HUMAN',
      }),
    ).toThrow(/Explicit puzzlePool is required/);
  });
});
