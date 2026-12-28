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
  it('validates all 31 server-private ONLINE_PUZZLE_POOL puzzles strictly with canonical topics and 15-slot coverage', () => {
    expect(ONLINE_PUZZLE_POOL).toHaveLength(31);

    const validation = validateServerOnlinePuzzleBank();
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const slotCounts = new Map<string, number>();
    for (const puzzle of ONLINE_PUZZLE_POOL) {
      expect(isCanonicalDsaTopic(puzzle.topic)).toBe(true);
      expect(DSA_TOPICS).toContain(puzzle.topic);
      const slot = `${puzzle.category}:${puzzle.difficulty}`;
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }
    expect(slotCounts.size).toBe(15);
    for (const [, count] of slotCounts) {
      expect(count).toBeGreaterThanOrEqual(2);
    }

    const byId = new Map(ONLINE_PUZZLE_POOL.map((p) => [p.id, p]));
    expect(byId.get('srv-trace-easy-queue-sim')?.topic).toBe('Stacks and Queues');
    expect(byId.get('srv-ds-easy-bst-height')?.topic).toBe('Trees');
    expect(byId.get('srv-algo-med-dfs-postorder')?.topic).toBe('Graphs');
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
});
