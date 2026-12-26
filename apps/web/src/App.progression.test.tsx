import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import type { StorageLike } from './profile/playerProfile';

const capturedEffects: Array<() => void | (() => void)> = [];

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useEffect: (effect: () => void | (() => void)) => {
      capturedEffects.push(effect);
    },
  };
});

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const TEST_PUZZLE: PuzzleDefinition = {
  id: 'app-wiring-test-puzzle',
  category: 'COMPLEXITY',
  topic: 'Arrays',
  difficulty: 'easy',
  question: 'What is array index access complexity?',
  options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
  correctOptionIndex: 0,
  explanation: 'Direct memory offset takes O(1).',
  timeLimitSeconds: 20,
};

describe('Milestone 3.5.2: App-level matchStore -> progressionStore wiring', () => {
  let memoryStorage: StorageLike;
  let activeCleanups: Array<() => void>;

  beforeEach(() => {
    capturedEffects.length = 0;
    activeCleanups = [];
    memoryStorage = createMemoryStorage();
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    vi.stubGlobal('window', {
      localStorage: memoryStorage,
      ResizeObserver: MockResizeObserver,
    });
  });

  afterEach(() => {
    for (const cleanup of activeCleanups) {
      cleanup();
    }
    vi.unstubAllGlobals();
  });

  async function mountAppEffect() {
    const [{ App }, { matchStore }, { PROGRESSION_STORAGE_KEY, progressionStore }] =
      await Promise.all([
        import('./App'),
        import('./bridge/matchStore'),
        import('./progression'),
      ]);

    // Ensure singleton progressionStore starts clean against our stubbed localStorage
    progressionStore.reload();
    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: [TEST_PUZZLE],
      seed: 17,
    });

    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('data-testid="lobby-screen"');
    expect(capturedEffects).toHaveLength(1);

    const cleanup = capturedEffects[0]();
    if (typeof cleanup === 'function') {
      activeCleanups.push(cleanup);
    }

    return { matchStore, progressionStore, PROGRESSION_STORAGE_KEY, cleanup };
  }

  function cleanInputForPlayer(
    matchStore: Awaited<ReturnType<typeof mountAppEffect>>['matchStore'],
    playerId: 'player1' | 'player2',
  ) {
    const r = matchStore.getRenderSnapshot();
    const p = r.players[playerId];
    const staticObs = r.track.obstacles.find(
      (o) =>
        o.kind !== 'MOVING_BARRIER' &&
        o.z < p.position.z &&
        p.position.z - o.z < 3.6,
    );
    const movingObs = r.track.obstacles.find(
      (o) =>
        o.kind === 'MOVING_BARRIER' &&
        o.z < p.position.z &&
        p.position.z - o.z < 3.6,
    );
    return {
      forward: true,
      slide: staticObs?.kind === 'OVERHEAD_BARRIER',
      left: movingObs !== undefined,
      right: false,
      jump: p.isGrounded && staticObs?.kind === 'STATIC_HURDLE',
    };
  }

  function finishSingleCheckpointRace(
    matchStore: Awaited<ReturnType<typeof mountAppEffect>>['matchStore'],
  ): void {
    for (let i = 0; i < 120; i += 1) {
      const snap = matchStore.getUiSnapshot();
      if (snap.status === 'FINISHED' || snap.players.player1.status === 'AT_CHECKPOINT') {
        break;
      }
      matchStore.step(0.05, { player1: cleanInputForPlayer(matchStore, 'player1') });
    }
    expect(matchStore.getUiSnapshot().players.player1.status).toBe('AT_CHECKPOINT');
    const ans = matchStore.submitAnswer('player1', 0);
    expect(ans.accepted).toBe(true);
    expect(ans.correct).toBe(true);

    for (let i = 0; i < 140; i += 1) {
      if (matchStore.getUiSnapshot().status === 'FINISHED') {
        break;
      }
      matchStore.step(0.05, { player1: cleanInputForPlayer(matchStore, 'player1') });
    }
    expect(matchStore.getUiSnapshot().status).toBe('FINISHED');
  }

  it('records FINISHED matches automatically via App subscription, prevents duplicate XP, and cleans up on unmount', async () => {
    const { matchStore, progressionStore, PROGRESSION_STORAGE_KEY, cleanup } =
      await mountAppEffect();

    const progListener = vi.fn();
    const unsubProg = progressionStore.subscribe(progListener);

    try {
      expect(progressionStore.getState().totalXp).toBe(0);
      expect(progressionStore.getState().history).toHaveLength(0);

      // 1. Complete a match -> App's matchStore subscriber receives FINISHED and records once
      finishSingleCheckpointRace(matchStore);
      const finishedMatchId = matchStore.getUiSnapshot().matchId;

      expect(progListener).toHaveBeenCalledTimes(1);
      expect(progressionStore.getState().totalXp).toBe(90); // 10 + 30 + 50
      expect(progressionStore.getState().history).toHaveLength(1);
      expect(progressionStore.getState().history[0]).toMatchObject({
        matchId: finishedMatchId,
        mode: 'AUTO_RIVAL',
        difficulty: 'easy',
        result: 'WIN',
        gatesCleared: 1,
        questionsAttempted: 1,
        correctAnswers: 1,
        xpAwarded: 90,
      });

      const persistedJson = memoryStorage.getItem(PROGRESSION_STORAGE_KEY);
      expect(persistedJson).not.toBeNull();
      expect(JSON.parse(persistedJson!).totalXp).toBe(90);

      // 2. Repeated notifications while match remains FINISHED must NOT award XP twice
      matchStore.setPlayer2Mode('LOCAL_HUMAN');
      expect(matchStore.getUiSnapshot().status).toBe('FINISHED');
      expect(progListener).toHaveBeenCalledTimes(1);
      expect(progressionStore.getState().totalXp).toBe(90);
      expect(progressionStore.getState().history).toHaveLength(1);

      // 3. Unmount cleanup removes the App's matchStore subscription
      expect(typeof cleanup).toBe('function');
      cleanup!();

      // Completing a rematch after App unmount does NOT trigger progression recording
      matchStore.reset();
      finishSingleCheckpointRace(matchStore);
      expect(progListener).toHaveBeenCalledTimes(1);
      expect(progressionStore.getState().totalXp).toBe(90);
      expect(progressionStore.getState().history).toHaveLength(1);
    } finally {
      unsubProg();
    }
  });

  it('records a single DRAW entry (never two wins or losses) when App subscription observes simultaneous same-tick elimination', async () => {
    const { matchStore, progressionStore } = await mountAppEffect();
    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: [TEST_PUZZLE],
      seed: 91,
    });

    const progListener = vi.fn();
    const unsubProg = progressionStore.subscribe(progListener);

    try {
      for (let i = 0; i < 120; i += 1) {
        const snap = matchStore.getUiSnapshot();
        if (
          snap.players.player1.status === 'AT_CHECKPOINT' &&
          snap.players.player2.status === 'AT_CHECKPOINT'
        ) {
          break;
        }
        matchStore.step(0.05, {
          player1: cleanInputForPlayer(matchStore, 'player1'),
          player2: cleanInputForPlayer(matchStore, 'player2'),
        });
      }

      matchStore.step(0.05, undefined, { player1: 1, player2: 1 });
      for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
      matchStore.step(0.05, undefined, { player1: 2, player2: 2 });
      for (let i = 0; i < 16; i += 1) matchStore.step(0.05);

      // Simultaneous 3rd wrong answers inside matchStore.step
      matchStore.step(0.05, undefined, { player1: 3, player2: 3 });

      const finalSnap = matchStore.getUiSnapshot();
      expect(finalSnap.status).toBe('FINISHED');
      expect(finalSnap.finishReason).toBe('DRAW');
      expect(finalSnap.winnerId).toBeNull();

      expect(progListener).toHaveBeenCalledTimes(1);
      expect(progressionStore.getState().history).toHaveLength(1);
      expect(progressionStore.getState().history[0]).toMatchObject({
        matchId: finalSnap.matchId,
        result: 'DRAW',
        xpAwarded: 30,
      });
      expect(progressionStore.getState().stats).toEqual({
        totalMatches: 1,
        wins: 0,
        losses: 0,
        draws: 1,
        totalGatesCleared: 0,
        totalQuestionsAttempted: 3,
        totalCorrectAnswers: 0,
        accuracyPercent: 0,
      });
    } finally {
      unsubProg();
    }
  });
});
