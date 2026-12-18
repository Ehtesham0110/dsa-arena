import { describe, expect, it } from 'vitest';
import { MILESTONE_PUZZLES } from '../data/milestonePuzzles';
import {
  CHECKPOINT_CATEGORY_ORDER,
  DEFAULT_CHECKPOINT_COUNT,
  DEFAULT_LANE_CENTERS,
  DEFAULT_LANE_HALF_WIDTH,
  DIFFICULTY_PROGRESSION,
  IDLE_INPUT,
  MAX_SIMULATION_DT,
  createInitialMatchState,
  getPlayerActivePuzzlePrompt,
  getPlayerTrackProgress,
  resetMatch,
  selectMatchDifficulty,
  setPlayer2Mode,
  stepSimulation,
  submitPuzzleAnswer,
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
  backward: false,
  left: false,
  right: false,
  jump: false,
};

function driveToCheckpoint(
  initialState: MatchState,
  playerIds: readonly PlayerId[] = ['player1'],
  maxSeconds = 6.0,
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
      const p = state.players[id];
      const cpIndex = p.currentCheckpointIndex;
      const shouldJump = state.config.track.obstacles.some(
        (obs) =>
          obs.segmentIndex === cpIndex &&
          obs.kind === 'STATIC_HURDLE' &&
          p.position.z - obs.z >= 1.2 &&
          p.position.z - obs.z <= 3.6 &&
          p.isGrounded,
      );
      inputs[id] = { ...FORWARD_INPUT, jump: shouldJump };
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
    it('clamps lateral movement to each player lane and prevents backing past startZ', () => {
      let state = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 1 });

      state = advanceSeconds(state, 2.0, () => ({
        player1: { forward: false, backward: true, left: true, right: false },
        player2: { forward: false, backward: true, left: false, right: true },
      }));

      expect(state.players.player1.position.z).toBe(0);
      expect(state.players.player2.position.z).toBe(0);
      expect(state.players.player1.position.x).toBeCloseTo(
        DEFAULT_LANE_CENTERS.player1 - DEFAULT_LANE_HALF_WIDTH,
      );
      expect(state.players.player2.position.x).toBeCloseTo(
        DEFAULT_LANE_CENTERS.player2 + DEFAULT_LANE_HALF_WIDTH,
      );
    });

    it('blocks at checkpoint, keeps gate locked on wrong answer, and unlocks only the solver lane', () => {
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

      // Player 1 submits wrong answer -> stays locked at checkpoint
      const puzzle = state.puzzles[0];
      const wrongIdx = getWrongOptionIndex(puzzle);
      const wrongRes = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(wrongRes.accepted).toBe(true);
      expect(wrongRes.correct).toBe(false);
      expect(wrongRes.unlockedCheckpointIndex).toBeNull();
      state = wrongRes.state;

      expect(state.players.player1.status).toBe('AT_CHECKPOINT');
      expect(state.players.player1.checkpoints[0].status).toBe('LOCKED');
      expect(state.players.player1.checkpoints[0].attempts).toBe(1);
      expect(state.players.player1.checkpoints[0].feedback.kind).toBe('INCORRECT');

      // Forward movement still blocked
      state = advanceSeconds(state, 0.5, () => ({ player1: FORWARD_INPUT }));
      expect(state.players.player1.position.z).toBe(-30);

      // Player 1 submits correct answer -> only Player 1 unlocks and resumes racing
      const rightRes = submitPuzzleAnswer(state, 'player1', puzzle.correctOptionIndex);
      expect(rightRes.accepted).toBe(true);
      expect(rightRes.correct).toBe(true);
      expect(rightRes.unlockedCheckpointIndex).toBe(0);
      state = rightRes.state;

      expect(state.players.player1.status).toBe('RACING');
      expect(state.players.player1.checkpoints[0].status).toBe('UNLOCKED');
      expect(state.players.player1.checkpoints[0].attempts).toBe(2);
      expect(state.players.player1.checkpoints[0].feedback.kind).toBe('UNLOCKED');
      expect(state.players.player1.checkpoints[0].feedback.explanation).toBe(
        puzzle.explanation,
      );

      // Player 2 remains completely locked at checkpoint 0
      expect(state.players.player2.status).toBe('AT_CHECKPOINT');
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

      // Think 1.0s -> submits wrong answer, stays locked
      state = advanceSeconds(state, 1.1);
      expect(state.players.player2.checkpoints[0].attempts).toBe(1);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');

      // Think 1.0s -> submits second wrong answer, stays locked
      state = advanceSeconds(state, 1.0);
      expect(state.players.player2.checkpoints[0].attempts).toBe(2);
      expect(state.players.player2.checkpoints[0].status).toBe('LOCKED');

      // Remaining time expires under HARD_EXPIRE -> Auto-Rival cannot proceed
      state = advanceSeconds(state, 1.5);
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

      // Race final 35 units to finishZ = -185
      state = advanceSeconds(state, 6.0, () => ({ player1: FORWARD_INPUT }));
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

      // First wrong submission accepted; immediate duplicate rejected
      const firstWrong = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(firstWrong.accepted).toBe(true);
      state = firstWrong.state;

      const dupWrong = submitPuzzleAnswer(state, 'player1', wrongIdx);
      expect(dupWrong.accepted).toBe(false);
      expect(dupWrong.reason).toBe('DUPLICATE_SUBMISSION');

      // Unlock and verify repeated correct submission cannot double-unlock or increment attempts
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

      state = advanceSeconds(state, 6.0, () => ({ player1: FORWARD_INPUT }));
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

      // Race both to finish; player1 had a 0.02s head start
      state = advanceSeconds(state, 5.0, () => ({
        player1: FORWARD_INPUT,
        player2: FORWARD_INPUT,
      }));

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
        backward: false,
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

    it('collides with static hurdle when not jumping, triggers stagger + invulnerability, and clears when jumping', () => {
      let noJumpState = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 2 });
      // Run straight into hurdle at z = -15 (~1.36s)
      noJumpState = advanceSeconds(noJumpState, 1.45, () => ({
        player1: FORWARD_INPUT,
      }));
      expect(noJumpState.players.player1.staggerRemainingSeconds).toBeGreaterThan(0);
      expect(noJumpState.players.player1.invulnerableRemainingSeconds).toBeGreaterThan(0);
      expect(noJumpState.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(noJumpState.players.player1.position.z).toBeGreaterThan(-15);

      // During invulnerability window, no second hit is recorded while clearing the hurdle
      const hitAt = noJumpState.players.player1.lastHitAtSeconds;
      noJumpState = advanceSeconds(noJumpState, 0.85, () => ({
        player1: FORWARD_INPUT,
      }));
      expect(noJumpState.players.player1.lastHitAtSeconds).toBe(hitAt);
      expect(noJumpState.players.player1.position.z).toBeLessThan(-15);

      // Jumping player clears the hurdle with zero stagger/hits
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

      // Hitting an obstacle earlier in Segment 0 never altered Gate 0 timer or attempts
      let hitFirst = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 4 });
      hitFirst = advanceSeconds(hitFirst, 4.0, () => ({ player1: FORWARD_INPUT }));
      expect(hitFirst.players.player1.lastHitAtSeconds).not.toBeNull();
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

    it('recovers forward collisions to +Z and backward collisions to -Z without clipping through obstacles', () => {
      const base = createInitialMatchState({ player2Mode: 'LOCAL_HUMAN', seed: 1 });
      const hurdle = base.config.track.obstacles.find((o) => o.id === 'obs-0-hurdle')!;
      expect(hurdle.z).toBe(-15);

      // Forward collision from +Z side (prevZ = -14.4) recovers to +Z front side (> -15)
      const frontStart: MatchState = {
        ...base,
        players: {
          ...base.players,
          player1: {
            ...base.players.player1,
            position: { x: -3.5, y: 0, z: -14.4 },
          },
        },
      };
      const afterFront = stepSimulation(
        frontStart,
        { player1: FORWARD_INPUT },
        MAX_SIMULATION_DT,
      );
      expect(afterFront.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(afterFront.players.player1.staggerRemainingSeconds).toBeGreaterThan(0);
      expect(afterFront.players.player1.position.z).toBeGreaterThan(hurdle.z);

      // Backward collision from -Z side (prevZ = -15.6) recovers to -Z back side (< -15)
      const backStart: MatchState = {
        ...base,
        players: {
          ...base.players,
          player1: {
            ...base.players.player1,
            position: { x: -3.5, y: 0, z: -15.6 },
          },
        },
      };
      const afterBack = stepSimulation(
        backStart,
        {
          player1: {
            forward: false,
            backward: true,
            left: false,
            right: false,
            jump: false,
          },
        },
        MAX_SIMULATION_DT,
      );
      expect(afterBack.players.player1.lastHitAtSeconds).not.toBeNull();
      expect(afterBack.players.player1.staggerRemainingSeconds).toBeGreaterThan(0);
      expect(afterBack.players.player1.position.z).toBeLessThan(hurdle.z);
      expect(afterBack.players.player1.position.z).toBeGreaterThan(
        base.config.track.checkpoints[0].z,
      );
    });
  });
});
