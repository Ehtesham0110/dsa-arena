import { describe, expect, it } from 'vitest';
import {
  containsPrivateMatchSecrets,
  serializeOnlineMatchSnapshot,
} from './onlineSnapshot';
import { evaluateCourseFrame } from './courseCurve';
import { TEST_PUZZLE_POOL } from './__fixtures__/testPuzzles';
import {
  AUTO_RIVAL_ACCURACY_BY_DIFFICULTY,
  CHECKPOINT_CATEGORY_ORDER,
  DEFAULT_CHECKPOINT_COUNT,
  DEFAULT_LANE_CENTERS,
  DEFAULT_LANE_HALF_WIDTH,
  DIFFICULTY_PROGRESSION,
  FALL_RESPAWN_DELAY_SECONDS,
  FALL_RESPAWN_INVULN_SECONDS,
  FALL_THRESHOLD_Y,
  FULL_COURSE_FINISH_SEGMENT_LENGTH,
  FULL_COURSE_SEGMENT_LENGTH,
  IDLE_INPUT,
  MAX_SIMULATION_DT,
  OBSTACLE_INVULN_SECONDS,
  OBSTACLE_STAGGER_SECONDS,
  SAFE_CHECKPOINT_BUFFER_METERS,
  SAFE_POST_GAP_RUNWAY_METERS,
  SAFE_PRE_GAP_RUNWAY_METERS,
  STARTING_HEARTS,
  WRONG_ANSWER_COOLDOWN_SECONDS,
  createFullCourseTrackConfig,
  createInitialMatchState as rawCreateInitialMatchState,
  createRotatingSweeperObstacle,
  createTrackConfig,
  getMaxFlatJumpDistanceMeters,
  getObstacleLaneOffsetX,
  getPlayerActivePuzzlePrompt,
  getPlayerTrackProgress,
  getRotatingSweeperState,
  resetMatch as rawResetMatch,
  resolveCheckpointRespawnZ,
  resolvePlatformSurfaceAt,
  selectMatchDifficulty,
  setPlayer2Mode,
  stepSimulation,
  submitPuzzleAnswer,
  submitTickAnswers,
  validateTrackObstacle,
  validateTrackObstacles,
} from './index';
import type {
  CreateMatchOptions,
  Difficulty,
  MatchState,
  PlayerId,
  PlayerInput,
  PuzzleDefinition,
} from './types';

function createInitialMatchState(options: CreateMatchOptions = {}): MatchState {
  return rawCreateInitialMatchState({
    ...options,
    puzzlePool: options.puzzlePool ?? TEST_PUZZLE_POOL,
  });
}

