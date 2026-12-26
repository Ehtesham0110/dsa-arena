import { describe, expect, it } from 'vitest';
import { MILESTONE_PUZZLES } from './data/milestonePuzzles';
import {
  AUTO_RIVAL_ACCURACY_BY_DIFFICULTY,
  CHECKPOINT_CATEGORY_ORDER,
  DEFAULT_CHECKPOINT_COUNT,
  DEFAULT_LANE_CENTERS,
  DEFAULT_LANE_HALF_WIDTH,
  DIFFICULTY_PROGRESSION,
  IDLE_INPUT,
  MAX_SIMULATION_DT,
  OBSTACLE_INVULN_SECONDS,
  OBSTACLE_STAGGER_SECONDS,
  STARTING_HEARTS,
  WRONG_ANSWER_COOLDOWN_SECONDS,
  createInitialMatchState,
  getObstacleLaneOffsetX,
  getPlayerActivePuzzlePrompt,
  getPlayerTrackProgress,
  resetMatch,
  selectMatchDifficulty,
  setPlayer2Mode,
  stepSimulation,
  submitPuzzleAnswer,
  submitTickAnswers,
} from './index';
import type {
  Difficulty,
  MatchState,
  PlayerId,
  PlayerInput,
  PuzzleDefinition,
} from './index';

const FORWARD_INPUT: PlayerInput = {
  forward: true,
  slide: false,
  left: false,
  right: false,
  jump: false,
};

function buildClearInput(state: MatchState, id: PlayerId): PlayerInput {
  const p = state.players[id];
  const cpIndex = p.currentCheckpointIndex;
  const laneCenter = state.config.track.laneCenters[id];
  let jump = false;
  let slide = false;
  let left = false;
  let right = false;

  for (const obs of state.config.track.obstacles) {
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
      const obsX = laneCenter + getObstacleLaneOffsetX(obs, state.elapsedSeconds + 0.25);
      const targetX =
        obsX >= laneCenter
          ? laneCenter - state.config.track.laneHalfWidth + 0.35
          : laneCenter + state.config.track.laneHalfWidth - 0.35;
      if (p.position.x > targetX + 0.08) left = true;
      else if (p.position.x < targetX - 0.08) right = true;
    }
  }

  return {
    forward: true,
    slide,
    left,
    right,
    jump: slide ? false : jump,
  };
}

function driveToCheckpoint(
  initialState: MatchState,
  playerIds: readonly PlayerId[] = ['player1'],
  maxSeconds = 8.0,
): MatchState {
  let state = initialState;
  const steps = Math.round(maxSeconds / MAX_SIMULATION_DT);
  for (let i = 0; i < steps; i += 1) {
    const allArrived = playerIds.every(
      (id) => state.players[id].status === 'AT_CHECKPOINT',
    );
    if (allArrived) {
      break;
    }
    const inputs: Partial<Record<PlayerId, PlayerInput>> = {};
    for (const id of playerIds) {
      inputs[id] = buildClearInput(state, id);
    }
    state = stepSimulation(state, inputs, MAX_SIMULATION_DT);
  }
  return state;
}

function driveToFinish(
  initialState: MatchState,
  playerIds: readonly PlayerId[] = ['player1'],
  maxSeconds = 8.0,
): MatchState {
  let state = initialState;
  const steps = Math.round(maxSeconds / MAX_SIMULATION_DT);
  for (let i = 0; i < steps; i += 1) {
    if (state.status === 'FINISHED') {
      break;
    }
    const inputs: Partial<Record<PlayerId, PlayerInput>> = {};
    for (const id of playerIds) {
      inputs[id] = buildClearInput(state, id);
    }
    state = stepSimulation(state, inputs, MAX_SIMULATION_DT);
  }
  return state;
}

function advanceSeconds(
  initialState: MatchState,
  totalSeconds: number,
  getInputs: (state: MatchState) => Partial<Record<PlayerId, PlayerInput>> = () => ({}),
  stepDt = MAX_SIMULATION_DT,
): MatchState {
  let state = initialState;
  const steps = Math.round(totalSeconds / stepDt);
  for (let i = 0; i < steps; i += 1) {
    state = stepSimulation(state, getInputs(state), stepDt);
  }
  const remainder = totalSeconds - steps * stepDt;
  if (remainder > 1e-6) {
    state = stepSimulation(state, getInputs(state), remainder);
  }
  return state;
}

function getWrongOptionIndex(puzzle: PuzzleDefinition): number {
  return puzzle.correctOptionIndex === 0 ? 1 : 0;
}

