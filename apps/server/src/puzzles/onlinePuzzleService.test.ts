import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DSA_TOPICS,
  MAX_SIMULATION_DT,
  containsPrivateMatchSecrets,
  getObstacleLaneOffsetX,
  getRotatingSweeperState,
  isCanonicalDsaTopic,
  stepSimulation,
} from '@dsa-arena/shared';
import type { MatchState, PlayerId, PlayerInput, PuzzleDefinition } from '@dsa-arena/shared';
import { ONLINE_PUZZLE_POOL } from './onlinePuzzlePool';
import {
  createServerOnlineMatch,
  selectServerOnlinePuzzles,
  serializeSafeViewerSnapshot,
  submitServerOnlineAnswer,
  validateServerOnlinePuzzleBank,
} from './onlinePuzzleService';

describe('M4.7.2 Security Isolation: Server-Private Online Puzzle Pool & Validation', () => {
  it('validates all 150 server-private ONLINE_PUZZLE_POOL puzzles strictly with canonical topics and 10/12/8 per-category coverage', () => {
    expect(ONLINE_PUZZLE_POOL).toHaveLength(150);

    const validation = validateServerOnlinePuzzleBank();
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const difficultyCounts: Record<string, number> = {};
    const slotCounts = new Map<string, number>();
    const topicCounts = new Map<string, number>();
    for (const puzzle of ONLINE_PUZZLE_POOL) {
      expect(isCanonicalDsaTopic(puzzle.topic)).toBe(true);
      expect(DSA_TOPICS).toContain(puzzle.topic);
      expect(puzzle.options).toHaveLength(4);
      expect(puzzle.explanation.trim().length).toBeGreaterThan(15);
      difficultyCounts[puzzle.difficulty] = (difficultyCounts[puzzle.difficulty] ?? 0) + 1;
      topicCounts.set(puzzle.topic, (topicCounts.get(puzzle.topic) ?? 0) + 1);
      const slot = `${puzzle.category}:${puzzle.difficulty}`;
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }

    expect(difficultyCounts).toEqual({ easy: 50, medium: 60, hard: 40 });
    expect(slotCounts.size).toBe(15);
    for (const category of [
      'CODE_TRACING',
      'DATA_STRUCTURES',
      'DEBUGGING',
      'ALGORITHM_TRACING',
      'COMPLEXITY',
    ] as const) {
      expect(slotCounts.get(`${category}:easy`)).toBe(10);
      expect(slotCounts.get(`${category}:medium`)).toBe(12);
      expect(slotCounts.get(`${category}:hard`)).toBe(8);
    }

    for (const requiredTopic of ['Strings', 'Hashing', 'Backtracking', 'Greedy Algorithms']) {
      expect(topicCounts.get(requiredTopic) ?? 0).toBeGreaterThanOrEqual(4);
    }

    const byId = new Map(ONLINE_PUZZLE_POOL.map((p) => [p.id, p]));
    expect(byId.get('srv-trace-easy-queue-sim')?.topic).toBe('Stacks and Queues');
    expect(byId.get('srv-ds-easy-bst-max')?.topic).toBe('Trees');
    expect(byId.get('srv-algo-easy-topo-first')?.topic).toBe('Graphs');
  });

  it('keeps all ONLINE_PUZZLE_POOL IDs, questions, and explanations completely disjoint from frontend OFFLINE_AI_PUZZLES', async () => {
    const offlineBankPath = path.resolve(
      process.cwd(),
      '../web/src/data/offlineAiPuzzles.ts',
    );
    const mod = (await import(offlineBankPath)) as {
      OFFLINE_AI_PUZZLES: readonly PuzzleDefinition[];
    };
    const offline = mod.OFFLINE_AI_PUZZLES;
    expect(offline.length).toBeGreaterThanOrEqual(30);

    const offlineIds = new Set(offline.map((p) => p.id));
    const offlineQuestions = new Set(offline.map((p) => p.question.trim()));
    const offlineExplanations = new Set(offline.map((p) => p.explanation.trim()));

    for (const srvPuzzle of ONLINE_PUZZLE_POOL) {
      expect(srvPuzzle.id.startsWith('srv-')).toBe(true);
      expect(offlineIds.has(srvPuzzle.id)).toBe(false);
      expect(offlineQuestions.has(srvPuzzle.question.trim())).toBe(false);
      expect(offlineExplanations.has(srvPuzzle.explanation.trim())).toBe(false);
    }

    // Confirm server puzzle source is never imported by apps/web or packages/shared
    const rawOfflineSource = readFileSync(offlineBankPath, 'utf8');
    expect(rawOfflineSource).not.toContain('ONLINE_PUZZLE_POOL');
  });

  it('selects online puzzles and validates answers authoritatively without exposing answer keys in snapshots', () => {
    const selection = selectServerOnlinePuzzles('medium', 5, 909);
    expect(selection.puzzles).toHaveLength(5);

    const setup = createServerOnlineMatch({
      matchId: 'srv-online-1',
      difficulty: 'medium',
      trackSeed: 101,
      puzzleSeed: 909,
      player1Label: 'Alice',
      player2Label: 'Bob',
    });

    expect(setup.state.player2Mode).toBe('ONLINE_HUMAN');
    expect(setup.state.seed).toBe(101);
    expect(setup.snapshots.player1.trackSeed).toBe(101);
    expect(containsPrivateMatchSecrets(setup.snapshots.player1)).toBe(false);
    expect(containsPrivateMatchSecrets(setup.snapshots.player2)).toBe(false);
    expect(JSON.stringify(setup.snapshots)).not.toContain('correctOptionIndex');
    expect(JSON.stringify(setup.snapshots)).not.toContain('puzzleSeed');

    // Advance P1 onto checkpoint 0 while P2 remains on runway
    let state: MatchState = setup.state;
    let tick = 0;
    function buildClearInput(cur: MatchState, id: PlayerId): PlayerInput {
      const p = cur.players[id];
      const cpIndex = p.currentCheckpointIndex;
      const laneCenter = cur.config.track.laneCenters[id];
      let jump = false;
      let slide = false;
      let left = false;
      let right = false;
      for (const obs of cur.config.track.obstacles) {
        if (obs.segmentIndex !== cpIndex) continue;
        const dist = p.position.z - obs.z;
        if (dist < -(obs.depth / 2 + 0.35)) continue;
        if (obs.kind === 'STATIC_HURDLE' && dist >= 1.1 && dist <= 3.4 && p.isGrounded) {
          jump = true;
        } else if (
          obs.kind === 'OVERHEAD_BARRIER' &&
          dist >= -0.4 &&
          dist <= 4.2 &&
          p.isGrounded &&
          p.slideRemainingSeconds <= 0
        ) {
          slide = true;
        } else if (obs.kind === 'MOVING_BARRIER' && dist <= 6.5) {
          const obsX = laneCenter + getObstacleLaneOffsetX(obs, cur.elapsedSeconds + 0.25);
          const targetX =
            obsX >= laneCenter
              ? laneCenter - cur.config.track.laneHalfWidth + 0.35
              : laneCenter + cur.config.track.laneHalfWidth - 0.35;
          if (p.position.x > targetX + 0.08) left = true;
          else if (p.position.x < targetX - 0.08) right = true;
        } else if (obs.kind === 'ROTATING_SWEEPER') {
          const sweeper = getRotatingSweeperState(obs, cur.elapsedSeconds);
          const targetX = laneCenter + (obs.laneOffsetX >= 0 ? -0.92 : 0.92);
          if (p.position.x > targetX + 0.06) left = true;
          else if (p.position.x < targetX - 0.06) right = true;
          if (dist >= 1.9 && dist <= 3.0 && p.isGrounded && sweeper.armMaxY <= sweeper.baseY + 1.05) {
            jump = true;
          }
        }
      }
      return { forward: true, slide, left, right, jump };
    }
    for (let i = 0; i < 400; i += 1) {
      tick += 1;
      state = stepSimulation(
        state,
        {
          player1: buildClearInput(state, 'player1'),
        },
        MAX_SIMULATION_DT,
      );
      if (state.players.player1.status === 'AT_CHECKPOINT') {
        break;
      }
    }
    expect(state.players.player1.status).toBe('AT_CHECKPOINT');

    const atCpSnap1 = serializeSafeViewerSnapshot(state, {
      matchId: 'srv-online-1',
      tick,
      viewerPlayerId: 'player1',
    });
    const atCpSnap2 = serializeSafeViewerSnapshot(state, {
      matchId: 'srv-online-1',
      tick,
      viewerPlayerId: 'player2',
    });

    expect(atCpSnap1.players.player1.activePuzzle?.id).toBe(state.puzzles[0].id);
    expect(atCpSnap2.players.player1.activePuzzle).toBeNull();
    expect(containsPrivateMatchSecrets(atCpSnap1)).toBe(false);
    expect(JSON.stringify(atCpSnap1)).not.toContain(state.puzzles[0].explanation);

    // Wrong answer deducts heart without exposing answer key or explanation
    const wrongIdx =
      (state.puzzles[0].correctOptionIndex + 1) % state.puzzles[0].options.length;
    const wrongRes = submitServerOnlineAnswer(state, {
      matchId: 'srv-online-1',
      tick: tick + 1,
      playerId: 'player1',
      optionIndex: wrongIdx,
    });
    expect(wrongRes.result.accepted).toBe(true);
    expect(wrongRes.result.correct).toBe(false);
    expect(wrongRes.state.players.player1.hearts).toBe(2);
    expect(containsPrivateMatchSecrets(wrongRes.snapshots.player1)).toBe(false);
    expect(JSON.stringify(wrongRes.snapshots.player1)).not.toContain(
      state.puzzles[0].explanation,
    );

    // Wait out 0.75s cooldown on server, then submit valid answer
    state = wrongRes.state;
    for (let i = 0; i < 16; i += 1) {
      tick += 1;
      state = stepSimulation(state, {}, 0.05);
    }

    const correctRes = submitServerOnlineAnswer(state, {
      matchId: 'srv-online-1',
      tick: tick + 1,
      playerId: 'player1',
      optionIndex: state.puzzles[0].correctOptionIndex,
    });
    expect(correctRes.result.accepted).toBe(true);
    expect(correctRes.result.correct).toBe(true);
    expect(correctRes.result.unlockedCheckpointIndex).toBe(0);
    expect(correctRes.snapshots.player1.players.player1.checkpoints[0].status).toBe('UNLOCKED');
    expect(
      correctRes.snapshots.player1.players.player1.checkpoints[0].feedback.explanation,
    ).toBe(state.puzzles[0].explanation);
    expect(
      correctRes.snapshots.player2.players.player1.checkpoints[0].feedback.explanation,
    ).toBeUndefined();
    expect(containsPrivateMatchSecrets(correctRes.snapshots.player1)).toBe(false);
  });

  it('reveals post-match disclosures strictly after FINISHED and only for that match', () => {
    const setup = createServerOnlineMatch({
      matchId: 'srv-online-finish',
      difficulty: 'hard',
      trackSeed: 222,
      puzzleSeed: 777,
    });

    const finishedState = {
      ...setup.state,
      status: 'FINISHED' as const,
      finishReason: 'RACE_FINISH' as const,
      winnerId: 'player1' as const,
    };

    const finishedSnap = serializeSafeViewerSnapshot(finishedState, {
      matchId: 'srv-online-finish',
      tick: 500,
      phase: 'FINISHED',
      viewerPlayerId: 'player1',
    });

    expect(finishedSnap.disclosures).toHaveLength(5);
    expect(finishedSnap.disclosures?.map((d) => d.id)).toEqual(
      finishedState.puzzles.map((p) => p.id),
    );
    expect(
      containsPrivateMatchSecrets(finishedSnap, { allowPostMatchDisclosures: true }),
    ).toBe(false);
    // Guard flags disclosures if caller claims an active-match check
    expect(containsPrivateMatchSecrets(finishedSnap)).toBe(true);
  });

  it('Phase 2: shuffles online options fairly, remaps correct answer, keeps option order stable per match, and randomizes across rematches', () => {
    const setupA = createServerOnlineMatch({
      matchId: 'srv-shuffle-a',
      difficulty: 'medium',
      trackSeed: 303,
      puzzleSeed: 1001,
    });
    const setupB = createServerOnlineMatch({
      matchId: 'srv-shuffle-b',
      difficulty: 'medium',
      trackSeed: 303,
      puzzleSeed: 2025,
    });

    // 1. All options preserved exactly once, correct answer text remapped accurately
    for (const [cpIdx, shuffled] of setupA.state.puzzles.entries()) {
      const original = ONLINE_PUZZLE_POOL.find((p) => p.id === shuffled.id)!;
      expect(original).toBeDefined();
      expect(shuffled.question).toBe(original.question);
      expect(shuffled.difficulty).toBe(original.difficulty);
      expect(shuffled.explanation).toBe(original.explanation);
      expect(shuffled.options).toHaveLength(original.options.length);
      expect([...shuffled.options].sort()).toEqual([...original.options].sort());
      expect(shuffled.options[shuffled.correctOptionIndex]).toBe(
        original.options[original.correctOptionIndex],
      );

      // Snapshot never exposes correctOptionIndex before finish
      expect(
        containsPrivateMatchSecrets(
          serializeSafeViewerSnapshot(setupA.state, {
            matchId: 'srv-shuffle-a',
            tick: cpIdx,
            viewerPlayerId: 'player1',
          }),
        ),
      ).toBe(false);
    }

    // 2. Both players receive identical shuffled option order when reaching the same checkpoint
    let state: MatchState = {
      ...setupA.state,
      players: {
        player1: { ...setupA.state.players.player1, status: 'AT_CHECKPOINT', currentCheckpointIndex: 0 },
        player2: { ...setupA.state.players.player2, status: 'AT_CHECKPOINT', currentCheckpointIndex: 0 },
      },
    };
    const p1Snap1 = serializeSafeViewerSnapshot(state, {
      matchId: 'srv-shuffle-a',
      tick: 10,
      viewerPlayerId: 'player1',
    });
    const p2Snap1 = serializeSafeViewerSnapshot(state, {
      matchId: 'srv-shuffle-a',
      tick: 10,
      viewerPlayerId: 'player2',
    });
    expect(p1Snap1.players.player1.activePuzzle).toEqual(p2Snap1.players.player2.activePuzzle);
    expect(p1Snap1.players.player1.activePuzzle).not.toBeNull();
    expect(JSON.stringify(p1Snap1)).not.toContain('correctOptionIndex');

    // 3. Repeated requests for the same active question do not reshuffle it
    const p1Snap2 = serializeSafeViewerSnapshot(state, {
      matchId: 'srv-shuffle-a',
      tick: 25,
      viewerPlayerId: 'player1',
    });
    expect(p1Snap2.players.player1.activePuzzle?.options).toEqual(
      p1Snap1.players.player1.activePuzzle?.options,
    );

    // 4. Server validates against the shuffled correctOptionIndex and rejects original index when moved
    const movedSetup = Array.from({ length: 20 }, (_, idx) =>
      createServerOnlineMatch({
        matchId: `srv-moved-${idx}`,
        difficulty: 'medium',
        trackSeed: 400 + idx,
        puzzleSeed: 7000 + idx * 17,
      }),
    ).find((s) => {
      const p = s.state.puzzles[0];
      const orig = ONLINE_PUZZLE_POOL.find((o) => o.id === p.id)!;
      return p.correctOptionIndex !== orig.correctOptionIndex;
    })!;
    expect(movedSetup).toBeDefined();

    let movedState: MatchState = {
      ...movedSetup.state,
      players: {
        player1: { ...movedSetup.state.players.player1, status: 'AT_CHECKPOINT', currentCheckpointIndex: 0 },
        player2: movedSetup.state.players.player2,
      },
    };
    const activePuzzle = movedState.puzzles[0];
    const originalPuzzle = ONLINE_PUZZLE_POOL.find((p) => p.id === activePuzzle.id)!;
    expect(activePuzzle.correctOptionIndex).not.toBe(originalPuzzle.correctOptionIndex);

    // Submitting original unshuffled index must be rejected as incorrect
    const origIdxRes = submitServerOnlineAnswer(movedState, {
      matchId: 'srv-moved-check',
      tick: 11,
      playerId: 'player1',
      optionIndex: originalPuzzle.correctOptionIndex,
    });
    expect(origIdxRes.result.accepted).toBe(true);
    expect(origIdxRes.result.correct).toBe(false);
    expect(origIdxRes.state.players.player1.hearts).toBe(2);

    // Wait out 0.75s cooldown & reject invalid index (>= options.length or < 0)
    movedState = origIdxRes.state;
    for (let i = 0; i < 16; i += 1) {
      movedState = stepSimulation(movedState, {}, 0.05);
    }
    const invalidRes = submitServerOnlineAnswer(movedState, {
      matchId: 'srv-moved-check',
      tick: 28,
      playerId: 'player1',
      optionIndex: 99,
    });
    expect(invalidRes.result.accepted).toBe(false);
    expect(invalidRes.result.reason).toBe('INVALID_OPTION');

    const rightRes = submitServerOnlineAnswer(movedState, {
      matchId: 'srv-moved-check',
      tick: 29,
      playerId: 'player1',
      optionIndex: activePuzzle.correctOptionIndex,
    });
    expect(rightRes.result.accepted).toBe(true);
    expect(rightRes.result.correct).toBe(true);
    expect(rightRes.result.unlockedCheckpointIndex).toBe(0);
    expect(activePuzzle.options[activePuzzle.correctOptionIndex]).toBe(
      originalPuzzle.options[originalPuzzle.correctOptionIndex],
    );

    // 5. Across questions & seeds, all 4 answer positions (0, 1, 2, 3) occur naturally (never stuck on 0/1)
    const observedCorrectIndexes = new Set<number>();
    const perPuzzleOrders = new Map<string, Set<string>>();
    for (let seed = 1; seed <= 30; seed += 1) {
      const sel = selectServerOnlinePuzzles('medium', 5, seed * 97 + 13);
      for (const p of sel.puzzles) {
        observedCorrectIndexes.add(p.correctOptionIndex);
        const orders = perPuzzleOrders.get(p.id) ?? new Set<string>();
        orders.add(JSON.stringify(p.options));
        perPuzzleOrders.set(p.id, orders);
      }
    }
    expect(observedCorrectIndexes).toEqual(new Set([0, 1, 2, 3]));
    expect([...perPuzzleOrders.values()].some((set) => set.size > 1)).toBe(true);

    // 6. Rematch setup (different puzzleSeed) can produce fresh option orders for the same puzzle pool
    const sameQuestionRematch = Array.from({ length: 12 }, (_, idx) =>
      selectServerOnlinePuzzles('medium', 5, 5000 + idx * 31).puzzles,
    );
    const firstSignature = JSON.stringify(setupB.state.puzzles.map((p) => p.options));
    expect(
      sameQuestionRematch.some((list) => JSON.stringify(list.map((p) => p.options)) !== firstSignature),
    ).toBe(true);
  });

  it('Phase 2.3A: selects valid sequences for Easy, Medium, and Hard, avoids repeats across consecutive rematches, and falls back cleanly when history exceeds pool slots', () => {
    for (const diff of ['easy', 'medium', 'hard'] as const) {
      const sel = selectServerOnlinePuzzles(diff, 5, 4242);
      expect(sel.puzzles).toHaveLength(5);
      expect(new Set(sel.puzzles.map((p) => p.id)).size).toBe(5);
      expect(sel.puzzles.map((p) => p.category)).toEqual([
        'CODE_TRACING',
        'DATA_STRUCTURES',
        'DEBUGGING',
        'ALGORITHM_TRACING',
        'COMPLEXITY',
      ]);
      const expectedTiers =
        diff === 'easy'
          ? ['easy', 'easy', 'medium', 'medium', 'hard']
          : diff === 'medium'
            ? ['easy', 'medium', 'medium', 'hard', 'hard']
            : ['medium', 'medium', 'hard', 'hard', 'hard'];
      expect(sel.puzzles.map((p) => p.difficulty)).toEqual(expectedTiers);
    }

    // 6 consecutive matches (initial + 5 rematches) with accumulating exclusions avoid repeats completely
    const seenAcrossRematches = new Set<string>();
    const excluded: string[] = [];
    for (let round = 0; round < 6; round += 1) {
      const sel = selectServerOnlinePuzzles('medium', 5, 9000 + round * 131, excluded);
      for (const puzzle of sel.puzzles) {
        expect(seenAcrossRematches.has(puzzle.id)).toBe(false);
        seenAcrossRematches.add(puzzle.id);
        excluded.push(puzzle.id);
      }
    }
    expect(seenAcrossRematches.size).toBe(30);

    // Exhausting an entire (category, difficulty) slot gracefully falls back to valid questions in that slot
    const allIds = ONLINE_PUZZLE_POOL.map((p) => p.id);
    const exhaustedFallback = selectServerOnlinePuzzles('hard', 5, 7777, allIds);
    expect(exhaustedFallback.puzzles).toHaveLength(5);
    expect(new Set(exhaustedFallback.puzzles.map((p) => p.id)).size).toBe(5);
    expect(exhaustedFallback.puzzles.map((p) => p.difficulty)).toEqual([
      'medium',
      'medium',
      'hard',
      'hard',
      'hard',
    ]);
  });
});