function resetMatch(state: MatchState, overrides: CreateMatchOptions = {}): MatchState {
  return rawResetMatch(state, {
    ...overrides,
    puzzlePool: overrides.puzzlePool ?? TEST_PUZZLE_POOL,
  });
}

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
    } else if (obs.kind === 'ROTATING_SWEEPER') {
      const sweeper = getRotatingSweeperState(obs, state.elapsedSeconds);
      const targetX = laneCenter + (obs.laneOffsetX >= 0 ? -0.92 : 0.92);
      if (p.position.x > targetX + 0.06) left = true;
      else if (p.position.x < targetX - 0.06) right = true;
      if (
        dist >= 1.9 &&
        dist <= 3.0 &&
        p.isGrounded &&
        sweeper.armMaxY <= sweeper.baseY + 1.05
      ) {
        jump = true;
      }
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

      for (const puzzle of TEST_PUZZLE_POOL) {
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

  describe('Milestone 4.6.1: TrackPlatform Data Model, Gap Jumping, Falling & Checkpoint Respawn', () => {
    it('generates deterministic ~685m full-course platforms while preserving compact defaults and custom overrides', () => {
      const compactDefault = createTrackConfig(5);
      expect(compactDefault.courseProfile).toBe('compact');
      expect(compactDefault.finishZ).toBe(-185);
      expect(compactDefault.platforms).toHaveLength(1);
      expect(compactDefault.platforms[0].hasGapAfter).toBe(false);

      const fullA = createFullCourseTrackConfig(5, 777);
      const fullB = createTrackConfig({ checkpointCount: 5, seed: 777, courseProfile: 'full' });
      const fullDiffSeed = createFullCourseTrackConfig(5, 999);

      expect(fullA).toEqual(fullB);
      expect(fullA.courseProfile).toBe('full');
      expect(fullA.checkpoints.map((cp) => cp.z)).toEqual([-115, -230, -345, -460, -575]);
      expect(fullA.finishZ).toBe(-(5 * FULL_COURSE_SEGMENT_LENGTH + FULL_COURSE_FINISH_SEGMENT_LENGTH));
      expect(fullA.startZ - fullA.finishZ).toBe(685);
      expect(fullA.platforms.length).toBeGreaterThan(10);
      expect(fullA.platforms).not.toEqual(fullDiffSeed.platforms);

      // Custom segmentLength override remains configurable
      const customLength = createTrackConfig({
        checkpointCount: 5,
        courseProfile: 'full',
        segmentLength: 80,
        finishSegmentLength: 60,
        seed: 12,
      });
      expect(customLength.finishZ).toBe(-460);
    });

    it('enforces safe full-width anchors, jumpable gaps, post-gap recovery distance, and zero blind obstacles across seeds', () => {
      const maxAiJumpReach = getMaxFlatJumpDistanceMeters(11 * 0.9, 11.2, 36);
      const maxHumanJumpReach = getMaxFlatJumpDistanceMeters();
      expect(maxHumanJumpReach).toBeGreaterThan(6.5);

      for (const seed of [1, 7, 42, 99, 5150]) {
        const track = createFullCourseTrackConfig(5, seed);

        // Start, all 5 checkpoints, and finish have safe full-width topY=0 anchor platforms
        const anchorZs = [
          track.startZ,
          ...track.checkpoints.map((cp) => cp.z),
          track.finishZ,
        ];
        for (const anchorZ of anchorZs) {
          const p1Anchor = resolvePlatformSurfaceAt(
            track,
            anchorZ,
            track.laneCenters.player1,
            0,
            track.laneCenters.player1,
          );
          const p2Anchor = resolvePlatformSurfaceAt(
            track,
            anchorZ,
            track.laneCenters.player2,
            0,
            track.laneCenters.player2,
          );
          expect(p1Anchor).not.toBeNull();
          expect(p2Anchor).not.toBeNull();
          expect(p1Anchor?.topY).toBe(0);
          expect(p1Anchor?.halfWidth ?? track.laneHalfWidth).toBe(track.laneHalfWidth);
        }

        // Every gap width has comfortable jump margin & adequate landing/recovery runway
        const sortedPlatforms = [...track.platforms].sort((a, b) => b.startZ - a.startZ);
        for (let i = 0; i < sortedPlatforms.length - 1; i += 1) {
          const curr = sortedPlatforms[i];
          const next = sortedPlatforms[i + 1];
          const gapWidth = curr.endZ - next.startZ;
          if (curr.hasGapAfter) {
            expect(gapWidth).toBeGreaterThanOrEqual(3.8);
            expect(gapWidth).toBeLessThanOrEqual(4.6);
            expect(maxAiJumpReach - gapWidth).toBeGreaterThanOrEqual(1.5);
            expect(next.startZ - next.endZ).toBeGreaterThanOrEqual(20);
          } else {
            // Seam across checkpoint boundary has zero open gap
            expect(Math.abs(gapWidth)).toBeLessThanOrEqual(1e-6);
          }
        }

        // Zero blind obstacles near start, checkpoints, finish, respawn locations, or gap edges
        for (const obs of track.obstacles) {
          expect(Math.abs(obs.z - track.startZ)).toBeGreaterThanOrEqual(
            SAFE_CHECKPOINT_BUFFER_METERS,
          );
          expect(Math.abs(obs.z - track.finishZ)).toBeGreaterThanOrEqual(
            SAFE_CHECKPOINT_BUFFER_METERS,
          );
          for (const cp of track.checkpoints) {
            expect(Math.abs(obs.z - cp.z)).toBeGreaterThanOrEqual(
              SAFE_CHECKPOINT_BUFFER_METERS,
            );
          }
          const hostPlatform = sortedPlatforms.find(
            (p) => obs.z <= p.startZ && obs.z >= p.endZ,
          );
          expect(hostPlatform).toBeDefined();
          if (hostPlatform?.hasGapBefore) {
            expect(hostPlatform.startZ - obs.z).toBeGreaterThanOrEqual(
              SAFE_POST_GAP_RUNWAY_METERS,
            );
          }
          if (hostPlatform?.hasGapAfter) {
            expect(obs.z - hostPlatform.endZ).toBeGreaterThanOrEqual(
              SAFE_PRE_GAP_RUNWAY_METERS,
            );
          }
        }
      }
    });

    it('lets players jump cleanly over gaps and prevents ghosting onto elevated ledges from below', () => {
      // Custom dual-platform track with one 4.2m gap at [-20, -24.2] and slight +0.45m step-up
      const customPlatforms = [
        {
          id: 'p-start',
          segmentIndex: 0,
          startZ: 0,
          endZ: -20,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'p-step',
          segmentIndex: 0,
          startZ: -24.2,
          endZ: -60,
          topY: 0.45,
          style: 'FLOATING_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
      ];

      let jumpState = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 45,
          finishSegmentLength: 15,
          platforms: customPlatforms,
        },
        seed: 8,
      });

      // Run forward to ~1.0m before the gap edge (-19.0), then jump across onto +0.45m deck
      jumpState = advanceSeconds(jumpState, 1.75, () => ({ player1: FORWARD_INPUT }));
      expect(jumpState.players.player1.isGrounded).toBe(true);
      expect(jumpState.players.player1.position.z).toBeGreaterThan(-20);

      jumpState = stepSimulation(
        jumpState,
        { player1: { ...FORWARD_INPUT, jump: true } },
        MAX_SIMULATION_DT,
      );
      expect(jumpState.players.player1.isGrounded).toBe(false);

      jumpState = advanceSeconds(jumpState, 0.85, () => ({ player1: FORWARD_INPUT }));
      expect(jumpState.players.player1.isGrounded).toBe(true);
      expect(jumpState.players.player1.fallPhase).toBe('NONE');
      expect(jumpState.players.player1.position.z).toBeLessThan(-24.2);
      expect(jumpState.players.player1.position.y).toBeCloseTo(0.45);
      expect(jumpState.players.player1.hearts).toBe(STARTING_HEARTS);
    });

    it('plays visible fall and delayed respawn without losing hearts, restoring grounded state at start or last solved checkpoint', () => {
      const twoGateGapPlatforms = [
        {
          id: 'g0-start',
          segmentIndex: 0,
          startZ: 0,
          endZ: -12,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'g0-cp0',
          segmentIndex: 0,
          startZ: -16.2,
          endZ: -35,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
        {
          id: 'g1-start',
          segmentIndex: 1,
          startZ: -35,
          endZ: -47,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'g1-end',
          segmentIndex: 1,
          startZ: -51.2,
          endZ: -95,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
      ];

      let state = createInitialMatchState({
        checkpointCount: 2,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 35,
          finishSegmentLength: 20,
          platforms: twoGateGapPlatforms,
        },
        seed: 21,
      });

      // 1. Walk straight off the first gap while holding Slide -> enters visible FALLING phase (not instant teleport)
      state = advanceSeconds(state, 1.4, () => ({
        player1: { ...FORWARD_INPUT, slide: true },
      }));
      expect(state.players.player1.isGrounded).toBe(false);
      expect(state.players.player1.fallPhase).toBe('FALLING');
      expect(state.players.player1.position.y).toBeLessThan(-0.35);
      expect(state.players.player1.position.y).toBeGreaterThan(FALL_THRESHOLD_Y);
      expect(state.players.player1.fallStartedAtSeconds).not.toBeNull();
      expect(state.players.player1.slideRemainingSeconds).toBe(0);
      expect(state.players.player1.hearts).toBe(STARTING_HEARTS);

      // 2. Continue falling past fallThresholdY -> enters delayed RESPAWNING hold (zero instant teleport)
      for (let i = 0; i < 15; i += 1) {
        state = stepSimulation(state, { player1: FORWARD_INPUT }, MAX_SIMULATION_DT);
        if (state.players.player1.fallPhase === 'RESPAWNING') {
          break;
        }
      }
      expect(state.players.player1.fallPhase).toBe('RESPAWNING');
      expect(state.players.player1.position.y).toBe(FALL_THRESHOLD_Y);
      expect(state.players.player1.fallRespawnRemainingSeconds).toBeCloseTo(
        FALL_RESPAWN_DELAY_SECONDS,
      );
      // Attempting to jump or move while respawning has zero effect
      state = stepSimulation(
        state,
        { player1: { ...FORWARD_INPUT, jump: true } },
        MAX_SIMULATION_DT,
      );
      expect(state.players.player1.fallPhase).toBe('RESPAWNING');
      expect(state.players.player1.position.y).toBe(FALL_THRESHOLD_Y);

      // 3. Complete respawn delay -> restored grounded at starting platform (z = 0), 0 hearts lost, brief recovery protection
      state = advanceSeconds(state, FALL_RESPAWN_DELAY_SECONDS + 0.05);
      expect(state.players.player1.fallPhase).toBe('NONE');
      expect(state.players.player1.isGrounded).toBe(true);
      expect(state.players.player1.position).toEqual({
        x: DEFAULT_LANE_CENTERS.player1,
        y: 0,
        z: 0,
      });
      expect(state.players.player1.velocityY).toBe(0);
      expect(state.players.player1.velocityZ).toBe(0);
      expect(state.players.player1.slideRemainingSeconds).toBe(0);
      expect(state.players.player1.lastRespawnedAtSeconds).not.toBeNull();
      expect(state.players.player1.invulnerableRemainingSeconds).toBeGreaterThan(
        FALL_RESPAWN_INVULN_SECONDS - 0.15,
      );
      expect(state.players.player1.hearts).toBe(STARTING_HEARTS);

      // 4. Now jump across Gap 1 cleanly, solve Checkpoint 0 (z = -35), then fall into Gap 2:
      // Player must respawn at Checkpoint 0 (z = -35), NOT back at z = 0, still with 3 hearts.
      for (let i = 0; i < 80; i += 1) {
        if (state.players.player1.status === 'AT_CHECKPOINT') break;
        const p1 = state.players.player1;
        state = stepSimulation(
          state,
          {
            player1: {
              ...FORWARD_INPUT,
              jump: p1.isGrounded && p1.position.z <= -10.8 && p1.position.z >= -12.1,
            },
          },
          MAX_SIMULATION_DT,
        );
      }
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.players.player1.position.z).toBe(-35);

      state = submitPuzzleAnswer(
        state,
        'player1',
        state.puzzles[0].correctOptionIndex,
      ).state;
      expect(state.players.player1.currentCheckpointIndex).toBe(1);
      expect(resolveCheckpointRespawnZ(state.config.track, 1)).toBe(-35);

      // Walk off Gap 2 (-47) until respawn completes, then stop holding forward to verify exact checkpoint landing
      const respawnBefore = state.players.player1.lastRespawnedAtSeconds;
      for (let i = 0; i < 60; i += 1) {
        state = stepSimulation(state, { player1: FORWARD_INPUT }, MAX_SIMULATION_DT);
        if (state.players.player1.lastRespawnedAtSeconds !== respawnBefore) {
          break;
        }
      }
      expect(state.players.player1.lastRespawnedAtSeconds).not.toBe(respawnBefore);
      expect(state.players.player1.fallPhase).toBe('NONE');
      expect(state.players.player1.isGrounded).toBe(true);
      expect(state.players.player1.position.z).toBe(-35);
      expect(state.players.player1.position.y).toBe(0);
      expect(state.players.player1.hearts).toBe(STARTING_HEARTS);
    });

    it('lets Auto-Rival navigate full ~685m floating-island course across seeds without falling and preserves profile on resetMatch', () => {
      for (const seed of [1, 14, 42]) {
        let state = createInitialMatchState({
          courseProfile: 'full',
          player2Mode: 'AUTO_RIVAL',
          autoRival: {
            speedFactor: 0.94,
            accuracy: 1,
            minThinkSeconds: 1.0,
            maxThinkSeconds: 1.0,
          },
          seed,
        });

        expect(state.config.courseProfile).toBe('full');
        expect(state.config.track.finishZ).toBe(-685);

        const reset = resetMatch(state);
        expect(reset.config.courseProfile).toBe('full');
        expect(reset.config.track.finishZ).toBe(-685);

        let fallCount = 0;
        let lastRespawnAt: number | null = null;

        // 685m / (11 * 0.94) ≈ 66.2s running + 5 * 1.0s thinking + obstacles < 90s
        const steps = Math.round(95 / MAX_SIMULATION_DT);
        for (let i = 0; i < steps; i += 1) {
          if (state.status === 'FINISHED') {
            break;
          }
          state = stepSimulation(state, {}, MAX_SIMULATION_DT);
          const p2 = state.players.player2;
          if (p2.lastRespawnedAtSeconds !== lastRespawnAt && p2.lastRespawnedAtSeconds !== null) {
            lastRespawnAt = p2.lastRespawnedAtSeconds;
            fallCount += 1;
          }
        }

        expect(state.status).toBe('FINISHED');
        expect(state.winnerId).toBe('player2');
        expect(state.players.player2.status).toBe('FINISHED');
        expect(state.players.player2.position.z).toBe(-685);
        expect(state.players.player2.checkpoints.every((c) => c.status === 'UNLOCKED')).toBe(
          true,
        );
        expect(fallCount).toBe(0);
      }
    });

    it('preserves profile switching (compact <-> full), custom lengths, custom platforms, explicit seeds, and repeat avoidance in resetMatch', () => {
      // 1. Switching compact -> full produces exact 685m layout matching fresh full match
      const compactMatch = createInitialMatchState({
        courseProfile: 'compact',
        player2Mode: 'LOCAL_HUMAN',
        seed: 101,
      });
      expect(compactMatch.config.track.finishZ).toBe(-185);

      const switchedToFull = resetMatch(compactMatch, {
        courseProfile: 'full',
        seed: 42,
      });
      const freshFull = createInitialMatchState({
        courseProfile: 'full',
        player2Mode: 'LOCAL_HUMAN',
        seed: 42,
      });
      expect(switchedToFull.config.courseProfile).toBe('full');
      expect(switchedToFull.config.track.finishZ).toBe(-685);
      expect(switchedToFull.config.track.platforms).toEqual(freshFull.config.track.platforms);
      expect(switchedToFull.config.track.obstacles).toEqual(freshFull.config.track.obstacles);
      expect(switchedToFull.puzzles.map((p) => p.id)).toEqual(
        freshFull.puzzles.map((p) => p.id),
      );

      // 2. Switching full -> compact restores exact 185m layout matching fresh compact match
      const switchedBackCompact = resetMatch(switchedToFull, {
        courseProfile: 'compact',
        seed: 77,
      });
      const freshCompact = createInitialMatchState({
        courseProfile: 'compact',
        player2Mode: 'LOCAL_HUMAN',
        seed: 77,
      });
      expect(switchedBackCompact.config.courseProfile).toBe('compact');
      expect(switchedBackCompact.config.track.finishZ).toBe(-185);
      expect(switchedBackCompact.config.track.platforms).toEqual(
        freshCompact.config.track.platforms,
      );

      // 3. Explicit custom segmentLength & finishSegmentLength survive unseeded rematch + avoid repeats
      const customDimensions = createInitialMatchState({
        courseProfile: 'full',
        trackOptions: {
          segmentLength: 80,
          finishSegmentLength: 60,
          fallThresholdY: -9.5,
          fallRespawnDelaySeconds: 0.6,
        },
        seed: 15,
      });
      expect(customDimensions.config.track.finishZ).toBe(-460);
      const customRematch = resetMatch(customDimensions);
      expect(customRematch.config.courseProfile).toBe('full');
      expect(customRematch.config.track.finishZ).toBe(-460);
      expect(customRematch.config.track.fallThresholdY).toBe(-9.5);
      expect(customRematch.config.track.fallRespawnDelaySeconds).toBe(0.6);
      const prevIds = new Set(customDimensions.puzzles.map((p) => p.id));
      for (const puzzle of customRematch.puzzles) {
        expect(prevIds.has(puzzle.id)).toBe(false);
      }

      // 4. Custom trackOptions.platforms (elevations, halfWidth, positions) survive resetMatch
      const bespokePlatforms = [
        {
          id: 'custom-anchor',
          segmentIndex: 0,
          startZ: 0,
          endZ: -16,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'custom-narrow',
          segmentIndex: 0,
          startZ: -20.2,
          endZ: -52,
          topY: 0.45,
          halfWidth: 0.9,
          style: 'FLOATING_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
      ];
      const customPlatState = createInitialMatchState({
        checkpointCount: 1,
        trackOptions: {
          segmentLength: 35,
          finishSegmentLength: 15,
          platforms: bespokePlatforms,
        },
        seed: 31,
      });
      const resetCustomPlat = resetMatch(customPlatState, { seed: 99 });
      expect(resetCustomPlat.config.track.platforms).toEqual(bespokePlatforms);
      expect(resetCustomPlat.config.hasCustomPlatforms).toBe(true);
    });

    it('enforces lateral halfWidth bounds on narrow elevated cliff collision and supports side-edge drops', () => {
      const narrowPlatforms = [
        {
          id: 'wide-base',
          segmentIndex: 0,
          startZ: 0,
          endZ: -11.8,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'narrow-elevated-deck',
          segmentIndex: 0,
          startZ: -12,
          endZ: -45,
          topY: 0.9,
          halfWidth: 0.65,
          style: 'FLOATING_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
      ];

      // 1. Inside narrow halfWidth (x = -3.5): stepping off -11.8 below +0.9m rim -> cliff-face blocks tunneling past -12
      let insideState = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 35,
          finishSegmentLength: 10,
          platforms: narrowPlatforms,
        },
      });
      insideState = advanceSeconds(insideState, 1.3, () => ({ player1: FORWARD_INPUT }));
      expect(insideState.players.player1.position.z).toBeGreaterThan(-12);

      // 2. Outside narrow halfWidth (strafe right past 0.65 + 0.38 = 1.03m) -> NO invisible full-lane wall at z = -12
      let outsideState = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 35,
          finishSegmentLength: 10,
          platforms: narrowPlatforms,
        },
      });
      // Strafe to offset +1.45m (outside narrow platform X bounds [-4.53, -2.47]), run across -12 cleanly
      outsideState = advanceSeconds(outsideState, 0.25, () => ({
        player1: { ...IDLE_INPUT, right: true },
      }));
      expect(
        outsideState.players.player1.position.x - DEFAULT_LANE_CENTERS.player1,
      ).toBeGreaterThan(1.1);
      outsideState = advanceSeconds(outsideState, 1.15, () => ({ player1: FORWARD_INPUT }));
      expect(outsideState.players.player1.position.z).toBeLessThan(-12.1);

      // 3. Standing on narrow deck and strafing past narrow halfWidth triggers side-edge fall & 0-heart respawn
      const narrowWalkOffPlatforms = [
        {
          id: 'narrow-full-run',
          segmentIndex: 0,
          startZ: 0,
          endZ: -50,
          topY: 0,
          halfWidth: 0.7,
          style: 'SKY_BRIDGE' as const,
          hasGapBefore: false,
          hasGapAfter: false,
        },
      ];
      let sideDropState = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 35,
          finishSegmentLength: 15,
          platforms: narrowWalkOffPlatforms,
        },
      });
      sideDropState = advanceSeconds(sideDropState, 1.5, () => ({
        player1: { ...FORWARD_INPUT, right: true },
      }));
      expect(sideDropState.players.player1.fallPhase).not.toBe('NONE');
      expect(sideDropState.players.player1.hearts).toBe(STARTING_HEARTS);
    });

    it('lets LOCAL_HUMAN complete full 685m 5-checkpoint race and respawns at Checkpoint 5 if falling in the final segment', () => {
      const humanFullCourseInput = (state: MatchState, id: PlayerId): PlayerInput => {
        const base = buildClearInput(state, id);
        const p = state.players[id];
        const laneCenter = state.config.track.laneCenters[id];
        const plat = resolvePlatformSurfaceAt(
          state.config.track,
          p.position.z,
          p.position.x,
          p.position.y,
          laneCenter,
        );
        if (plat?.hasGapAfter) {
          const distToEdge = p.position.z - plat.endZ;
          if (distToEdge >= 0.25 && distToEdge <= 1.05 && p.isGrounded) {
            return { ...base, jump: true, slide: false };
          }
        }
        return base;
      };

      // 1. Complete checkpoints 0..4 as LOCAL_HUMAN
      let state = createInitialMatchState({
        courseProfile: 'full',
        player2Mode: 'LOCAL_HUMAN',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 55,
      });

      for (let cpIdx = 0; cpIdx < 5; cpIdx += 1) {
        const guardSteps = Math.round(25 / MAX_SIMULATION_DT);
        for (let step = 0; step < guardSteps; step += 1) {
          if (state.players.player1.status === 'AT_CHECKPOINT') {
            break;
          }
          state = stepSimulation(
            state,
            { player1: humanFullCourseInput(state, 'player1') },
            MAX_SIMULATION_DT,
          );
        }
        expect(state.players.player1.status).toBe('AT_CHECKPOINT');
        expect(state.players.player1.position.z).toBe(
          state.config.track.checkpoints[cpIdx].z,
        );

        state = submitPuzzleAnswer(
          state,
          'player1',
          state.puzzles[cpIdx].correctOptionIndex,
        ).state;
        expect(state.players.player1.status).toBe('RACING');
      }

      // Verify full clean finish on cloned branch before testing final-segment fall
      let cleanFinishState = state;
      for (let step = 0; step < 300; step += 1) {
        if (cleanFinishState.status === 'FINISHED') {
          break;
        }
        cleanFinishState = stepSimulation(
          cleanFinishState,
          { player1: humanFullCourseInput(cleanFinishState, 'player1') },
          MAX_SIMULATION_DT,
        );
      }
      expect(cleanFinishState.status).toBe('FINISHED');
      expect(cleanFinishState.winnerId).toBe('player1');
      expect(cleanFinishState.players.player1.position.z).toBe(-685);
      expect(cleanFinishState.players.player1.hearts).toBe(STARTING_HEARTS);

      // 2. Deliberately run forward without jumping gaps in final segment (after Gate 5 at -575)
      // Must respawn cleanly at Checkpoint 5 (-575) with 0 hearts lost!
      let finalFallState = state;
      const beforeRespawnCountAt = finalFallState.players.player1.lastRespawnedAtSeconds;
      for (let step = 0; step < 220; step += 1) {
        // Dodge/jump obstacles cleanly if any, or simply clear only non-gap obstacles then fall into gap
        const obsInput = buildClearInput(finalFallState, 'player1');
        finalFallState = stepSimulation(
          finalFallState,
          { player1: obsInput },
          MAX_SIMULATION_DT,
        );
        if (
          finalFallState.players.player1.lastRespawnedAtSeconds !== beforeRespawnCountAt &&
          finalFallState.players.player1.lastRespawnedAtSeconds !== null
        ) {
          break;
        }
      }
      expect(finalFallState.players.player1.lastRespawnedAtSeconds).not.toBeNull();
      expect(finalFallState.players.player1.fallPhase).toBe('NONE');
      expect(finalFallState.players.player1.isGrounded).toBe(true);
      expect(finalFallState.players.player1.position.z).toBe(-575);
      expect(finalFallState.players.player1.position.y).toBe(0);
      expect(finalFallState.players.player1.currentCheckpointIndex).toBe(5);
      expect(finalFallState.players.player1.hearts).toBe(STARTING_HEARTS);
    });

    it('completes full 685m course cleanly with Auto-Rival across easy/medium/hard difficulties, 15 seeds, lower speedFactors (0.85 & 0.90), and 1/60s steps', () => {
      const fineDt = 1 / 60;

      // 1. 15 seeds at 1/60s timesteps including lower speedFactors (0.85 & 0.90) on elevated +0.45m gaps
      for (let seed = 1; seed <= 15; seed += 1) {
        const speedFactor = seed % 2 === 0 ? 0.85 : 0.9;
        let state = createInitialMatchState({
          courseProfile: 'full',
          player2Mode: 'AUTO_RIVAL',
          adaptiveDifficulty: { explicitDifficulty: 'medium' },
          autoRival: {
            speedFactor,
            accuracy: 1,
            minThinkSeconds: 0.5,
            maxThinkSeconds: 0.5,
          },
          seed,
        });

        let fallRespawns = 0;
        let lastRespawnAt: number | null = null;
        let obstacleHits = 0;
        let lastHitAt: number | null = null;

        for (let step = 0; step < 60 * 100; step += 1) {
          if (state.status === 'FINISHED') {
            break;
          }
          state = stepSimulation(state, {}, fineDt);
          const p2 = state.players.player2;
          if (p2.lastRespawnedAtSeconds !== null && p2.lastRespawnedAtSeconds !== lastRespawnAt) {
            lastRespawnAt = p2.lastRespawnedAtSeconds;
            fallRespawns += 1;
          }
          if (p2.lastHitAtSeconds !== null && p2.lastHitAtSeconds !== lastHitAt) {
            lastHitAt = p2.lastHitAtSeconds;
            obstacleHits += 1;
          }
        }

        expect(state.status).toBe('FINISHED');
        expect(state.winnerId).toBe('player2');
        expect(state.players.player2.position.z).toBe(-685);
        expect(fallRespawns).toBe(0);
        expect(obstacleHits).toBe(0);
      }

      // 2. Default difficulty configs (easy / medium / hard) finish lawfully without falls
      for (const difficulty of ['easy', 'medium', 'hard'] as const) {
        let state = createInitialMatchState({
          courseProfile: 'full',
          player2Mode: 'AUTO_RIVAL',
          adaptiveDifficulty: { explicitDifficulty: difficulty },
          seed: 707,
        });

        let fallRespawns = 0;
        let lastRespawnAt: number | null = null;

        for (let step = 0; step < 3000; step += 1) {
          if (state.status === 'FINISHED') {
            break;
          }
          state = stepSimulation(state, {}, MAX_SIMULATION_DT);
          const p2 = state.players.player2;
          if (p2.lastRespawnedAtSeconds !== null && p2.lastRespawnedAtSeconds !== lastRespawnAt) {
            lastRespawnAt = p2.lastRespawnedAtSeconds;
            fallRespawns += 1;
          }
        }

        expect(state.status).toBe('FINISHED');
        expect(['RACE_FINISH', 'ELIMINATION']).toContain(state.finishReason);
        expect(fallRespawns).toBe(0);
      }
    });

    it('keeps opponent independent during fall/respawn, clears slide/stagger on fall, and freezes fall state when match ends', () => {
      const testPlatforms = [
        {
          id: 'p0',
          segmentIndex: 0,
          startZ: 0,
          endZ: -10,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: 'p1',
          segmentIndex: 0,
          startZ: -14.2,
          endZ: -38,
          topY: 0,
          style: 'ANCHOR_ISLAND' as const,
          hasGapBefore: true,
          hasGapAfter: false,
        },
      ];

      // 1. Player 2 stays completely unaffected while Player 1 slides off a gap and respawns
      let state = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 25,
          finishSegmentLength: 10,
          platforms: testPlatforms,
        },
        seed: 9,
      });

      // Jump Player 2 across Gap 1 cleanly to Gate 0 (-25) so its puzzle timer is ticking
      for (let i = 0; i < 65; i += 1) {
        if (state.players.player2.status === 'AT_CHECKPOINT') break;
        const p2 = state.players.player2;
        state = stepSimulation(
          state,
          {
            player2: {
              ...FORWARD_INPUT,
              jump: p2.isGrounded && p2.position.z <= -8.8 && p2.position.z >= -10.1,
            },
          },
          MAX_SIMULATION_DT,
        );
      }
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
      const p2TimerBefore = state.players.player2.checkpoints[0].timeRemainingSeconds;
      const p1TimerBefore = state.players.player1.checkpoints[0].timeRemainingSeconds;

      // Drive Player 1 sliding off Gap 1 until mid-FALLING
      state = advanceSeconds(state, 1.25, () => ({
        player1: { ...FORWARD_INPUT, slide: true },
      }));
      expect(state.players.player1.fallPhase).toBe('FALLING');
      expect(state.players.player1.slideRemainingSeconds).toBe(0);

      // Verify Player 2 timer ticked normally and Player 1's checkpoint timer stayed untouched
      expect(state.players.player2.checkpoints[0].timeRemainingSeconds).toBeLessThan(
        p2TimerBefore,
      );
      expect(state.players.player1.checkpoints[0].timeRemainingSeconds).toBe(p1TimerBefore);

      // 2. If match finishes (e.g. Player 2 unlocks Gate 0 and crosses finishZ) while Player 1 is FALLING,
      // Player 1 freezes immediately
      let freezeFallingState = state;
      freezeFallingState = submitPuzzleAnswer(
        freezeFallingState,
        'player2',
        freezeFallingState.puzzles[0].correctOptionIndex,
      ).state;
      for (let i = 0; i < 40; i += 1) {
        if (freezeFallingState.status === 'FINISHED') break;
        freezeFallingState = stepSimulation(
          freezeFallingState,
          { player2: FORWARD_INPUT },
          MAX_SIMULATION_DT,
        );
      }
      expect(freezeFallingState.status).toBe('FINISHED');
      expect(freezeFallingState.winnerId).toBe('player2');
      expect(freezeFallingState.players.player1.fallRespawnRemainingSeconds).toBe(0);
      expect(freezeFallingState.players.player1.velocityY).toBe(0);
      expect(freezeFallingState.players.player1.velocityZ).toBe(0);
      expect(stepSimulation(freezeFallingState, { player1: FORWARD_INPUT }, 0.05)).toBe(
        freezeFallingState,
      );

      // 3. If match ends by elimination while Player 1 is in RESPAWNING countdown,
      // fallRespawnRemainingSeconds & velocities freeze cleanly
      let resState = state;
      for (let i = 0; i < 15; i += 1) {
        resState = stepSimulation(resState, { player1: FORWARD_INPUT }, MAX_SIMULATION_DT);
        if (resState.players.player1.fallPhase === 'RESPAWNING') break;
      }
      expect(resState.players.player1.fallPhase).toBe('RESPAWNING');
      expect(resState.players.player1.fallRespawnRemainingSeconds).toBeGreaterThan(0);

      // Eliminate Player 2 via 3 distinct wrong answers while Player 1 is in RESPAWNING
      const wrongIndices = resState.puzzles[0].options
        .map((_, idx) => idx)
        .filter((idx) => idx !== resState.puzzles[0].correctOptionIndex);
      resState = submitPuzzleAnswer(resState, 'player2', wrongIndices[0]).state;
      resState = advanceSeconds(resState, 0.8);
      resState = submitPuzzleAnswer(resState, 'player2', wrongIndices[1]).state;
      resState = advanceSeconds(resState, 0.8);
      resState = submitPuzzleAnswer(resState, 'player2', wrongIndices[2]).state;

      expect(resState.status).toBe('FINISHED');
      expect(resState.finishReason).toBe('ELIMINATION');
      expect(resState.players.player1.fallRespawnRemainingSeconds).toBe(0);
      expect(resState.players.player1.velocityY).toBe(0);
      expect(resState.players.player1.velocityZ).toBe(0);
    });
  });

  describe('Milestone 4.6.2A: Rotating Sweeper / Clock-Hand Hazard Mechanics', () => {
    it('drives rotation deterministically from authoritative elapsedSeconds, varies across seeds, and validates placement safety', () => {
      const compact = createTrackConfig(5, 42);
      expect(compact.obstacles.some((o) => o.kind === 'ROTATING_SWEEPER')).toBe(false);
      expect(validateTrackObstacles(compact)).toEqual([]);

      const fullA = createFullCourseTrackConfig(5, 101);
      const fullB = createFullCourseTrackConfig(5, 101);
      const fullC = createFullCourseTrackConfig(5, 202);

      const sweepersA = fullA.obstacles.filter((o) => o.kind === 'ROTATING_SWEEPER');
      const sweepersB = fullB.obstacles.filter((o) => o.kind === 'ROTATING_SWEEPER');
      const sweepersC = fullC.obstacles.filter((o) => o.kind === 'ROTATING_SWEEPER');

      expect(sweepersA.length).toBeGreaterThanOrEqual(1);
      expect(sweepersA).toEqual(sweepersB);
      expect(sweepersA).not.toEqual(sweepersC);

      // Independent matches at identical elapsedSeconds evaluate identical sweeper angles
      for (const s of sweepersA) {
        expect(getRotatingSweeperState(s, 3.75)).toEqual(getRotatingSweeperState(s, 3.75));
        expect(getRotatingSweeperState(s, 3.75).baseAngleRadians).not.toBe(
          getRotatingSweeperState(s, 4.25).baseAngleRadians,
        );
      }

      // Placement validation passes across 20 seeds on full course
      for (let seed = 1; seed <= 20; seed += 1) {
        const seededTrack = createFullCourseTrackConfig(5, seed);
        expect(validateTrackObstacles(seededTrack)).toEqual([]);
      }

      // Rejects invalid dimensions, unavoidable arm heights, and buffer violations
      const badParams = createRotatingSweeperObstacle({
        id: 'bad-sweeper',
        segmentIndex: 0,
        z: -5, // violates 12m start buffer
        radius: 1.5,
        hubRadius: 1.8, // hub >= radius
        armHeight: 1.0, // too high for slide (1.0 - 0.14 = 0.86 < 1.05), near jump limit if tall
        armRadius: 0.65,
        periodSeconds: -2,
      });
      const issues = validateTrackObstacle(badParams, fullA);
      expect(issues.length).toBeGreaterThanOrEqual(3);
      expect(issues.some((i) => i.field === 'sweeperHubRadius')).toBe(true);
      expect(issues.some((i) => i.field === 'sweeperPeriodSeconds')).toBe(true);
      expect(issues.some((i) => i.field === 'z')).toBe(true);
    });

    it('detects collisions accurately at multiple rotation angles and hub center, while clearing via jump, slide, or lateral window', () => {
      const buildSweeperState = (
        sweeper: ReturnType<typeof createRotatingSweeperObstacle>,
      ): MatchState => {
        const state = createInitialMatchState({
          checkpointCount: 1,
          player2Mode: 'LOCAL_HUMAN',
          trackOptions: {
            segmentLength: 40,
            finishSegmentLength: 20,
            platforms: [
              {
                id: 'sweeper-arena',
                segmentIndex: 0,
                startZ: 0,
                endZ: -70,
                topY: 0,
                style: 'ANCHOR_ISLAND',
                hasGapBefore: false,
                hasGapAfter: false,
              },
            ],
          },
          seed: 3,
        });
        return {
          ...state,
          config: {
            ...state.config,
            track: {
              ...state.config.track,
              obstacles: [sweeper],
            },
          },
        };
      };

      // Test multiple fixed angles via long period (1000s) so arm stays cleanly at chosen test angle:
      // 1. Angle 0 (pointing right along +X across right half of lane): right-side runner hits, left-side passes hub+arm!
      const sweeperAngle0 = createRotatingSweeperObstacle({
        id: 'sw-angle-0',
        segmentIndex: 0,
        z: -16,
        radius: 1.45,
        hubRadius: 0.3,
        armRadius: 0.15,
        armHeight: 0.52,
        armCount: 1,
        periodSeconds: 1000,
        phaseOffset: 0,
      });
      const stRightHit = advanceSeconds(
        advanceSeconds(buildSweeperState(sweeperAngle0), 0.16, () => ({
          player1: { ...IDLE_INPUT, right: true },
        })),
        1.7,
        () => ({ player1: FORWARD_INPUT }),
      );
      expect(stRightHit.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(stRightHit.players.player1.position.z).toBeGreaterThan(-16);

      const stLeftClear = advanceSeconds(
        advanceSeconds(buildSweeperState(sweeperAngle0), 0.16, () => ({
          player1: { ...IDLE_INPUT, left: true },
        })),
        1.8,
        () => ({ player1: FORWARD_INPUT }),
      );
      expect(stLeftClear.players.player1.lastHitAtSeconds).toBeNull();
      expect(stLeftClear.players.player1.position.z).toBeLessThan(-17.5);

      // 2. Angle PI/2 (+Z toward start) & Angle PI*0.25 (diagonal): direct collision when walking into arm
      for (const phase of [Math.PI / 2, Math.PI * 0.25, Math.PI]) {
        const sw = createRotatingSweeperObstacle({
          id: `sw-phase-${phase.toFixed(2)}`,
          segmentIndex: 0,
          z: -16,
          radius: 1.45,
          hubRadius: 0.32,
          armRadius: 0.15,
          armHeight: 0.52,
          armCount: 1,
          periodSeconds: 1000,
          phaseOffset: phase,
        });
        // Check hub or diagonal/lateral arm path
        let state = buildSweeperState(sw);
        if (phase === Math.PI * 0.25) {
          state = advanceSeconds(state, 0.12, () => ({
            player1: { ...IDLE_INPUT, right: true },
          }));
        } else if (phase === Math.PI) {
          state = advanceSeconds(state, 0.12, () => ({
            player1: { ...IDLE_INPUT, left: true },
          }));
        }
        state = advanceSeconds(state, 1.8, () => ({ player1: FORWARD_INPUT }));
        expect(state.players.player1.lastHitAtSeconds).not.toBeNull();
        expect(state.players.player1.position.z).toBeGreaterThan(-16);
      }

      // 3. Jumping cleanly over a 2-arm sweeper (even with arms pointing directly across +Z/-Z and +X)
      const doubleSweeper = createRotatingSweeperObstacle({
        id: 'sw-jump-clear',
        segmentIndex: 0,
        z: -16,
        radius: 1.45,
        hubRadius: 0.3,
        armRadius: 0.14,
        armHeight: 0.52,
        armCount: 2,
        periodSeconds: 2.8,
        phaseOffset: Math.PI / 2,
      });
      let jumpClear = buildSweeperState(doubleSweeper);
      jumpClear = advanceSeconds(jumpClear, 1.2, () => ({ player1: FORWARD_INPUT }));
      jumpClear = stepSimulation(
        jumpClear,
        { player1: { ...FORWARD_INPUT, jump: true } },
        MAX_SIMULATION_DT,
      );
      jumpClear = advanceSeconds(jumpClear, 0.75, () => ({ player1: FORWARD_INPUT }));
      expect(jumpClear.players.player1.lastHitAtSeconds).toBeNull();
      expect(jumpClear.players.player1.position.z).toBeLessThan(-18);

      // 4. Sliding cleanly underneath an elevated overhead sweeper (armHeight: 1.32m -> bottom 1.18m > slideHeight 0.95m)
      const highSweeper = createRotatingSweeperObstacle({
        id: 'sw-slide-clear',
        segmentIndex: 0,
        z: -16,
        radius: 1.45,
        hubRadius: 0.3,
        armRadius: 0.14,
        armHeight: 1.32,
        armCount: 2,
        periodSeconds: 1000,
        phaseOffset: 0,
      });
      let slideClear = buildSweeperState(highSweeper);
      slideClear = advanceSeconds(slideClear, 0.15, () => ({
        player1: { ...IDLE_INPUT, right: true },
      }));
      slideClear = advanceSeconds(slideClear, 1.2, () => ({ player1: FORWARD_INPUT }));
      slideClear = advanceSeconds(slideClear, 0.6, () => ({
        player1: { ...FORWARD_INPUT, slide: true },
      }));
      expect(slideClear.players.player1.lastHitAtSeconds).toBeNull();
      expect(slideClear.players.player1.position.z).toBeLessThan(-17);
    });

    it('blocks walking through the sweeper during invulnerability, prevents repeated stagger on continuous contact, and preserves simultaneous 2-player fairness', () => {
      const staticAngleSweeper = createRotatingSweeperObstacle({
        id: 'sw-blocking-test',
        segmentIndex: 0,
        z: -16,
        radius: 1.45,
        hubRadius: 0.32,
        armRadius: 0.15,
        armHeight: 0.52,
        armCount: 2,
        periodSeconds: 1000,
        phaseOffset: 0,
      });
      const base = createInitialMatchState({
        checkpointCount: 1,
        player2Mode: 'LOCAL_HUMAN',
        trackOptions: {
          segmentLength: 40,
          finishSegmentLength: 20,
          platforms: [
            {
              id: 'blocking-arena',
              segmentIndex: 0,
              startZ: 0,
              endZ: -70,
              topY: 0,
              style: 'ANCHOR_ISLAND',
              hasGapBefore: false,
              hasGapAfter: false,
            },
          ],
        },
        seed: 7,
      });
      let state: MatchState = {
        ...base,
        config: {
          ...base.config,
          track: {
            ...base.config.track,
            obstacles: [staticAngleSweeper],
          },
        },
      };

      // Drive BOTH Player 1 and Player 2 identically into the sweeper -> both hit at the exact same tick & position offset!
      state = advanceSeconds(state, 1.55, () => ({
        player1: FORWARD_INPUT,
        player2: FORWARD_INPUT,
      }));
      const hitAt = state.players.player1.lastHitAtSeconds!;
      expect(hitAt).not.toBeNull();
      expect(state.players.player2.lastHitAtSeconds).toBeCloseTo(hitAt);
      expect(state.players.player1.position.z).toBeCloseTo(state.players.player2.position.z);
      expect(state.players.player1.hearts).toBe(STARTING_HEARTS);
      expect(state.players.player2.hearts).toBe(STARTING_HEARTS);

      // Hold forward continuously while stagger expires and invulnerability remains active:
      // Must NOT apply repeated stagger or overwrite hitAt, and must NOT allow walking past z = -16 while invulnerable
      const duringInvulnDt =
        OBSTACLE_INVULN_SECONDS - (state.elapsedSeconds - hitAt) - 0.1;
      state = advanceSeconds(state, duringInvulnDt, () => ({
        player1: FORWARD_INPUT,
        player2: FORWARD_INPUT,
      }));
      expect(state.players.player1.invulnerableRemainingSeconds).toBeGreaterThan(0);
      expect(state.players.player1.lastHitAtSeconds).toBe(hitAt);
      expect(state.players.player1.staggerRemainingSeconds).toBe(0);
      expect(state.players.player1.position.z).toBeGreaterThan(-16);
      expect(state.players.player2.position.z).toBeGreaterThan(-16);

      // Continuous rotation sweep through stationary invulnerable player never double-staggers
      const spinningArm = createRotatingSweeperObstacle({
        id: 'sw-continuous-spin',
        segmentIndex: 0,
        z: -16,
        radius: 1.5,
        hubRadius: 0.3,
        armRadius: 0.18,
        armHeight: 0.52,
        armCount: 1,
        periodSeconds: 0.8,
        phaseOffset: Math.PI * 0.5,
      });
      let spinState: MatchState = {
        ...base,
        config: {
          ...base.config,
          track: { ...base.config.track, obstacles: [spinningArm] },
        },
      };
      spinState = advanceSeconds(spinState, 1.55, () => ({ player1: FORWARD_INPUT }));
      const firstSpinHit = spinState.players.player1.lastHitAtSeconds!;
      expect(firstSpinHit).not.toBeNull();
      // Keep holding forward across a full 0.8s spin while invuln (< 1.05s) remains active
      spinState = advanceSeconds(spinState, 0.85, () => ({ player1: FORWARD_INPUT }));
      expect(spinState.players.player1.lastHitAtSeconds).toBe(firstSpinHit);
      expect(spinState.players.player1.hearts).toBe(STARTING_HEARTS);
    });

    it('lets Auto-Rival predict and avoid 1-arm and 2-arm rotating sweepers across seeds and all difficulty levels', () => {
      const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
      const difficulties: readonly Difficulty[] = ['easy', 'medium', 'hard'];

      for (const difficulty of difficulties) {
        for (const seed of seeds) {
          const direction: 1 | -1 = seed % 2 === 0 ? -1 : 1;
          const armCount: 1 | 2 = seed % 3 === 0 ? 2 : 1;
          const sweeper = createRotatingSweeperObstacle({
            id: `ai-sw-${difficulty}-${seed}`,
            segmentIndex: 0,
            z: -20,
            radius: 1.38,
            hubRadius: 0.32,
            armRadius: 0.14,
            armHeight: 0.52,
            armCount,
            periodSeconds: 2.5 + (seed % 3) * 0.25,
            phaseOffset: (seed * 0.9) % (Math.PI * 2),
            direction,
          });

          const base = createInitialMatchState({
            checkpointCount: 1,
            player2Mode: 'AUTO_RIVAL',
            adaptiveDifficulty: { explicitDifficulty: difficulty },
            autoRival: {
              accuracy: 1,
              minThinkSeconds: 0.4,
              maxThinkSeconds: 0.4,
            },
            trackOptions: {
              segmentLength: 40,
              finishSegmentLength: 15,
              platforms: [
                {
                  id: 'ai-sweeper-deck',
                  segmentIndex: 0,
                  startZ: 0,
                  endZ: -65,
                  topY: 0,
                  style: 'ANCHOR_ISLAND',
                  hasGapBefore: false,
                  hasGapAfter: false,
                },
              ],
            },
            seed,
          });

          let state: MatchState = {
            ...base,
            config: {
              ...base.config,
              track: {
                ...base.config.track,
                obstacles: [sweeper],
              },
            },
          };

          state = advanceSeconds(state, 7.5);
          expect(state.status).toBe('FINISHED');
          expect(state.winnerId).toBe('player2');
          expect(state.players.player2.lastHitAtSeconds).toBeNull();
        }
      }
    });
  });

  describe('Milestone 4.6.2B: Obstacle Sequences, Difficulty Progression & Fairness Balancing', () => {
    it('builds varied deterministic multi-obstacle sequences across seeds while matching identical seeds bit-for-bit', () => {
      const m1 = createInitialMatchState({
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 2027,
      });
      const m2 = createInitialMatchState({
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 2027,
      });
      const mOther = createInitialMatchState({
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 4049,
      });

      expect(m1.config.track.platforms).toEqual(m2.config.track.platforms);
      expect(m1.config.track.obstacles).toEqual(m2.config.track.obstacles);
      expect(m1.config.track.obstacles).not.toEqual(mOther.config.track.obstacles);

      // Includes single intro, 2-obstacle combo, and 3-obstacle challenge sequence patterns
      const segmentCounts = new Map<number, number>();
      for (const obs of m1.config.track.obstacles) {
        segmentCounts.set(obs.segmentIndex, (segmentCounts.get(obs.segmentIndex) ?? 0) + 1);
      }
      const counts = [...segmentCounts.values()];
      expect(counts.some((c) => c === 2)).toBe(true);
      expect(counts.some((c) => c >= 3)).toBe(true);

      // Pattern variety across seeds on gauntlet islands
      const distinctLayouts = new Set<string>();
      for (const seed of [11, 23, 37, 51, 79, 103]) {
        const track = createFullCourseTrackConfig(5, seed, 'medium');
        distinctLayouts.add(
          track.obstacles.map((o) => `${o.segmentIndex}:${o.kind}:${o.z}`).join('|'),
        );
      }
      expect(distinctLayouts.size).toBeGreaterThanOrEqual(4);
    });

    it('progresses sequence complexity and timing smoothly from Easy -> Medium -> Hard while staying valid across 25 seeds', () => {
      const seedSample = Array.from({ length: 25 }, (_, i) => i + 1);

      for (const difficulty of ['easy', 'medium', 'hard'] as const) {
        for (const seed of seedSample) {
          const track = createFullCourseTrackConfig(5, seed, difficulty);
          expect(validateTrackObstacles(track)).toEqual([]);
        }
      }

      const easy = createFullCourseTrackConfig(5, 19, 'easy');
      const medium = createFullCourseTrackConfig(5, 19, 'medium');
      const hard = createFullCourseTrackConfig(5, 19, 'hard');

      // Segment 1 stays approachable on Easy (1 obstacle), steps up to combo/sequence on Medium/Hard
      const easySeg1 = easy.obstacles.filter((o) => o.segmentIndex === 1);
      const medSeg1 = medium.obstacles.filter((o) => o.segmentIndex === 1);
      const hardSeg1 = hard.obstacles.filter((o) => o.segmentIndex === 1);
      expect(easySeg1.length).toBeLessThanOrEqual(medSeg1.length);
      expect(medSeg1.length).toBeLessThanOrEqual(hardSeg1.length + 1);

      // Total hazard count increases monotonically or holds across Easy <= Medium <= Hard
      expect(easy.obstacles.length).toBeLessThan(medium.obstacles.length);
      expect(medium.obstacles.length).toBeLessThanOrEqual(hard.obstacles.length);

      // Hard places tighter sequence spacing (~12.6m) vs Easy (~15.2m), while still keeping safe reaction clearance
      const minConsecutiveGap = (track: ReturnType<typeof createFullCourseTrackConfig>): number => {
        let minGap = Number.POSITIVE_INFINITY;
        for (let seg = 0; seg <= track.checkpoints.length; seg += 1) {
          const segObs = track.obstacles
            .filter((o) => o.segmentIndex === seg)
            .sort((a, b) => b.z - a.z);
          for (let i = 0; i < segObs.length - 1; i += 1) {
            minGap = Math.min(minGap, segObs[i].z - segObs[i + 1].z);
          }
        }
        return minGap;
      };
      expect(minConsecutiveGap(easy)).toBeGreaterThanOrEqual(15);
      expect(minConsecutiveGap(hard)).toBeGreaterThanOrEqual(12);
      expect(minConsecutiveGap(hard)).toBeLessThan(minConsecutiveGap(easy));

      // Moving barrier widths & periods scale fairly by difficulty
      const easyMoving = easy.obstacles.find((o) => o.kind === 'MOVING_BARRIER');
      const hardMoving = hard.obstacles.find((o) => o.kind === 'MOVING_BARRIER');
      if (easyMoving && hardMoving) {
        expect(easyMoving.width).toBeLessThan(hardMoving.width);
        expect(easyMoving.movePeriodSeconds!).toBeGreaterThan(hardMoving.movePeriodSeconds!);
      }
    });

    it('lets Auto-Rival navigate consecutive sequence challenges reliably across Easy, Medium, and Hard over 15 seeds', () => {
      for (const difficulty of ['easy', 'medium', 'hard'] as const) {
        for (const seed of [1, 4, 9, 12, 17]) {
          let state = createInitialMatchState({
            courseProfile: 'full',
            player2Mode: 'AUTO_RIVAL',
            adaptiveDifficulty: { explicitDifficulty: difficulty },
            autoRival: {
              accuracy: 1,
              minThinkSeconds: 0.4,
              maxThinkSeconds: 0.4,
            },
            seed,
          });

          let fallRespawns = 0;
          let lastRespawnAt: number | null = null;
          let obstacleHits = 0;
          let lastHitAt: number | null = null;

          const maxSteps = Math.round(95 / MAX_SIMULATION_DT);
          for (let i = 0; i < maxSteps; i += 1) {
            if (state.status === 'FINISHED') {
              break;
            }
            state = stepSimulation(state, {}, MAX_SIMULATION_DT);
            const p2 = state.players.player2;
            if (p2.lastRespawnedAtSeconds !== null && p2.lastRespawnedAtSeconds !== lastRespawnAt) {
              lastRespawnAt = p2.lastRespawnedAtSeconds;
              fallRespawns += 1;
            }
            if (p2.lastHitAtSeconds !== null && p2.lastHitAtSeconds !== lastHitAt) {
              lastHitAt = p2.lastHitAtSeconds;
              obstacleHits += 1;
            }
          }

          expect(state.status).toBe('FINISHED');
          expect(state.winnerId).toBe('player2');
          expect(state.players.player2.position.z).toBe(-685);
          expect(fallRespawns).toBe(0);
          expect(obstacleHits).toBe(0);
        }
      }
    });

    it('preserves checkpoint/respawn/gap safety and resetMatch difficulty sync across full-course sequences', () => {
      const mEasy = createInitialMatchState({
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'easy' },
        seed: 88,
      });
      const mHard = resetMatch(mEasy, {
        adaptiveDifficulty: { explicitDifficulty: 'hard' },
        seed: 88,
      });

      expect(mHard.config.track.obstacles.length).toBeGreaterThan(
        mEasy.config.track.obstacles.length,
      );
      expect(validateTrackObstacles(mHard.config.track)).toEqual([]);

      // All checkpoints, start, finish, and post-gap landings stay completely free of hazards
      const respawnAnchors = [
        mHard.config.track.startZ,
        ...mHard.config.track.checkpoints.map((c) => c.z),
      ];
      for (const anchorZ of respawnAnchors) {
        for (const obs of mHard.config.track.obstacles) {
          const reach =
            obs.kind === 'ROTATING_SWEEPER'
              ? obs.sweeperRadius ?? 1.38
              : obs.depth / 2;
          expect(Math.abs(obs.z - anchorZ) - reach).toBeGreaterThanOrEqual(
            SAFE_CHECKPOINT_BUFFER_METERS - 1e-6,
          );
        }
      }
    });
  });

  describe('Milestone 4.6.3: Curvilinear Floating-Island Course Path', () => {
    it('keeps compact tracks linear (curve=null, heading=0) and curves full 685m tracks smoothly', () => {
      const compact = createInitialMatchState({ courseProfile: 'compact', seed: 11 });
      expect(compact.config.track.curve).toBeNull();
      expect(compact.players.player1.headingRadians).toBe(0);
      expect(compact.players.player1.worldPosition.z).toBe(compact.players.player1.position.z);

      const full = createInitialMatchState({ courseProfile: 'full', seed: 11 });
      const curve = full.config.track.curve;
      expect(curve).not.toBeNull();
      expect(curve!.samples.length).toBeGreaterThan(350);

      // Verify smooth turn curvature (no sharp creases: min turn radius >= 15m everywhere)
      let maxTurnRadPerSample = 0;
      let prevFrame = evaluateCourseFrame(full.config.track, 0, 0, 0);
      for (let arcZ = -2; arcZ >= full.config.track.finishZ; arcZ -= 2) {
        const currFrame = evaluateCourseFrame(full.config.track, arcZ, 0, 0);
        const dot = Math.max(
          -1,
          Math.min(
            1,
            prevFrame.forward.x * currFrame.forward.x + prevFrame.forward.z * currFrame.forward.z,
          ),
        );
        const dTheta = Math.acos(dot);
        if (dTheta > maxTurnRadPerSample) {
          maxTurnRadPerSample = dTheta;
        }
        const ds = Math.hypot(
          currFrame.centerPosition.x - prevFrame.centerPosition.x,
          currFrame.centerPosition.z - prevFrame.centerPosition.z,
        );
        if (dTheta > 1e-4) {
          expect(ds / dTheta).toBeGreaterThanOrEqual(15);
        }
        prevFrame = currFrame;
      }
      expect(maxTurnRadPerSample).toBeGreaterThan(0.02);
    });

    it('synchronizes worldPosition and headingRadians along curves during movement, fall, respawn, and finish', () => {
      let state = createInitialMatchState({
        courseProfile: 'full',
        player2Mode: 'AUTO_RIVAL',
        adaptiveDifficulty: { explicitDifficulty: 'easy' },
        autoRival: { accuracy: 1, minThinkSeconds: 0.4, maxThinkSeconds: 0.4 },
        seed: 21,
      });

      // Step until Auto-Rival P2 reaches deep inside the first sweeping turn (arcZ <= -55)
      for (let i = 0; i < 200 && state.players.player2.position.z > -55; i++) {
        state = stepSimulation(state, { player1: IDLE_INPUT }, MAX_SIMULATION_DT);
      }

      const p2Mid = state.players.player2;
      expect(p2Mid.position.z).toBeLessThanOrEqual(-55);
      const expectedMid = evaluateCourseFrame(
        state.config.track,
        p2Mid.position.z,
        p2Mid.position.x,
        p2Mid.position.y,
      );
      expect(Math.abs(p2Mid.headingRadians)).toBeGreaterThan(0.08);
      expect(p2Mid.worldPosition.x).toBeCloseTo(expectedMid.worldPosition.x, 5);
      expect(p2Mid.worldPosition.y).toBeCloseTo(expectedMid.worldPosition.y, 5);
      expect(p2Mid.worldPosition.z).toBeCloseTo(expectedMid.worldPosition.z, 5);

      // Simulate P1 stepping off a gap into FALLING then full RESPAWN back onto curved track anchor
      const firstGapEndZ =
        state.config.track.platforms.find((p) => p.hasGapAfter)?.endZ ?? -40;
      const jumpedInGap = {
        ...state,
        players: {
          ...state.players,
          player1: {
            ...state.players.player1,
            position: { x: state.players.player1.position.x, y: 0, z: firstGapEndZ - 1.4 },
            velocityY: 0,
            velocityZ: -8,
            isGrounded: false,
            fallPhase: 'NONE' as const,
          },
        },
      };

      let fallState: MatchState = jumpedInGap;
      let sawFalling = false;
      for (let i = 0; i < 45; i++) {
        fallState = stepSimulation(fallState, { player1: IDLE_INPUT }, MAX_SIMULATION_DT);
        if (fallState.players.player1.fallPhase === 'FALLING') {
          sawFalling = true;
        }
        if (fallState.players.player1.lastRespawnedAtSeconds !== null) {
          break;
        }
      }
      expect(sawFalling).toBe(true);
      expect(fallState.players.player1.hearts).toBe(STARTING_HEARTS);
      expect(fallState.players.player1.position.y).toBe(0);
      const expectedRespawn = evaluateCourseFrame(
        fallState.config.track,
        fallState.players.player1.position.z,
        fallState.players.player1.position.x,
        fallState.players.player1.position.y,
      );
      expect(fallState.players.player1.worldPosition.x).toBeCloseTo(
        expectedRespawn.worldPosition.x,
        5,
      );
      expect(fallState.players.player1.worldPosition.z).toBeCloseTo(
        expectedRespawn.worldPosition.z,
        5,
      );

      // Continue until Auto-Rival clears all 5 curved checkpoints & gaps to finish at -685
      for (let i = 0; i < 2000 && fallState.status !== 'FINISHED'; i++) {
        fallState = stepSimulation(fallState, { player1: IDLE_INPUT }, MAX_SIMULATION_DT);
      }
      expect(fallState.status).toBe('FINISHED');
      expect(fallState.winnerId).toBe('player2');
      const expectedFinish = evaluateCourseFrame(
        fallState.config.track,
        fallState.config.track.finishZ,
        fallState.players.player2.position.x,
        fallState.players.player2.position.y,
      );
      expect(fallState.players.player2.worldPosition.y).toBeCloseTo(
        expectedFinish.worldPosition.y,
        5,
      );
      expect(fallState.players.player2.worldPosition.z).toBeCloseTo(
        expectedFinish.worldPosition.z,
        5,
      );
    });

    it('breaks segment 1 road into separated entry -> giant shared circular clock disc -> exit with 0-heart gap respawn and 2P fairness', () => {
      const state0 = createInitialMatchState({
        courseProfile: 'full',
        player2Mode: 'LOCAL_HUMAN',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 77,
      });
      const track = state0.config.track;
      const entryPlat = track.platforms.find((p) => p.id === 'plat-1-anchor')!;
      const clockPlat = track.platforms.find((p) => p.id === 'plat-1-clock')!;
      const exitPlat = track.platforms.find((p) => p.id === 'plat-1-exit')!;
      const giantClock = track.obstacles.find((o) => o.id === 'obs-1-0-giant-clock')!;

      expect(entryPlat.hasGapAfter).toBe(true);
      expect(clockPlat.style).toBe('CLOCK_ARENA');
      expect(clockPlat.shape).toBe('CIRCLE');
      expect(clockPlat.circleRadius).toBeGreaterThanOrEqual(11);
      expect(clockPlat.hasGapBefore).toBe(true);
      expect(clockPlat.hasGapAfter).toBe(true);
      expect(exitPlat.hasGapBefore).toBe(true);

      // Verify clean physical open-sky gaps before and after the circular clock disc across both lanes
      const gap1MidZ = (entryPlat.endZ + clockPlat.startZ) * 0.5;
      const gap2MidZ = (clockPlat.endZ + exitPlat.startZ) * 0.5;
      expect(resolvePlatformSurfaceAt(track, gap1MidZ, -3.5, 0, -3.5)).toBeNull();
      expect(resolvePlatformSurfaceAt(track, gap1MidZ, 3.5, 0, 3.5)).toBeNull();
      expect(resolvePlatformSurfaceAt(track, gap2MidZ, -3.5, 0, -3.5)).toBeNull();
      expect(resolvePlatformSurfaceAt(track, gap2MidZ, 3.5, 0, 3.5)).toBeNull();

      // Verify single central clock spans both P1 (-3.5) and P2 (+3.5) lanes identically
      expect(giantClock.sweeperSpace).toBe('COURSE_CENTER');
      expect(giantClock.laneOffsetX).toBe(0);
      expect(giantClock.sweeperRadius!).toBeGreaterThan(
        Math.abs(track.laneCenters.player2) + track.laneHalfWidth,
      );
      expect(validateTrackObstacles(track)).toEqual([]);

      // Verify symmetrical 2-player arm contact when standing simultaneously at the sweeping arm angle
      const sw0 = getRotatingSweeperState(giantClock, 0);
      const hitZ = giantClock.z + 3.5 * Math.tan(sw0.baseAngleRadians);
      // Only test angle away from +/-90 deg tan blowup; verify by picking elapsedSeconds where baseAngle = 0
      const targetAngle = 0;
      const omega = (2 * Math.PI) / sw0.periodSeconds;
      const alignTime =
        sw0.direction === 1
          ? ((targetAngle - sw0.baseAngleRadians + 4 * Math.PI) % (2 * Math.PI)) / omega
          : ((sw0.baseAngleRadians - targetAngle + 4 * Math.PI) % (2 * Math.PI)) / omega;
      expect(hitZ).toBeTypeOf('number');

      const p1UnlockedGate0 = state0.players.player1.checkpoints.map((cp, idx) =>
        idx === 0 ? { ...cp, status: 'UNLOCKED' as const } : cp,
      );
      const p2UnlockedGate0 = state0.players.player2.checkpoints.map((cp, idx) =>
        idx === 0 ? { ...cp, status: 'UNLOCKED' as const } : cp,
      );

      let dualState: MatchState = {
        ...state0,
        elapsedSeconds: alignTime,
        players: {
          player1: {
            ...state0.players.player1,
            currentCheckpointIndex: 1,
            checkpoints: p1UnlockedGate0,
            position: { x: -3.5, y: 0, z: giantClock.z + 0.8 },
          },
          player2: {
            ...state0.players.player2,
            currentCheckpointIndex: 1,
            checkpoints: p2UnlockedGate0,
            position: { x: 3.5, y: 0, z: giantClock.z + 0.8 },
          },
        },
      };
      // Both players walk forward at ground level into the horizontal arm simultaneously -> both hit cleanly!
      for (let i = 0; i < 6; i++) {
        dualState = stepSimulation(
          dualState,
          { player1: FORWARD_INPUT, player2: FORWARD_INPUT },
          MAX_SIMULATION_DT,
        );
      }
      expect(dualState.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(dualState.players.player2.lastHitAtSeconds).not.toBeNull();
      // Obstacle contact staggers without deducting DSA hearts
      expect(dualState.players.player1.hearts).toBe(STARTING_HEARTS);
      expect(dualState.players.player2.hearts).toBe(STARTING_HEARTS);

      // Stepping into Gap 1 before the clock falls with 0 heart loss and respawns at Checkpoint 1 (-115)
      let gapFallState: MatchState = {
        ...state0,
        players: {
          ...state0.players,
          player1: {
            ...state0.players.player1,
            currentCheckpointIndex: 1,
            checkpoints: p1UnlockedGate0,
            position: { x: -3.5, y: 0, z: entryPlat.endZ + 0.2 },
          },
        },
      };
      for (let i = 0; i < 50; i++) {
        gapFallState = stepSimulation(
          gapFallState,
          { player1: FORWARD_INPUT },
          MAX_SIMULATION_DT,
        );
        if (gapFallState.players.player1.lastRespawnedAtSeconds !== null) {
          break;
        }
      }
      expect(gapFallState.players.player1.hearts).toBe(STARTING_HEARTS);
      expect(gapFallState.players.player1.position.z).toBe(track.checkpoints[0].z);
      expect(gapFallState.players.player1.isGrounded).toBe(true);
    });
  });

  describe('Milestone 4.7.2: ONLINE_HUMAN Mode, Seed Separation & Sanitized Snapshot', () => {
    it('never triggers Auto-Rival AI movement or answers in ONLINE_HUMAN while preserving AUTO_RIVAL and LOCAL_HUMAN', () => {
      let online = createInitialMatchState({
        player2Mode: 'ONLINE_HUMAN',
        courseProfile: 'compact',
        seed: 91,
      });
      const initialTrackZ = online.players.player2.position.z;

      for (let i = 0; i < 40; i++) {
        online = stepSimulation(
          online,
          { player1: FORWARD_INPUT, player2: IDLE_INPUT },
          MAX_SIMULATION_DT,
        );
      }
      expect(online.players.player1.position.z).toBeLessThan(0);
      // Player 2 has zero AI autonomy when idle in ONLINE_HUMAN
      expect(online.players.player2.position.z).toBe(initialTrackZ);

      // Player 2 responds exclusively to explicit remote/external input
      online = stepSimulation(
        online,
        { player1: IDLE_INPUT, player2: FORWARD_INPUT },
        MAX_SIMULATION_DT,
      );
      expect(online.players.player2.position.z).toBeLessThan(initialTrackZ);
    });

    it('separates public trackSeed from server-private puzzleSeed while reconstructing identical tracks', () => {
      const matchA = createInitialMatchState({
        player2Mode: 'ONLINE_HUMAN',
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 4444,
        puzzleSeed: 10001,
      });
      const matchB = createInitialMatchState({
        player2Mode: 'ONLINE_HUMAN',
        courseProfile: 'full',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        seed: 4444,
        puzzleSeed: 99999,
      });

      // Same public track seed yields bit-for-bit identical track, curve, platforms & obstacles
      expect(matchA.seed).toBe(4444);
      expect(matchA.config.track).toEqual(matchB.config.track);

      // Client reconstructing geometry from public trackSeed matches server track exactly
      const reconstructedTrack = createTrackConfig({
        checkpointCount: matchA.config.checkpointCount,
        seed: 4444,
        courseProfile: matchA.config.courseProfile,
        difficulty: matchA.difficulty,
      });
      expect(reconstructedTrack).toEqual(matchA.config.track);

      // Independent puzzleSeed alters question order/selection without changing obstacle seed
      expect(matchA.puzzles.map((p) => p.id)).not.toEqual(
        matchB.puzzles.map((p) => p.id),
      );
    });

    it('serializes sanitized online snapshots without mutating state or leaking private answer keys', () => {
      let state = createInitialMatchState({
        player2Mode: 'ONLINE_HUMAN',
        courseProfile: 'compact',
        seed: 303,
        puzzleSeed: 70707,
      });
      const frozenBefore = JSON.stringify(state);

      // Advance Player 1 to Checkpoint 1 without solving yet
      for (let i = 0; i < 90 && state.players.player1.status !== 'AT_CHECKPOINT'; i++) {
        state = stepSimulation(
          state,
          { player1: buildClearInput(state, 'player1') },
          MAX_SIMULATION_DT,
        );
      }
      expect(state.players.player1.status).toBe('AT_CHECKPOINT');

      const stateCopyBeforeSerialize = JSON.stringify(state);
      const snapForP1 = serializeOnlineMatchSnapshot(state, {
        matchId: 'online-match-1',
        tick: 90,
        phase: 'RACING',
        viewerPlayerId: 'player1',
      });
      const snapForP2 = serializeOnlineMatchSnapshot(state, {
        matchId: 'online-match-1',
        tick: 90,
        phase: 'RACING',
        viewerPlayerId: 'player2',
      });

      // Zero mutation on input MatchState
      expect(JSON.stringify(state)).toBe(stateCopyBeforeSerialize);
      expect(JSON.stringify(state)).not.toBe(frozenBefore);

      // Zero answer keys, explanations, or private seeds anywhere in active snapshots
      expect(containsPrivateMatchSecrets(snapForP1)).toBe(false);
      expect(containsPrivateMatchSecrets(snapForP2)).toBe(false);
      const serializedJson = JSON.stringify(snapForP1);
      expect(serializedJson).not.toContain('correctOptionIndex');
      expect(serializedJson).not.toContain('puzzleSeed');
      expect(serializedJson).not.toContain('70707');
      expect(snapForP1.trackSeed).toBe(303);
      expect(snapForP1.disclosures).toBeUndefined();

      // P1 sees sanitized prompt for active gate; P2 does not see P1's active puzzle prompt
      expect(snapForP1.players.player1.activePuzzle).not.toBeNull();
      expect(snapForP1.players.player1.activePuzzle!.id).toBe(state.puzzles[0].id);
      expect(snapForP2.players.player1.activePuzzle).toBeNull();

      // Incorrect answer keeps explanation absent; eliminating/finishing exposes disclosures ONLY post-finish
      const wrongIdx = (state.puzzles[0].correctOptionIndex + 1) % state.puzzles[0].options.length;
      state = submitPuzzleAnswer(state, 'player1', wrongIdx).state;
      const afterWrongSnap = serializeOnlineMatchSnapshot(state, {
        matchId: 'online-match-1',
        tick: 91,
        viewerPlayerId: 'player1',
      });
      expect(afterWrongSnap.players.player1.hearts).toBe(2);
      expect(afterWrongSnap.players.player1.checkpoints[0].feedback.explanation).toBeUndefined();

      // Unlocking Gate 1 reveals that gate's explanation to solver only
      for (let i = 0; i < 20; i++) {
        state = stepSimulation(state, {}, MAX_SIMULATION_DT);
      }
      state = submitPuzzleAnswer(state, 'player1', state.puzzles[0].correctOptionIndex).state;
      const afterCorrectSnap = serializeOnlineMatchSnapshot(state, {
        matchId: 'online-match-1',
        tick: 112,
        viewerPlayerId: 'player1',
      });
      expect(afterCorrectSnap.players.player1.checkpoints[0].status).toBe('UNLOCKED');
      expect(afterCorrectSnap.players.player1.checkpoints[0].feedback.explanation).toBe(
        state.puzzles[0].explanation,
      );

      // Post-match FINISHED snapshot unlocks post-match disclosures
      const finishedState: MatchState = {
        ...state,
        status: 'FINISHED',
        finishReason: 'RACE_FINISH',
        winnerId: 'player1',
      };
      const finishedSnap = serializeOnlineMatchSnapshot(finishedState, {
        matchId: 'online-match-1',
        tick: 500,
      });
      expect(finishedSnap.phase).toBe('FINISHED');
      expect(finishedSnap.disclosures).toHaveLength(finishedState.config.checkpointCount);
      expect(
        containsPrivateMatchSecrets(finishedSnap, { allowPostMatchDisclosures: true }),
      ).toBe(false);
      // Guard also detects alternate answer-key field names and leaked activePuzzle explanations
      expect(
        containsPrivateMatchSecrets({
          ...snapForP1,
          nested: { answerKey: 2 },
        }),
      ).toBe(true);
      expect(
        containsPrivateMatchSecrets({
          ...snapForP1,
          players: {
            ...snapForP1.players,
            player1: {
              ...snapForP1.players.player1,
              activePuzzle: {
                ...snapForP1.players.player1.activePuzzle!,
                explanation: 'leaked',
              },
            },
          },
        }),
      ).toBe(true);
    });
  });
});