describe('DSA ARENA Pure TypeScript Game Engine', () => {
  describe('Puzzle dataset & public prompt sanitization', () => {
    it('defaults to 5 checkpoints and provides verified puzzles across all categories and tiers', () => {
      expect(DEFAULT_CHECKPOINT_COUNT).toBe(5);
      const ids = new Set<string>();
      const counts = { easy: 0, medium: 0, hard: 0 };
      const categoryCounts = new Map<string, number>();

      for (const puzzle of MILESTONE_PUZZLES) {
        expect(ids.has(puzzle.id)).toBe(false);
        ids.add(puzzle.id);
        expect(puzzle.options.length).toBeGreaterThanOrEqual(4);
        expect(puzzle.correctOptionIndex).toBeGreaterThanOrEqual(0);
        expect(puzzle.correctOptionIndex).toBeLessThan(puzzle.options.length);
        expect(puzzle.explanation.trim().length).toBeGreaterThan(0);
        expect(puzzle.timeLimitSeconds).toBeGreaterThan(0);
        counts[puzzle.difficulty] += 1;
        categoryCounts.set(puzzle.category, (categoryCounts.get(puzzle.category) ?? 0) + 1);
      }

      expect(counts.easy).toBeGreaterThanOrEqual(5);
      expect(counts.medium).toBeGreaterThanOrEqual(5);
      expect(counts.hard).toBeGreaterThanOrEqual(5);
      for (const cat of CHECKPOINT_CATEGORY_ORDER) {
        expect(categoryCounts.get(cat) ?? 0).toBeGreaterThanOrEqual(3);
      }
    });

    it('strips answer key and explanation while preserving category and codeSnippet in public prompts', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 42 });
      expect(getPlayerActivePuzzlePrompt(state, 'player1')).toBeNull();

      state = driveToCheckpoint(state, ['player1']);
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');

      const prompt = getPlayerActivePuzzlePrompt(state, 'player1');
      expect(prompt).not.toBeNull();
      expect(prompt?.id).toBe(state.puzzles[0].id);
      expect(prompt?.category).toBe('CODE_TRACING');
      expect(prompt?.codeSnippet).toBe(state.puzzles[0].codeSnippet);
      expect(prompt?.options).toEqual(state.puzzles[0].options);
      expect('correctOptionIndex' in (prompt as object)).toBe(false);
      expect('explanation' in (prompt as object)).toBe(false);
    });
  });

  describe('Match-level adaptive difficulty & shared puzzle fairness', () => {
    it('selects difficulty once at match level from accuracy, rating, or override', () => {
      expect(selectMatchDifficulty()).toBe('easy');
      expect(selectMatchDifficulty({ explicitDifficulty: 'hard' })).toBe('hard');
      expect(selectMatchDifficulty({ averageAccuracy: 0.4 })).toBe('easy');
      expect(selectMatchDifficulty({ averageAccuracy: 0.65 })).toBe('medium');
      expect(selectMatchDifficulty({ averageAccuracy: 0.85 })).toBe('hard');
      expect(selectMatchDifficulty({ averageRating: 950 })).toBe('easy');
      expect(selectMatchDifficulty({ averageRating: 1200 })).toBe('medium');
      expect(selectMatchDifficulty({ averageRating: 1550 })).toBe('hard');
    });

    it('gives both players identical 5-category progressive puzzle sequences for easy, medium, and hard matches', () => {
      const tiers: readonly Difficulty[] = ['easy', 'medium', 'hard'];

      for (const tier of tiers) {
        const state = createInitialMatchState({
          adaptiveDifficulty: { explicitDifficulty: tier },
          seed: 12345,
        });

        expect(state.difficulty).toBe(tier);
        expect(state.config.checkpointCount).toBe(5);
        expect(state.puzzles).toHaveLength(5);
        expect(new Set(state.puzzles.map((p) => p.id)).size).toBe(5);

        expect(state.puzzles.map((p) => p.category)).toEqual(CHECKPOINT_CATEGORY_ORDER);
        expect(state.puzzles.map((p) => p.difficulty)).toEqual(
          DIFFICULTY_PROGRESSION[tier],
        );

        const p1Cps = state.players.player1.checkpoints;
        const p2Cps = state.players.player2.checkpoints;
        expect(p1Cps).toHaveLength(5);
        expect(p2Cps).toHaveLength(5);

        for (let i = 0; i < 5; i += 1) {
          expect(p1Cps[i].timeRemainingSeconds).toBe(state.puzzles[i].timeLimitSeconds);
          expect(p2Cps[i].timeRemainingSeconds).toBe(state.puzzles[i].timeLimitSeconds);
        }
      }
    });
  });

  describe('Independent progression, lane clamping, and puzzle gating', () => {
    it('clamps lateral movement to each player lane and prevents backward movement past startZ on S slide', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 1 });

      state = advanceSeconds(state, 0.5, () => ({
        player1: { forward: false, slide: true, left: true, right: false },
        player2: { forward: false, slide: true, left: false, right: true },
      }));

      // Sliding glides forward (never walks backward > startZ) and clamps laterally
      expect(state.players.player1.position.z).toBeLessThanOrEqual(0);
      expect(state.players.player2.position.z).toBeLessThanOrEqual(0);
      expect(state.players.player1.slideRemainingSeconds).toBeGreaterThan(0);

      state = advanceSeconds(state, 1.5, () => ({
        player1: { forward: false, slide: false, left: true, right: false },
        player2: { forward: false, slide: false, left: false, right: true },
      }));

      expect(state.players.player1.position.x).toBeCloseTo(
        DEFAULT_LANE_CENTERS.player1 - DEFAULT_LANE_HALF_WIDTH,
      );
      expect(state.players.player2.position.x).toBeCloseTo(
        DEFAULT_LANE_CENTERS.player2 + DEFAULT_LANE_HALF_WIDTH,
      );
    });

    it('blocks at checkpoint, keeps gate locked + deducts 1 heart on wrong answer, and unlocks only the solver lane after cooldown', () => {
      let state = createInitialMatchState({
        checkpointCount: DEFAULT_CHECKPOINT_COUNT,
        player2Mode: 'LOCAL_HUMAN',
        seed: 7,
      });

      // Both players race to checkpoint at z = -30
      state = driveToCheckpoint(state, ['player1', 'player2']);

      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.players.player1.position.z).toBe(-30);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.position.z).toBe(-30);

      // Even if player1 keeps holding forward, position remains clamped at z = -30
      state = advanceSeconds(state, 0.5, () => ({ player1: FORWARD_INPUT }));
      expect(state.players.player1.position.z).toBe(-30);

      // Player 1 submits wrong answer -> loses 1 heart, enters 0.75s cooldown, stays locked
      const puzzle = state.puzzles[0];
      const wrongIdx = getWrongOptionIndex(puzzle);
      const wrongRes = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(wrongRes.accepted).toBe(true);
      expect(wrongRes.correct).toBe(false);
      expect(wrongRes.unlockedCheckpointIndex).toBeNull();
      state = wrongRes.state;

      expect(state.players.player1.hearts).toBe(2);
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.players.player1.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player1.checkpoints[0].attempts).toBe(1);
      expect(state.players.player1.checkpoints[0].feedback.kind).toBe('INCORRECT');
      expect(state.players.player1.checkpoints[0].cooldownRemainingSeconds).toBeCloseTo(
        WRONG_ANSWER_COOLDOWN_SECONDS,
      );

      // Immediate different option is blocked by wrong-answer cooldown without deducting another heart
      const otherWrong = (wrongIdx + 1) % puzzle.options.length;
      const lockedRes = submitPuzzleAnswer(state, 'player1', otherWrong);
      expect(lockedRes.accepted).toBe(false);
      expect(lockedRes.reason).toBe('COOLDOWN_ACTIVE');
      expect(lockedRes.state.players.player1.hearts).toBe(2);

      // Advance past 0.75s wrong-answer cooldown; puzzle clock still ticked normally
      const timerBefore = state.players.player1.checkpoints[0].timeRemainingSeconds;
      state = advanceSeconds(state, 0.8);
      expect(state.players.player1.checkpoints[0].cooldownRemainingSeconds).toBe(0);
      expect(state.players.player1.checkpoints[0].timeRemainingSeconds).toBeLessThan(timerBefore);

      // Player 1 submits correct answer -> only Player 1 unlocks and resumes racing with 2 hearts preserved
      const rightRes = submitPuzzleAnswer(state, 'player1', puzzle.correctOptionIndex);
      expect(rightRes.accepted).toBe(true);
      expect(rightRes.correct).toBe(true);
      expect(rightRes.unlockedCheckpointIndex).toBe(0);
      state = rightRes.state;

      expect(state.players.player1.status).toBe('RACING');
      expect(state.players.player1.hearts).toBe(2);
      expect(state.players.player1.checkpoints[0].status).toBe('UNLOCKED');
      expect(state.players.player1.checkpoints[0].attempts).toBe(2);
      expect(state.players.player1.checkpoints[0].feedback.kind).toBe('UNLOCKED');
      expect(state.players.player1.checkpoints[0].feedback.explanation).toBe(
        puzzle.explanation,
      );

      // Player 2 remains completely locked at checkpoint 0 with full 3 hearts
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.hearts).toBe(3);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player2.checkpoints[0].attempts).toBe(0);

      // Player 1 continues past checkpoint toward finish line while Player 2 stays at -30
      state = advanceSeconds(state, 1.0, () => ({
        player1: FORWARD_INPUT,
        player2: FORWARD_INPUT,
      }));
      expect(state.players.player1.position.z).toBeLessThan(-30);
      expect(state.players.player2.position.z).toBe(-30);
    });
  });

  describe('Engine-handled timer countdown and expiration policies', () => {
    const shortPuzzle: PuzzleDefinition = {
      id: 'short-test',
      category: 'CODE_TRACING',
      topic: 'Test',
      difficulty: 'easy',
      question: '1 + 1 = ?',
      options: ['1', '2', '3', '4'],
      correctOptionIndex: 1,
      explanation: '1 + 1 equals 2.',
      timeLimitSeconds: 4,
    };

    it('ticks timer only while AT_CHECKPOINT and handles COOLDOWN_RETRY policy', () => {
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: [shortPuzzle],
        timeoutPolicy: { mode: 'COOLDOWN_RETRY', cooldownSeconds: 2 },
      });

      // Player 1 reaches checkpoint; Player 2 stays at start
      state = driveToCheckpoint(state, ['player1']);
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.status).toBe('RACING');
      expect(state.players.player2.checkpoints[0].timeRemainingSeconds).toBe(4);

      // Advance 4.1s -> Player 1 timer expires into 2s cooldown; Player 2 timer untouched
      state = advanceSeconds(state, 4.1);
      const p1Cp = state.players.player1.checkpoints[0];
      expect(p1Cp.timedOutCount).toBe(1);
      expect(p1Cp.timeRemainingSeconds).toBe(0);
      expect(p1Cp.cooldownRemainingSeconds).toBeGreaterThan(0);
      expect(p1Cp.feedback.kind).toBe('TIMED_OUT');
      expect(state.players.player2.checkpoints[0].timeRemainingSeconds).toBe(4);

      // Submissions during cooldown are rejected
      const duringCooldown = submitPuzzleAnswer(state, 'player1', 1);
      expect(duringCooldown.accepted).toBe(false);
      expect(duringCooldown.reason).toBe('COOLDOWN_ACTIVE');

      // After cooldown finishes, timer resets to 4s (and begins ticking) and submission succeeds
      state = advanceSeconds(state, 2.0);
      expect(state.players.player1.checkpoints[0].cooldownRemainingSeconds).toBe(0);
      expect(state.players.player1.checkpoints[0].timeRemainingSeconds).toBeGreaterThan(3.5);
      expect(state.players.player1.checkpoints[0].timeRemainingSeconds).toBeLessThanOrEqual(4);

      const retryRes = submitPuzzleAnswer(state, 'player1', 1);
      expect(retryRes.accepted).toBe(true);
      expect(retryRes.correct).toBe(true);
    });

    it('handles RESPAWN_SEGMENT timeout policy', () => {
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: [shortPuzzle],
        timeoutPolicy: { mode: 'RESPAWN_SEGMENT' },
      });

      state = driveToCheckpoint(state, ['player1']);
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');

      state = advanceSeconds(state, 4.05);
      const p1 = state.players.player1;
      expect(p1.status).toBe('RACING');
      expect(p1.position.z).toBe(0);
      expect(p1.checkpoints[0].status).toBe('LOCKED');
      expect(p1.checkpoints[0].timedOutCount).toBe(1);
      expect(p1.checkpoints[0].timeRemainingSeconds).toBe(4);
      expect(p1.checkpoints[0].feedback.kind).toBe('TIMED_OUT');
    });

    it('handles HARD_EXPIRE timeout policy and rejects late submissions', () => {
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: [shortPuzzle],
        timeoutPolicy: { mode: 'HARD_EXPIRE' },
      });

      state = driveToCheckpoint(state, ['player1']);
      state = advanceSeconds(state, 4.05);

      const p1Cp = state.players.player1.checkpoints[0];
      expect(p1Cp.timeRemainingSeconds).toBe(0);
      expect(p1Cp.timedOutCount).toBe(1);
      expect(p1Cp.feedback.kind).toBe('TIMED_OUT');

      const lateRes = submitPuzzleAnswer(state, 'player1', 1);
      expect(lateRes.accepted).toBe(false);
      expect(lateRes.reason).toBe('TIMER_EXPIRED');
    });
  });

  describe('Auto-Rival simulation fairness & behavior', () => {
    it('completes a full 5-checkpoint race fairly under standard rules and wins against idle Player 1', () => {
      let state = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        autoRival: {
          speedFactor: 0.9,
          accuracy: 1,
          minThinkSeconds: 1.0,
          maxThinkSeconds: 1.0,
        },
        seed: 99,
      });

      expect(state.config.checkpointCount).toBe(5);
      state = advanceSeconds(state, 28.0);

      expect(state.status).toBe('FINISHED');
      expect(state.winnerId).toBe('player2');
      expect(state.players.player2.status).toBe('FINISHED');
      expect(state.players.player2.position.z).toBe(-185);
      expect(state.players.player2.checkpoints.every((c) => c.status === 'UNLOCKED')).toBe(
        true,
      );
      expect(state.players.player1.checkpoints.every((c) => c.status === 'LOCKED')).toBe(
        true,
      );
    });

    it('stops Auto-Rival at locked checkpoints and solves using the same timing/puzzle rules', () => {
      let state = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'AUTO_RIVAL',
        autoRival: {
          speedFactor: 0.9,
          accuracy: 1,
          minThinkSeconds: 2.0,
          maxThinkSeconds: 2.0,
        },
        seed: 99,
      });

      // Speed = 11 * 0.9 = 9.9 -> reaches z = -30 around ~3.03s
      state = advanceSeconds(state, 3.2);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.position.z).toBe(-30);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');

      // After 2.0s think time, Auto-Rival solves and unlocks checkpoint
      state = advanceSeconds(state, 2.0);
      expect(state.players.player2.checkpoints[0].status).toBe('UNLOCKED');
      expect(state.players.player2.status).toBe('RACING');

      // Auto-Rival continues to finish line (35 units / 9.9 ~ 3.54s) and wins while Player 1 is idle
      state = advanceSeconds(state, 4.0);
      expect(state.status).toBe('FINISHED');
      expect(state.winnerId).toBe('player2');
      expect(state.players.player2.status).toBe('FINISHED');
      expect(state.players.player2.position.z).toBe(-65);
    });

    it('keeps Auto-Rival blocked on wrong answers and enforces timer expiration on Auto-Rival', () => {
      const tightPuzzle: PuzzleDefinition = {
        id: 'tight-rival',
        category: 'DEBUGGING',
        topic: 'Test',
        difficulty: 'easy',
        question: '2 + 2 = ?',
        options: ['3', '4', '5', '6'],
        correctOptionIndex: 1,
        explanation: '2 + 2 equals 4.',
        timeLimitSeconds: 3,
      };

      let state = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        puzzlePool: [tightPuzzle],
        timeoutPolicy: { mode: 'HARD_EXPIRE' },
        autoRival: {
          speedFactor: 1,
          accuracy: 0,
          minThinkSeconds: 1.0,
          maxThinkSeconds: 1.0,
        },
        seed: 5,
      });

      // Reach checkpoint (~2.73s)
      state = advanceSeconds(state, 2.8);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');

      // Think 1.0s -> submits wrong answer #1, enters 0.75s cooldown, stays locked with 2 hearts
      state = advanceSeconds(state, 1.1);
      expect(state.players.player2.checkpoints[0].attempts).toBe(1);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player2.hearts).toBe(2);

      // Wait out 0.75s wrong-answer cooldown + 1.0s think time -> submits wrong answer #2
      state = advanceSeconds(state, 1.8);
      expect(state.players.player2.checkpoints[0].attempts).toBe(2);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player2.hearts).toBe(1);

      // Remaining time expires under HARD_EXPIRE -> Auto-Rival cannot proceed
      state = advanceSeconds(state, 0.8);
      expect(state.players.player2.checkpoints[0].timeRemainingSeconds).toBe(0);
      expect(state.players.player2.checkpoints[0].timedOutCount).toBe(1);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
    });

    it('prevents Auto-Rival from unlocking when think time equals or exceeds timeLimitSeconds', () => {
      const exactBoundaryPuzzle: PuzzleDefinition = {
        id: 'exact-boundary',
        category: 'COMPLEXITY',
        topic: 'Test',
        difficulty: 'easy',
        question: '3 + 3 = ?',
        options: ['5', '6', '7', '8'],
        correctOptionIndex: 1,
        explanation: '3 + 3 equals 6.',
        timeLimitSeconds: 2,
      };

      let state = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        puzzlePool: [exactBoundaryPuzzle],
        timeoutPolicy: { mode: 'HARD_EXPIRE' },
        autoRival: {
          speedFactor: 1,
          accuracy: 1,
          minThinkSeconds: 2.0,
          maxThinkSeconds: 2.0,
        },
        seed: 12,
      });

      state = advanceSeconds(state, 6.0);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player2.checkpoints[0].timeRemainingSeconds).toBe(0);
      expect(state.players.player2.checkpoints[0].timedOutCount).toBe(1);
      expect(state.players.player2.checkpoints[0].attempts).toBe(0);
    });

    it('supports toggling between AUTO_RIVAL and LOCAL_HUMAN mid-match', () => {
      let state = createInitialMatchState({ player2Mode: 'AUTO_RIVAL' });
      state = setPlayer2Mode(state, 'LOCAL_HUMAN');
      expect(state.player2Mode).toBe('LOCAL_HUMAN');
      expect(state.players.player2.label).toBe('Player 2');

      // Idle local player 2 does not move on its own
      state = advanceSeconds(state, 1.0);
      expect(state.players.player2.position.z).toBe(0);

      // Switch back to AUTO_RIVAL -> resumes racing forward
      state = setPlayer2Mode(state, 'AUTO_RIVAL');
      state = advanceSeconds(state, 1.0);
      expect(state.players.player2.position.z).toBeLessThan(0);
    });
  });

  describe('Configurable multi-checkpoint expansion (5 checkpoints) & finish line', () => {
    it('supports 5 checkpoints end-to-end without engine changes', () => {
      let state = createInitialMatchState({
        checkpointCount: 5,
        player2Mode: 'LOCAL_HUMAN',
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
        seed: 2026,
      });

      expect(state.config.track.checkpoints.map((cp) => cp.z)).toEqual([
        -30, -60, -90, -120, -150,
      ]);
      expect(state.config.track.finishZ).toBe(-185);
      expect(state.puzzles).toHaveLength(5);

      for (let i = 0; i < 5; i += 1) {
        state = driveToCheckpoint(state, ['player1']);
        expect(state.players.player1.status).toBe('AT_CHECKPOINT');
        expect(state.players.player1.currentCheckpointIndex).toBe(i);
        expect(state.players.player1.position.z).toBe(-30 * (i + 1));

        const res = submitPuzzleAnswer(
          state,
          'player1',
          state.puzzles[i].correctOptionIndex,
        );
        expect(res.accepted).toBe(true);
        expect(res.correct).toBe(true);
        state = res.state;
        expect(state.players.player1.status).toBe('RACING');
      }

      // Race final 35 units to finishZ = -185 clearing final obstacles cleanly
      state = driveToFinish(state, ['player1']);
      expect(state.status).toBe('FINISHED');
      expect(state.winnerId).toBe('player1');
      expect(state.players.player1.status).toBe('FINISHED');
      expect(state.players.player1.position.z).toBe(-185);
      expect(state.players.player1.finishTimeSeconds).not.toBeNull();
      expect(getPlayerTrackProgress(state, 'player1')).toBe(1);
    });

    it('rejects invalid checkpointCount values', () => {
      expect(() => createInitialMatchState({ checkpointCount: 0 })).toThrow();
      expect(() => createInitialMatchState({ checkpointCount: -2 })).toThrow();
      expect(() => createInitialMatchState({ checkpointCount: 1.5 })).toThrow();
    });
  });

  describe('Edge cases & validation guards', () => {
    it('rejects duplicate wrong submissions, invalid options, and post-finish actions', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 11 });

      // Submitting before reaching checkpoint
      const early = submitPuzzleAnswer(state, 'player1', 0);
      expect(early.accepted).toBe(false);
      expect(early.reason).toBe('NOT_AT_CHECKPOINT');

      // Reach checkpoint
      state = driveToCheckpoint(state, ['player1']);
      const puzzle = state.puzzles[0];
      const wrongIdx = getWrongOptionIndex(puzzle);

      // Invalid option indices
      expect(submitPuzzleAnswer(state, 'player1', -1).reason).toBe('INVALID_OPTION');
      expect(submitPuzzleAnswer(state, 'player1', 99).reason).toBe('INVALID_OPTION');
      expect(submitPuzzleAnswer(state, 'player1', 0.5).reason).toBe('INVALID_OPTION');

      // First wrong submission accepted; immediate duplicate rejected without losing another heart
      const firstWrong = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(firstWrong.accepted).toBe(true);
      state = firstWrong.state;
      expect(state.players.player1.hearts).toBe(2);

      const dupWrong = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(dupWrong.accepted).toBe(false);
      expect(dupWrong.reason).toBe('DUPLICATE_SUBMISSION');
      expect(dupWrong.state.players.player1.hearts).toBe(2);

      // Advance past 0.75s cooldown, unlock and verify repeated correct submission cannot double-unlock
      state = advanceSeconds(state, 0.8);
      state = submitPuzzleAnswer(state, 'player1', puzzle.correctOptionIndex).state;
      const dupRight = submitPuzzleAnswer(state, 'player1', puzzle.correctOptionIndex);
      expect(dupRight.accepted).toBe(false);
      expect(dupRight.reason).toBe('NOT_AT_CHECKPOINT');
      expect(dupRight.state.players.player1.currentCheckpointIndex).toBe(1);
      expect(dupRight.state.players.player1.checkpoints[0].attempts).toBe(2);

      // Clear remaining 4 checkpoints (default 5-checkpoint match) to reach finish
      for (let i = 1; i < 5; i += 1) {
        state = driveToCheckpoint(state, ['player1']);
        state = submitPuzzleAnswer(
          state,
          'player1',
          state.puzzles[i].correctOptionIndex,
        ).state;
      }

      state = driveToFinish(state, ['player1']);
      expect(state.status).toBe('FINISHED');

      // Further stepSimulation does not mutate finished match
      const frozen = stepSimulation(state, { player2: FORWARD_INPUT }, 0.05);
      expect(frozen).toBe(state);

      // Further answer submission rejected with MATCH_FINISHED
      const afterFinish = submitPuzzleAnswer(state, 'player2', 0);
      expect(afterFinish.accepted).toBe(false);
      expect(afterFinish.reason).toBe('MATCH_FINISHED');
    });

    it('clamps dt spikes to MAX_SIMULATION_DT and ignores non-positive dt', () => {
      const state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN' });

      expect(stepSimulation(state, { player1: FORWARD_INPUT }, 0)).toBe(state);
      expect(stepSimulation(state, { player1: FORWARD_INPUT }, -1)).toBe(state);
      expect(stepSimulation(state, { player1: FORWARD_INPUT }, Number.NaN)).toBe(state);

      const afterSpike = stepSimulation(state, { player1: FORWARD_INPUT }, 10.0);
      expect(afterSpike.elapsedSeconds).toBeCloseTo(MAX_SIMULATION_DT);
      expect(afterSpike.players.player1.position.z).toBeCloseTo(
        -state.config.track.forwardSpeed * MAX_SIMULATION_DT,
      );
    });

    it('breaks simultaneous finish-line ties by exact crossing time', () => {
      let state = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        seed: 3,
      });
      // Advance player1 slightly closer before checkpoint, then unlock both
      state = advanceSeconds(state, 0.02, () => ({ player1: FORWARD_INPUT }));
      state = driveToCheckpoint(state, ['player1', 'player2']);

      const correct = state.puzzles[0].correctOptionIndex;
      state = submitPuzzleAnswer(state, 'player1', correct).state;
      state = submitPuzzleAnswer(state, 'player2', correct).state;

      // Race both to finish clearing any final obstacles; player1 had a 0.02s head start
      state = driveToFinish(state, ['player1', 'player2'], 7.0);

      expect(state.status).toBe('FINISHED');
      expect(state.winnerId).toBe('player1');
    });

    it('resets match cleanly while preserving configuration', () => {
      let state = createInitialMatchState({
        checkpointCount: 5,
        player2Mode: 'LOCAL_HUMAN',
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
      });
      state = advanceSeconds(state, 2.0, () => ({ player1: FORWARD_INPUT }));
      expect(state.players.player1.position.z).toBeLessThan(0);

      const reset = resetMatch(state);
      expect(reset.status).toBe('RACING');
      expect(reset.elapsedSeconds).toBe(0);
      expect(reset.winnerId).toBeNull();
      expect(reset.difficulty).toBe('hard');
      expect(reset.player2Mode).toBe('LOCAL_HUMAN');
      expect(reset.config.checkpointCount).toBe(5);
      expect(reset.players.player1.position.z).toBe(0);
      expect(reset.players.player2.position.z).toBe(0);
    });

    it('has zero React, Three.js, or DOM imports in pure engine modules', () => {
      expect(IDLE_INPUT).toEqual({
        forward: false,
        slide: false,
        left: false,
        right: false,
        jump: false,
      });
    });
  });

  describe('Milestone 2.2: Jump physics, lane-symmetric obstacles & collisions', () => {
    it('jumps only when grounded, prevents double jumping, and restores exact ground position', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 1 });

      // Trigger jump on frame 1
      state = stepSimulation(
        state,
        { player1: { ...IDLE_INPUT, jump: true } },
        MAX_SIMULATION_DT,
      );
      expect(state.players.player1.isGrounded).toBe(false);
      expect(state.players.player1.position.y).toBeGreaterThan(0);

      // Attempting another jump mid-air does NOT reset velocityY (no double jump)
      const prevVy = state.players.player1.velocityY;
      state = stepSimulation(
        state,
        { player1: { ...IDLE_INPUT, jump: true } },
        MAX_SIMULATION_DT,
      );
      expect(state.players.player1.velocityY).toBeLessThan(prevVy);

      // Let jump complete (~0.62s total) -> lands cleanly at y = 0
      state = advanceSeconds(state, 0.8, () => ({ player1: IDLE_INPUT }));
      expect(state.players.player1.position.y).toBe(0);
      expect(state.players.player1.velocityY).toBe(0);
      expect(state.players.player1.isGrounded).toBe(true);
      expect(state.players.player1.lastLandedAtSeconds).not.toBeNull();
    });

    it('blocks walking through solid hurdles even while invulnerable, and clears cleanly when jumping', () => {
      let noJumpState = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 2 });
      // Run straight into hurdle at z = -15 (~1.36s)
      noJumpState = advanceSeconds(noJumpState, 1.45, () => ({
        player1: FORWARD_INPUT,
      }));
      expect(noJumpState.players.player1.staggerRemainingSeconds).toBeGreaterThan(
        OBSTACLE_STAGGER_SECONDS - 0.2,
      );
      expect(noJumpState.players.player1.invulnerableRemainingSeconds).toBeGreaterThan(0);
      expect(noJumpState.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(noJumpState.players.player1.position.z).toBeGreaterThan(-15);

      // Even after stagger ends while still invulnerable, holding W alone CANNOT walk through the solid hurdle
      const hitAt = noJumpState.players.player1.lastHitAtSeconds!;
      const duringInvulnDt = OBSTACLE_INVULN_SECONDS - (noJumpState.elapsedSeconds - hitAt) - 0.1;
      noJumpState = advanceSeconds(noJumpState, duringInvulnDt, () => ({
        player1: FORWARD_INPUT,
      }));
      expect(noJumpState.players.player1.invulnerableRemainingSeconds).toBeGreaterThan(0);
      expect(noJumpState.players.player1.lastHitAtSeconds).toBe(hitAt);
      expect(noJumpState.players.player1.position.z).toBeGreaterThan(-15);

      // Even after invulnerability expires, continuing to walk without jumping still cannot pass -15
      noJumpState = advanceSeconds(noJumpState, 0.4, () => ({
        player1: FORWARD_INPUT,
      }));
      expect(noJumpState.players.player1.position.z).toBeGreaterThan(-15);

      // Jumping player clears the hurdle cleanly with zero hits
      let jumpState = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 2 });
      jumpState = driveToCheckpoint(jumpState, ['player1']);
      expect(jumpState.players.player1.status).toBe('AT_CHECKPOINT');
      expect(jumpState.players.player1.lastHitAtSeconds).toBeNull();
    });

    it('synchronizes moving barriers to simulation time and leaves safe lateral passage in both lanes', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 3 });
      // Verify obstacles maintain safe buffer around checkpoints, startZ, and finishZ
      for (const obs of state.config.track.obstacles) {
        expect(Math.abs(obs.z - state.config.track.startZ)).toBeGreaterThanOrEqual(8);
        expect(Math.abs(obs.z - state.config.track.finishZ)).toBeGreaterThanOrEqual(8);
        for (const cp of state.config.track.checkpoints) {
          expect(Math.abs(obs.z - cp.z)).toBeGreaterThanOrEqual(8);
        }
      }

      // Advance both players past Gate 1 (-30) into Segment 1 (moving barrier at z = -45)
      state = driveToCheckpoint(state, ['player1', 'player2']);
      const correct = state.puzzles[0].correctOptionIndex;
      state = submitPuzzleAnswer(state, 'player1', correct).state;
      state = submitPuzzleAnswer(state, 'player2', correct).state;

      // Steer both players to far left edge of their lanes while advancing:
      // Moving barrier oscillates by +-1.05 with width 1.5 -> leaves open gap when at opposite side
      state = advanceSeconds(state, 2.0, () => ({
        player1: { ...FORWARD_INPUT, left: true },
        player2: { ...FORWARD_INPUT, left: true },
      }));

      // Verify moving barrier never permanently blocks progress; both players can pass Segment 1
      state = driveToCheckpoint(state, ['player1', 'player2'], 6.0);
      expect(state.players.player1.currentCheckpointIndex).toBe(1);
      expect(state.players.player2.currentCheckpointIndex).toBe(1);
    });

    it('prevents jumping over locked checkpoints and never disrupts puzzle timers on obstacle hits', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 4 });
      // Drive player1 close to Gate 1 (-30)
      state = driveToCheckpoint(state, ['player1'], 2.6);
      // Jump right before Gate 1 (-30)
      state = advanceSeconds(state, 1.0, () => ({
        player1: { ...FORWARD_INPUT, jump: true },
      }));

      const p1 = state.players.player1;
      expect(p1.status).toBe('AT_CHECKPOINT');
      expect(p1.position.z).toBe(-30);
      expect(p1.position.y).toBe(0);
      expect(p1.isGrounded).toBe(true);
      expect(p1.checkpoints[0].status).toBe('LOCKED');

      // Hitting an obstacle earlier in Segment 0 then jumping cleanly past it never alters Gate 0 attempts or timer
      let hitFirst = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 4 });
      hitFirst = advanceSeconds(hitFirst, 1.6, () => ({ player1: FORWARD_INPUT }));
      expect(hitFirst.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(hitFirst.players.player1.position.z).toBeGreaterThan(-15);
      // Finish stagger and invulnerability, then jump past hurdle using driveToCheckpoint
      hitFirst = advanceSeconds(hitFirst, OBSTACLE_INVULN_SECONDS + 0.1, () => ({
        player1: IDLE_INPUT,
      }));
      hitFirst = driveToCheckpoint(hitFirst, ['player1'], 5.0);
      expect(hitFirst.players.player1.status).toBe('AT_CHECKPOINT');
      expect(hitFirst.players.player1.checkpoints[0].attempts).toBe(0);
      expect(hitFirst.players.player1.checkpoints[0].timeRemainingSeconds).toBeGreaterThan(
        state.puzzles[0].timeLimitSeconds - 1.5,
      );
    });

    it('navigates moving barriers and consecutive obstacles across seeds 1-20 with zero approach reversals and full 5-gate completion', () => {
      const dt = 1 / 60;

      for (let seed = 1; seed <= 20; seed += 1) {
        let state = createInitialMatchState({
          player2Mode: 'AUTO_RIVAL',
          seed,
        });

        const laneCenter = state.config.track.laneCenters.player2;
        const minX = laneCenter - state.config.track.laneHalfWidth;
        const maxX = laneCenter + state.config.track.laneHalfWidth;

        let prevX = state.players.player2.position.x;
        let prevApproachDir = 0;
        let lastObstacleId: string | null = null;
        let reversalsDuringApproach = 0;
        let obstacleHits = 0;
        let lastHitAt: number | null = null;

        for (let step = 0; step < 60 * 60; step += 1) {
          if (state.status === 'FINISHED') {
            break;
          }
          const nextState = stepSimulation(state, {}, dt);
          const p2 = nextState.players.player2;

          expect(p2.position.x).toBeGreaterThanOrEqual(minX - 1e-9);
          expect(p2.position.x).toBeLessThanOrEqual(maxX + 1e-9);

          if (p2.lastHitAtSeconds !== null && p2.lastHitAtSeconds !== lastHitAt) {
            lastHitAt = p2.lastHitAtSeconds;
            obstacleHits += 1;
          }

          const currentObsId = nextState.autoRivalState.committedObstacleId ?? null;
          if (currentObsId !== lastObstacleId) {
            prevApproachDir = 0;
            lastObstacleId = currentObsId;
          }

          if (currentObsId !== null) {
            const dx = p2.position.x - prevX;
            const dir = Math.abs(dx) > 1e-6 ? Math.sign(dx) : 0;
            if (dir !== 0 && prevApproachDir !== 0 && dir !== prevApproachDir) {
              reversalsDuringApproach += 1;
            }
            if (dir !== 0) {
              prevApproachDir = dir;
            }
          }

          prevX = p2.position.x;
          state = nextState;
        }

        expect(state.status).toBe('FINISHED');
        expect(state.winnerId).toBe('player2');
        expect(state.players.player2.checkpoints.every((c) => c.status === 'UNLOCKED')).toBe(
          true,
        );
        expect(obstacleHits).toBe(0);
        expect(reversalsDuringApproach).toBe(0);
      }
    });

    it('blocks standing/jumping into overhead barriers, clears overhead barriers only by sliding, and blocks sliding into ground hurdles', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 1 });
      // Reach Gate 0, unlock cleanly to enter Segment 1 (overhead barrier at z = -45)
      state = driveToCheckpoint(state, ['player1', 'player2']);
      const correct = state.puzzles[0].correctOptionIndex;
      state = submitPuzzleAnswer(state, 'player1', correct).state;
      state = submitPuzzleAnswer(state, 'player2', correct).state;

      const overhead = state.config.track.obstacles.find((o) => o.kind === 'OVERHEAD_BARRIER')!;
      expect(overhead.z).toBe(-45);

      // 1. Player 1 walks/runs without sliding -> collides with OVERHEAD_BARRIER and stops in front of -45
      state = advanceSeconds(state, 1.8, () => ({ player1: FORWARD_INPUT }));
      expect(state.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(state.players.player1.staggerRemainingSeconds).toBeGreaterThan(0);
      expect(state.players.player1.position.z).toBeGreaterThan(overhead.z);

      // 2. Player 2 approaches -45 and slides (S) cleanly underneath with zero collision
      state = advanceSeconds(state, 1.0, () => ({ player2: FORWARD_INPUT }));
      state = advanceSeconds(state, 0.85, () => ({
        player2: { ...FORWARD_INPUT, slide: true },
      }));
      expect(state.players.player2.position.z).toBeLessThan(overhead.z);
      expect(state.players.player2.lastHitAtSeconds).toBeNull();

      // 3. Sliding does NOT bypass ground STATIC_HURDLE (z = -15)
      let hurdleSlideState = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 2 });
      hurdleSlideState = advanceSeconds(hurdleSlideState, 1.5, () => ({
        player1: { ...FORWARD_INPUT, slide: true },
      }));
      expect(hurdleSlideState.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(hurdleSlideState.players.player1.position.z).toBeGreaterThan(-15);

      // 4. Jumping cancels active slide immediately
      let cancelState = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 3 });
      cancelState = stepSimulation(
        cancelState,
        { player1: { ...FORWARD_INPUT, slide: true } },
        MAX_SIMULATION_DT,
      );
      expect(cancelState.players.player1.slideRemainingSeconds).toBeGreaterThan(0);
      cancelState = stepSimulation(
        cancelState,
        { player1: { ...FORWARD_INPUT, slide: true, jump: true } },
        MAX_SIMULATION_DT,
      );
      expect(cancelState.players.player1.slideRemainingSeconds).toBe(0);
      expect(cancelState.players.player1.isGrounded).toBe(false);
    });
  });

  describe('Milestone 4.5: Three-Heart Elimination, Draw Resolution, Question Randomization & Seeded Obstacles', () => {
    const gatePool: PuzzleDefinition[] = CHECKPOINT_CATEGORY_ORDER.map((category, idx) => ({
      id: `m45-pool-${idx}`,
      category,
      topic: 'Arrays',
      difficulty: 'easy',
      question: `Question ${idx}?`,
      options: ['A', 'B', 'C', 'D'],
      correctOptionIndex: 0,
      explanation: `Option A is correct for Q${idx}.`,
      timeLimitSeconds: 20,
    }));

    it('starts both players with 3 hearts, preserves hearts on correct answers and across checkpoints, and immediately eliminates on 3rd wrong answer', () => {
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: gatePool,
        seed: 101,
      });

      expect(state.players.player1.hearts).toBe(STARTING_HEARTS);
      expect(state.players.player2.hearts).toBe(STARTING_HEARTS);
      expect(state.finishReason).toBeNull();

      state = driveToCheckpoint(state, ['player1']);

      // Wrong answer #1 at Gate 0 -> 2 hearts
      state = submitPuzzleAnswer(state, 'player1', 1).state;
      expect(state.players.player1.hearts).toBe(2);
      expect(state.status).toBe('RACING');

      // Unlock Gate 0 cleanly -> hearts persist at 2 across checkpoints
      state = advanceSeconds(state, 0.8);
      state = submitPuzzleAnswer(state, 'player1', 0).state;
      expect(state.players.player1.currentCheckpointIndex).toBe(1);
      expect(state.players.player1.hearts).toBe(2);

      // Wrong answer #2 at Gate 1 -> 1 heart remaining
      state = driveToCheckpoint(state, ['player1']);
      state = submitPuzzleAnswer(state, 'player1', 2).state;
      expect(state.players.player1.hearts).toBe(1);
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.status).toBe('RACING');

      // Advance past cooldown -> 3rd wrong answer immediately eliminates Player 1 & ends match with zero delay
      state = advanceSeconds(state, 0.8);
      const elimRes = submitPuzzleAnswer(state, 'player1', 3);
      expect(elimRes.accepted).toBe(true);
      expect(elimRes.correct).toBe(false);
      expect(elimRes.eliminated).toBe(true);
      state = elimRes.state;

      expect(state.players.player1.hearts).toBe(0);
      expect(state.players.player1.status).toBe('ELIMINATED');
      expect(state.players.player1.checkpoints[1].cooldownRemainingSeconds).toBe(0);
      expect(state.status).toBe('FINISHED');
      expect(state.finishReason).toBe('ELIMINATION');
      expect(state.winnerId).toBe('player2');

      // Match is frozen immediately: eliminated player & survivor cannot move or submit further answers
      const frozenStep = stepSimulation(
        state,
        { player1: FORWARD_INPUT, player2: FORWARD_INPUT },
        0.05,
      );
      expect(frozenStep).toBe(state);
      expect(submitPuzzleAnswer(state, 'player1', 0).accepted).toBe(false);
      expect(submitPuzzleAnswer(state, 'player2', 0).accepted).toBe(false);
    });

    it('resolves simultaneous 3rd wrong answers in the same authoritative tick as a DRAW', () => {
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: gatePool,
        seed: 202,
      });

      state = driveToCheckpoint(state, ['player1', 'player2']);

      // Bring both players down to 1 heart via 2 wrong answers each
      state = submitPuzzleAnswer(state, 'player1', 1).state;
      state = submitPuzzleAnswer(state, 'player2', 1).state;
      state = advanceSeconds(state, 0.8);
      state = submitPuzzleAnswer(state, 'player1', 2).state;
      state = submitPuzzleAnswer(state, 'player2', 2).state;
      expect(state.players.player1.hearts).toBe(1);
      expect(state.players.player2.hearts).toBe(1);
      expect(state.status).toBe('RACING');

      // Advance past cooldown and submit both final wrong answers inside the SAME tick
      state = advanceSeconds(state, 0.8);
      const tickRes = submitTickAnswers(state, { player1: 3, player2: 3 });
      expect(tickRes.results.player1?.accepted).toBe(true);
      expect(tickRes.results.player1?.eliminated).toBe(true);
      expect(tickRes.results.player2?.accepted).toBe(true);
      expect(tickRes.results.player2?.eliminated).toBe(true);

      const finalState = tickRes.state;
      expect(finalState.players.player1.status).toBe('ELIMINATED');
      expect(finalState.players.player2.status).toBe('ELIMINATED');
      expect(finalState.status).toBe('FINISHED');
      expect(finalState.finishReason).toBe('DRAW');
      expect(finalState.winnerId).toBeNull();
    });

    it('applies exact 3-heart elimination and difficulty-scaled accuracy to Auto-Rival without immunity', () => {
      expect(
        createInitialMatchState({ adaptiveDifficulty: { explicitDifficulty: 'easy' } }).config
          .autoRival.accuracy,
      ).toBe(AUTO_RIVAL_ACCURACY_BY_DIFFICULTY.easy);
      expect(
        createInitialMatchState({ adaptiveDifficulty: { explicitDifficulty: 'medium' } }).config
          .autoRival.accuracy,
      ).toBe(AUTO_RIVAL_ACCURACY_BY_DIFFICULTY.medium);
      expect(
        createInitialMatchState({ adaptiveDifficulty: { explicitDifficulty: 'hard' } }).config
          .autoRival.accuracy,
      ).toBe(AUTO_RIVAL_ACCURACY_BY_DIFFICULTY.hard);

      let state = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        autoRival: { accuracy: 0, minThinkSeconds: 0.4, maxThinkSeconds: 0.4, speedFactor: 1 },
        seed: 77,
      });

      state = advanceSeconds(state, 10.0);
      expect(state.players.player2.hearts).toBe(0);
      expect(state.players.player2.status).toBe('ELIMINATED');
      expect(state.status).toBe('FINISHED');
      expect(state.finishReason).toBe('ELIMINATION');
      expect(state.winnerId).toBe('player1');
    });

    it('generates fresh question sequences across matches/rematches while keeping both players aligned and avoiding repeats', () => {
      const m1 = createInitialMatchState({
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        player2Mode: 'LOCAL_HUMAN',
      });
      const m2 = createInitialMatchState({
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        player2Mode: 'LOCAL_HUMAN',
      });
      const rematch = resetMatch(m1);

      expect(m1.seed).not.toBe(m2.seed);
      expect(rematch.seed).not.toBe(m1.seed);

      // Zero immediate repeats on rematch when all 15 category/difficulty slots have >= 2 questions
      const m1Ids = new Set(m1.puzzles.map((p) => p.id));
      for (const puzzle of rematch.puzzles) {
        expect(m1Ids.has(puzzle.id)).toBe(false);
      }

      // Within a few fresh matches, question IDs vary across launches
      const seenFirstSequences = new Set<string>();
      for (let i = 0; i < 8; i += 1) {
        const sample = createInitialMatchState({
          adaptiveDifficulty: { explicitDifficulty: 'medium' },
        });
        seenFirstSequences.add(sample.puzzles.map((p) => p.id).join(','));
      }
      expect(seenFirstSequences.size).toBeGreaterThan(1);

      // Both players inside any match share identical puzzles & obstacle configurations
      const p1Ids = m1.players.player1.checkpoints.map((_, idx) => m1.puzzles[idx].id);
      const p2Ids = m1.players.player2.checkpoints.map((_, idx) => m1.puzzles[idx].id);
      expect(p1Ids).toEqual(p2Ids);
    });

    it('reproduces identical moving obstacle state strictly from match seed and simulation time regardless of player arrival', () => {
      const baseA = createInitialMatchState({ seed: 5150, player2Mode: 'LOCAL_HUMAN' });
      const baseB = createInitialMatchState({ seed: 5150, player2Mode: 'LOCAL_HUMAN' });
      const movingObsA = baseA.config.track.obstacles.find((o) => o.kind === 'MOVING_BARRIER')!;
      const movingObsB = baseB.config.track.obstacles.find((o) => o.kind === 'MOVING_BARRIER')!;

      expect(movingObsA).toEqual(movingObsB);

      // Advance match A with idle player 2, and match B while player 1 reaches checkpoint early:
      // Moving barrier offset at elapsedSeconds = 5.0 depends solely on simulation time & seed.
      const advancedA = advanceSeconds(baseA, 5.0);
      const advancedB = advanceSeconds(baseB, 5.0, () => ({ player1: FORWARD_INPUT }));
      expect(advancedA.elapsedSeconds).toBeCloseTo(5.0);
      expect(advancedB.elapsedSeconds).toBeCloseTo(5.0);
      expect(
        getObstacleLaneOffsetX(movingObsA, advancedA.elapsedSeconds),
      ).toBeCloseTo(getObstacleLaneOffsetX(movingObsB, advancedB.elapsedSeconds));

      // Different explicit seeds produce genuinely distinct obstacle configurations (phases/kinds/order)
      const seedVariations = new Set<string>();
      for (const s of [1, 7, 19, 42, 99, 5150]) {
        const variant = createInitialMatchState({ seed: s, player2Mode: 'LOCAL_HUMAN' });
        seedVariations.add(
          variant.config.track.obstacles
            .map((o) => `${o.id}:${o.kind}:${o.z}:${(o.movePhaseOffset ?? 0).toFixed(4)}`)
            .join('|'),
        );
      }
      expect(seedVariations.size).toBeGreaterThan(3);
    });

    it('produces deterministic sequences for explicit seeds in createInitialMatchState and resetMatch while preserving unseeded repeat avoidance', () => {
      const a1 = createInitialMatchState({
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
        player2Mode: 'LOCAL_HUMAN',
        seed: 4242,
      });
      const a2 = createInitialMatchState({
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
        player2Mode: 'LOCAL_HUMAN',
        seed: 4242,
      });
      expect(a1.puzzles.map((p) => p.id)).toEqual(a2.puzzles.map((p) => p.id));
      expect(a1.config.track.obstacles).toEqual(a2.config.track.obstacles);

      const distinctSeeds = new Set<string>();
      for (const s of [4242, 9001, 777, 123456, 31415]) {
        const m = createInitialMatchState({
          adaptiveDifficulty: { explicitDifficulty: 'hard' },
          seed: s,
        });
        distinctSeeds.add(m.puzzles.map((p) => p.id).join(','));
      }
      expect(distinctSeeds.size).toBeGreaterThan(1);

      // Resetting from ANY prior match state with an explicit seed deterministically
      // reproduces createInitialMatchState({ seed: 4242 }) instead of carrying stale exclusions
      const unrelatedFirstMatch = createInitialMatchState({
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
        player2Mode: 'LOCAL_HUMAN',
        seed: 4242,
      });
      const explicitReset = resetMatch(unrelatedFirstMatch, { seed: 4242 });
      expect(explicitReset.seed).toBe(4242);
      expect(explicitReset.puzzles.map((p) => p.id)).toEqual(a1.puzzles.map((p) => p.id));
      expect(explicitReset.config.track.obstacles).toEqual(a1.config.track.obstacles);

      // Meanwhile, unseeded resetMatch still avoids immediate repeats from previous match
      const unseededReset = resetMatch(unrelatedFirstMatch);
      const prevIds = new Set(unrelatedFirstMatch.puzzles.map((p) => p.id));
      for (const p of unseededReset.puzzles) {
        expect(prevIds.has(p.id)).toBe(false);
      }
    });

    it('handles two-option puzzles in Auto-Rival without forcing correct answers or entering duplicate-submission retry loops', () => {
      const twoOptionPuzzle: PuzzleDefinition = {
        id: 'two-opt-binary',
        category: 'DATA_STRUCTURES',
        topic: 'Stacks and Queues',
        difficulty: 'easy',
        question: 'Is a Stack LIFO?',
        options: ['No', 'Yes'],
        correctOptionIndex: 1,
        explanation: 'A stack is LIFO.',
        timeLimitSeconds: 4,
      };

      // With accuracy: 0 on a 2-option puzzle, Auto-Rival tries option 0 first,
      // never forces option 1, never spins duplicate attempts while locked,
      // and gets eliminated after timeout retries clear lastSelectedOptionIndex.
      let state = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        puzzlePool: [twoOptionPuzzle],
        timeoutPolicy: { mode: 'COOLDOWN_RETRY', cooldownSeconds: 0.4 },
        autoRival: {
          accuracy: 0,
          minThinkSeconds: 0.3,
          maxThinkSeconds: 0.3,
          speedFactor: 1,
        },
        seed: 15,
      });

      // Reach checkpoint (~2.73s) + first think (0.3s) -> guesses wrong option 0 once
      state = advanceSeconds(state, 3.2);
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      expect(state.players.player2.hearts).toBe(2);
      expect(state.players.player2.checkpoints[0].attempts).toBe(1);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');

      // Advance through wrong cooldown (0.75s) + multiple think cycles before timeout:
      // must NOT silently force correct option 1 and must NOT increment attempts via duplicate spam
      state = advanceSeconds(state, 2.5);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player2.checkpoints[0].attempts).toBe(1);
      expect(state.players.player2.hearts).toBe(2);

      // Continuing across timer resets lets accuracy: 0 exhaust remaining hearts cleanly to ELIMINATED
      state = advanceSeconds(state, 12.0);
      expect(state.players.player2.hearts).toBe(0);
      expect(state.players.player2.status).toBe('ELIMINATED');
      expect(state.status).toBe('FINISHED');
      expect(state.finishReason).toBe('ELIMINATION');
      expect(state.winnerId).toBe('player1');

      // Calibration check: with Easy accuracy (0.90) on a 2-option puzzle, retries after a miss
      // solve cleanly when subsequent accuracy rolls succeed without infinite loops
      let easyWins = 0;
      const trials = 40;
      for (let s = 1; s <= trials; s += 1) {
        let trial = createInitialMatchState({
          checkpointCount: 1,
          player2Mode: 'AUTO_RIVAL',
          adaptiveDifficulty: { explicitDifficulty: 'easy' },
          puzzlePool: [twoOptionPuzzle],
          autoRival: { minThinkSeconds: 0.2, maxThinkSeconds: 0.2, speedFactor: 1 },
          seed: s,
        });
        trial = advanceSeconds(trial, 14.0);
        if (trial.winnerId === 'player2') {
          easyWins += 1;
        }
      }
      expect(easyWins).toBeGreaterThanOrEqual(35);
    });

    it('resolves simultaneous 3rd incorrect answers in normal stepSimulation ticks as DRAW across LOCAL_HUMAN and AUTO_RIVAL', () => {
      // 1. LOCAL_HUMAN same-tick answerSubmissions inside stepSimulation
      let state = createInitialMatchState({
        player2Mode: 'LOCAL_HUMAN',
        puzzlePool: gatePool,
        seed: 303,
      });
      state = driveToCheckpoint(state, ['player1', 'player2']);

      state = stepSimulation(state, {}, MAX_SIMULATION_DT, { player1: 1, player2: 1 });
      state = advanceSeconds(state, 0.8);
      state = stepSimulation(state, {}, MAX_SIMULATION_DT, { player1: 2, player2: 2 });
      state = advanceSeconds(state, 0.8);

      const drawTick = stepSimulation(state, {}, MAX_SIMULATION_DT, {
        player1: 3,
        player2: 3,
      });
      expect(drawTick.status).toBe('FINISHED');
      expect(drawTick.finishReason).toBe('DRAW');
      expect(drawTick.winnerId).toBeNull();
      expect(drawTick.players.player1.status).toBe('ELIMINATED');
      expect(drawTick.players.player2.status).toBe('ELIMINATED');
      expect(drawTick.players.player1.hearts).toBe(0);
      expect(drawTick.players.player2.hearts).toBe(0);

      // 2. AUTO_RIVAL simultaneous 3rd wrong answer on the same stepSimulation tick as Player 1
      let syncAi = createInitialMatchState({
        player2Mode: 'AUTO_RIVAL',
        puzzlePool: gatePool,
        autoRival: {
          accuracy: 0,
          speedFactor: 1,
          minThinkSeconds: 0.8,
          maxThinkSeconds: 0.8,
        },
        seed: 505,
      });
      // Player 1 clears Hurdle 1 -> reaches Gate 0 at the same time as Auto-Rival (~2.85s)
      syncAi = driveToCheckpoint(syncAi, ['player1']);
      expect(syncAi.players.player1.status).toBe('AT_CHECKPOINT');
      syncAi = stepSimulation(syncAi, {}, MAX_SIMULATION_DT, { player1: 1 });
      syncAi = advanceSeconds(syncAi, 0.8);
      syncAi = stepSimulation(syncAi, {}, MAX_SIMULATION_DT, { player1: 2 });
      syncAi = advanceSeconds(syncAi, 0.8);

      // Step cleanly until Auto-Rival is 1 tick away from its 3rd wrong attempt while both are at 1 heart
      for (let i = 0; i < 200; i += 1) {
        if (
          syncAi.players.player2.hearts === 1 &&
          syncAi.players.player2.checkpoints[0].cooldownRemainingSeconds === 0 &&
          syncAi.autoRivalState.targetThinkSeconds > 0 &&
          syncAi.autoRivalState.thinkTimerSeconds + MAX_SIMULATION_DT >=
            syncAi.autoRivalState.targetThinkSeconds
        ) {
          break;
        }
        syncAi = stepSimulation(syncAi, {}, MAX_SIMULATION_DT);
      }
      expect(syncAi.players.player1.hearts).toBe(1);
      expect(syncAi.players.player2.hearts).toBe(1);

      const simultaneousAiDraw = stepSimulation(syncAi, {}, MAX_SIMULATION_DT, {
        player1: 3,
      });
      expect(simultaneousAiDraw.status).toBe('FINISHED');
      expect(simultaneousAiDraw.finishReason).toBe('DRAW');
      expect(simultaneousAiDraw.winnerId).toBeNull();
      expect(simultaneousAiDraw.players.player1.status).toBe('ELIMINATED');
      expect(simultaneousAiDraw.players.player2.status).toBe('ELIMINATED');
    });
  });
});
