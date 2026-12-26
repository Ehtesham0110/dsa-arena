import { describe, expect, it, vi } from 'vitest';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import { createMatchStore } from './matchStore';
import type { KeyboardEventTarget } from './matchStore';

const TEST_PUZZLE: PuzzleDefinition = {
  id: 'bridge-test-puzzle',
  category: 'COMPLEXITY',
  topic: 'Arrays',
  difficulty: 'easy',
  question: 'What is the time complexity of array index access?',
  options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
  correctOptionIndex: 0,
  explanation: 'Array indexing computes a direct memory offset in O(1) time.',
  timeLimitSeconds: 10,
};

function createMockEventTarget(): KeyboardEventTarget & {
  emit: (type: 'keydown' | 'keyup' | 'blur', event?: unknown) => void;
  listenerCount: (type: 'keydown' | 'keyup' | 'blur') => number;
} {
  const map: Record<'keydown' | 'keyup' | 'blur', Set<(event: unknown) => void>> = {
    keydown: new Set(),
    keyup: new Set(),
    blur: new Set(),
  };

  return {
    addEventListener(type, listener) {
      map[type].add(listener);
    },
    removeEventListener(type, listener) {
      map[type].delete(listener);
    },
    emit(type, event = {}) {
      for (const listener of [...map[type]]) {
        listener(event);
      }
    },
    listenerCount(type) {
      return map[type].size;
    },
  };
}

describe('Step 3: Simulation-to-UI Bridge (matchStore)', () => {
  it('initializes with sanitized UI and render snapshots without exposing answer keys', () => {
    const store = createMatchStore({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
      seed: 42,
    });

    const ui = store.getUiSnapshot();
    const render = store.getRenderSnapshot();

    expect(ui.status).toBe('RACING');
    expect(ui.player2Mode).toBe('AUTO_RIVAL');
    expect(ui.checkpointCount).toBe(5);
    expect(ui.winnerId).toBeNull();
    expect(ui.players.player1.position.z).toBe(0);
    expect(ui.players.player1.progress).toBe(0);
    expect(ui.players.player1.activePuzzle).toBeNull();
    expect(ui.players.player1.lastUnlockedCheckpoint).toBeNull();

    // Ensure memoized reference stability when state has not changed
    expect(store.getUiSnapshot()).toBe(ui);
    expect(store.getRenderSnapshot()).toBe(render);
    expect(store.renderRef.current).toBe(render);

    // Ensure neither UI nor render snapshots expose answer keys
    expect(JSON.stringify(ui)).not.toContain('correctOptionIndex');
    expect(JSON.stringify(render)).not.toContain('correctOptionIndex');
    expect(JSON.stringify(render)).not.toContain('explanation');

    // Re-initialize with different mode
    const reinit = store.initialize({
      player2Mode: 'LOCAL_HUMAN',
      checkpointCount: 5,
      puzzlePool: [TEST_PUZZLE],
    });
    expect(reinit.player2Mode).toBe('LOCAL_HUMAN');
    expect(reinit.checkpointCount).toBe(5);
  });

  it('updates renderRef at 60 FPS while throttling continuous HUD notifications and skipping idle notifications', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      uiUpdateIntervalSeconds: 0.1,
    });

    const listener = vi.fn();
    store.subscribe(listener);

    // Idle 60 FPS steps produce 0 notifications
    for (let i = 0; i < 60; i += 1) {
      store.step(1 / 60);
    }
    expect(listener).not.toHaveBeenCalled();

    // Invalid or non-positive dt is safely ignored
    store.step(0);
    store.step(-0.5);
    store.step(Number.NaN);
    expect(listener).not.toHaveBeenCalled();

    // Moving Player 1 at 60 FPS for 1 second (~60 steps) updates renderRef every frame
    // while notifying subscribers at ~10 Hz (not 60 times)
    store.setKeyState('KeyW', true);
    let lastZ = store.renderRef.current.players.player1.position.z;
    for (let i = 0; i < 60; i += 1) {
      store.step(1 / 60);
      const nextZ = store.renderRef.current.players.player1.position.z;
      expect(nextZ).toBeLessThan(lastZ);
      lastZ = nextZ;
    }

    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(11);
    expect(store.getUiSnapshot().players.player1.progress).toBeGreaterThan(0);
  });

  it('supports unsubscription and does not notify after unsubscribe', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });

    const listenerA = vi.fn();
    const listenerB = vi.fn();
    const unsubA = store.subscribe(listenerA);
    store.subscribe(listenerB);

    store.setPlayer2Mode('AUTO_RIVAL');
    expect(listenerA).toHaveBeenCalledTimes(1);
    expect(listenerB).toHaveBeenCalledTimes(1);

    unsubA();
    unsubA(); // idempotent

    store.setPlayer2Mode('LOCAL_HUMAN');
    expect(listenerA).toHaveBeenCalledTimes(1);
    expect(listenerB).toHaveBeenCalledTimes(2);
  });

  it('handles answer submissions, rejects duplicates without spurious notifications, and keeps players independent', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });

    const listener = vi.fn();
    store.subscribe(listener);

    // Submitting before checkpoint is rejected with no state change or notification
    const early = store.submitAnswer('player1', 0);
    expect(early.accepted).toBe(false);
    expect(early.reason).toBe('NOT_AT_CHECKPOINT');
    expect(listener).not.toHaveBeenCalled();

    // Drive both players to checkpoint (jumping over solid Hurdle 1 at z = -15)
    store.setKeyState('w', true);
    store.setKeyState('ArrowUp', true);
    for (let i = 0; i < 80; i += 1) {
      const snapRender = store.getRenderSnapshot();
      store.setKeyState(
        'Space',
        snapRender.players.player1.isGrounded &&
          snapRender.players.player1.position.z <= -13 &&
          snapRender.players.player1.position.z >= -16,
      );
      store.setKeyState(
        'ShiftRight',
        snapRender.players.player2.isGrounded &&
          snapRender.players.player2.position.z <= -13 &&
          snapRender.players.player2.position.z >= -16,
      );
      store.step(0.05);
    }
    store.setKeyState('Space', false);
    store.setKeyState('ShiftRight', false);

    const atCheckpointUi = store.getUiSnapshot();
    expect(atCheckpointUi.players.player1.status).toBe('AT_CHECKPOINT');
    expect(atCheckpointUi.players.player2.status).toBe('AT_CHECKPOINT');
    expect(atCheckpointUi.players.player1.activePuzzle).not.toBeNull();
    expect('correctOptionIndex' in (atCheckpointUi.players.player1.activePuzzle as object)).toBe(
      false,
    );
    expect('explanation' in (atCheckpointUi.players.player1.activePuzzle as object)).toBe(
      false,
    );

    listener.mockClear();

    // Wrong answer for Player 1 deducts 1 heart, starts 0.75s cooldown, keeps Player 1 locked, notifies immediately
    const wrong = store.submitAnswer('player1', 2);
    expect(wrong.accepted).toBe(true);
    expect(wrong.correct).toBe(false);
    expect(wrong.snapshot.players.player1.status).toBe('AT_CHECKPOINT');
    expect(wrong.snapshot.players.player1.attempts).toBe(1);
    expect(wrong.snapshot.players.player1.hearts).toBe(2);
    expect(wrong.snapshot.players.player1.feedback.kind).toBe('INCORRECT');
    expect(listener).toHaveBeenCalledTimes(1);

    // Duplicate wrong answer is rejected without notifying or deducting extra hearts
    const dupWrong = store.submitAnswer('player1', 2);
    expect(dupWrong.accepted).toBe(false);
    expect(dupWrong.reason).toBe('DUPLICATE_SUBMISSION');
    expect(dupWrong.snapshot.players.player1.hearts).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);

    // Submitting another option during 0.75s cooldown is rejected safely
    const duringCooldown = store.submitAnswer('player1', 0);
    expect(duringCooldown.accepted).toBe(false);
    expect(duringCooldown.reason).toBe('COOLDOWN_ACTIVE');

    // Wait out 0.75s cooldown, then submit correct answer
    for (let i = 0; i < 16; i += 1) {
      store.step(0.05);
    }

    // Correct answer unlocks ONLY Player 1; Player 2 stays locked independently
    const right = store.submitAnswer('player1', 0);
    expect(right.accepted).toBe(true);
    expect(right.correct).toBe(true);
    expect(right.unlockedCheckpointIndex).toBe(0);
    expect(right.snapshot.players.player1.status).toBe('RACING');
    expect(right.snapshot.players.player1.checkpoints[0].status).toBe('UNLOCKED');
    expect(right.snapshot.players.player2.status).toBe('AT_CHECKPOINT');
    expect(right.snapshot.players.player2.checkpoints[0].status).toBe('LOCKED');
    expect(right.snapshot.players.player2.attempts).toBe(0);
    expect(listener).toHaveBeenCalled();
  });

  it('prevents keyboard input from bypassing locked checkpoints', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });
    const target = createMockEventTarget();
    const detach = store.attachKeyboardListeners(target);

    expect(target.listenerCount('keydown')).toBe(1);
    expect(target.listenerCount('keyup')).toBe(1);
    expect(target.listenerCount('blur')).toBe(1);

    const preventDefault = vi.fn();
    target.emit('keydown', { code: 'KeyW', key: 'w' });
    target.emit('keydown', { code: 'ArrowUp', key: 'ArrowUp', preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);

    // Advance to checkpoint z = -30 while holding W and ArrowUp (and clearing Hurdle 1)
    for (let i = 0; i < 100; i += 1) {
      const r = store.getRenderSnapshot();
      store.setKeyState(
        'Space',
        r.players.player1.isGrounded &&
          r.players.player1.position.z <= -13 &&
          r.players.player1.position.z >= -16,
      );
      store.setKeyState(
        'ShiftRight',
        r.players.player2.isGrounded &&
          r.players.player2.position.z <= -13 &&
          r.players.player2.position.z >= -16,
      );
      store.step(0.05);
    }

    const snap = store.getUiSnapshot();
    expect(snap.players.player1.status).toBe('AT_CHECKPOINT');
    expect(snap.players.player1.position.z).toBe(-30);
    expect(snap.players.player2.status).toBe('AT_CHECKPOINT');
    expect(snap.players.player2.position.z).toBe(-30);

    // S / ArrowDown activate slide (not backward motion)
    target.emit('keydown', { code: 'KeyS', key: 's' });
    target.emit('keydown', { code: 'ArrowDown', key: 'ArrowDown', preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(store.getInputs().player1.slide).toBe(true);
    expect(store.getInputs().player2.slide).toBe(true);

    // Window blur releases held keys cleanly
    target.emit('blur');
    expect(store.getInputs()).toEqual({
      player1: { forward: false, slide: false, left: false, right: false, jump: false },
      player2: { forward: false, slide: false, left: false, right: false, jump: false },
    });

    detach();
    expect(target.listenerCount('keydown')).toBe(0);
    expect(target.listenerCount('keyup')).toBe(0);
    expect(target.listenerCount('blur')).toBe(0);
  });

  it('switches Player 2 mode cleanly and ignores redundant mode calls', () => {
    const store = createMatchStore({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
    });

    const listener = vi.fn();
    store.subscribe(listener);

    // Setting same mode triggers no notification
    store.setPlayer2Mode('AUTO_RIVAL');
    expect(listener).not.toHaveBeenCalled();

    // Switching to LOCAL_HUMAN notifies once
    const localSnap = store.setPlayer2Mode('LOCAL_HUMAN');
    expect(localSnap.player2Mode).toBe('LOCAL_HUMAN');
    expect(localSnap.players.player2.label).toBe('Player 2');
    expect(listener).toHaveBeenCalledTimes(1);

    // Switching back to AUTO_RIVAL lets Auto-Rival move independently
    store.setPlayer2Mode('AUTO_RIVAL');
    expect(listener).toHaveBeenCalledTimes(2);
    store.step(0.05);
    expect(store.renderRef.current.players.player2.position.z).toBeLessThan(0);
  });

  it('resets all player, timer, winner, and held input state via reset()', () => {
    const store = createMatchStore({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });

    store.setKeyState('KeyW', true);
    for (let i = 0; i < 120; i += 1) {
      const p1 = store.getRenderSnapshot().players.player1;
      store.setKeyState(
        'Space',
        p1.isGrounded && p1.position.z <= -13 && p1.position.z >= -16,
      );
      store.step(0.05);
    }
    store.setKeyState('Space', false);
    store.submitAnswer('player1', 0);
    for (let i = 0; i < 140; i += 1) {
      const r = store.getRenderSnapshot();
      const p1 = r.players.player1;
      const staticObs = r.track.obstacles.find(
        (o) =>
          o.kind !== 'MOVING_BARRIER' &&
          o.z < p1.position.z &&
          p1.position.z - o.z < 3.6,
      );
      const movingObs = r.track.obstacles.find(
        (o) =>
          o.kind === 'MOVING_BARRIER' &&
          o.z < p1.position.z &&
          p1.position.z - o.z < 3.6,
      );
      store.step(0.05, {
        player1: {
          forward: true,
          slide: staticObs?.kind === 'OVERHEAD_BARRIER',
          left: movingObs !== undefined,
          right: false,
          jump: p1.isGrounded && staticObs?.kind === 'STATIC_HURDLE',
        },
      });
      if (store.getUiSnapshot().status === 'FINISHED') break;
    }

    const finished = store.getUiSnapshot();
    expect(finished.status).toBe('FINISHED');
    expect(finished.winnerId).toBe('player1');

    const listener = vi.fn();
    store.subscribe(listener);

    const resetSnap = store.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(resetSnap.status).toBe('RACING');
    expect(resetSnap.winnerId).toBeNull();
    expect(resetSnap.elapsedSeconds).toBe(0);
    expect(resetSnap.players.player1.position.z).toBe(0);
    expect(resetSnap.players.player1.status).toBe('RACING');
    expect(resetSnap.players.player1.attempts).toBe(0);
    expect(resetSnap.players.player1.timeRemainingSeconds).toBe(10);
    expect(resetSnap.players.player1.feedback.kind).toBe('NONE');
    expect(store.getInputs().player1.forward).toBe(false);
  });

  it('prevents accidental state mutation across snapshots and engine state', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });

    const initialUi = store.getUiSnapshot();
    const initialRender = store.getRenderSnapshot();

    // Mutate cloned snapshot objects aggressively (simulating buggy consumer code)
    (initialUi.players.player1.position as { z: number }).z = -999;
    (initialUi.track as { finishZ: number }).finishZ = -1;
    (initialRender.players.player1.position as { x: number }).x = 999;

    // Step simulation and verify engine state was completely unaffected
    store.setKeyState('KeyW', true);
    store.step(0.05);

    const nextUi = store.getUiSnapshot();
    expect(nextUi.players.player1.position.z).toBeCloseTo(-0.55);
    expect(nextUi.players.player1.position.x).toBe(-3.5);
    expect(nextUi.track.finishZ).toBe(-185);
  });

  it('exposes lastUnlockedCheckpoint banner across Gates 1-5 and restores all 5 gates on reset', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });

    const stepPlayer1Cleanly = () => {
      const r = store.getRenderSnapshot();
      const p1 = r.players.player1;
      const obstacles = r.track.obstacles;
      const staticObs = obstacles.find(
        (o) =>
          o.kind !== 'MOVING_BARRIER' &&
          o.z < p1.position.z &&
          p1.position.z - o.z < 3.6,
      );
      const movingObs = obstacles.find(
        (o) =>
          o.kind === 'MOVING_BARRIER' &&
          o.z < p1.position.z &&
          p1.position.z - o.z < 3.6,
      );
      store.step(0.05, {
        player1: {
          forward: true,
          slide: staticObs?.kind === 'OVERHEAD_BARRIER',
          left: movingObs !== undefined,
          right: false,
          jump: p1.isGrounded && staticObs?.kind === 'STATIC_HURDLE',
        },
      });
    };

    for (let gate = 0; gate < 5; gate += 1) {
      for (let i = 0; i < 120; i += 1) {
        if (store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
          break;
        }
        stepPlayer1Cleanly();
      }
      expect(store.getUiSnapshot().players.player1.status).toBe('AT_CHECKPOINT');
      expect(store.getUiSnapshot().players.player1.currentCheckpointIndex).toBe(gate);

      const res = store.submitAnswer('player1', 0);
      expect(res.correct).toBe(true);
      expect(res.snapshot.players.player1.status).toBe('RACING');
      expect(res.snapshot.players.player1.lastUnlockedCheckpoint).toEqual({
        checkpointIndex: gate,
        message: 'Correct! Gate unlocked.',
        explanation: TEST_PUZZLE.explanation,
      });
    }

    for (let i = 0; i < 140; i += 1) {
      if (store.getUiSnapshot().status === 'FINISHED') break;
      stepPlayer1Cleanly();
    }
    expect(store.getUiSnapshot().status).toBe('FINISHED');

    const reset = store.reset();
    expect(reset.checkpointCount).toBe(5);
    expect(reset.players.player1.lastUnlockedCheckpoint).toBeNull();
    expect(reset.players.player1.checkpoints.every((c) => c.status === 'LOCKED')).toBe(true);
  });

  it('binds Space (Player 1) and ShiftRight (Player 2) jumps and exposes vertical/stagger state via renderRef without spurious UI notifications', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
    });
    const target = createMockEventTarget();
    const detach = store.attachKeyboardListeners(target);
    const uiListener = vi.fn();
    store.subscribe(uiListener);

    const spacePrevent = vi.fn();
    target.emit('keydown', { code: 'Space', key: ' ', preventDefault: spacePrevent });
    target.emit('keydown', { code: 'ShiftRight', key: 'Shift' });
    expect(spacePrevent).toHaveBeenCalledTimes(1);
    expect(store.getInputs().player1.jump).toBe(true);
    expect(store.getInputs().player2.jump).toBe(true);

    // Step 1 frame -> both players jump vertically in renderRef, zero immediate HUD spam
    store.step(0.05);
    expect(store.renderRef.current.players.player1.isGrounded).toBe(false);
    expect(store.renderRef.current.players.player1.position.y).toBeGreaterThan(0);
    expect(store.renderRef.current.players.player2.isGrounded).toBe(false);
    expect(store.renderRef.current.players.player2.position.y).toBeGreaterThan(0);
    expect(uiListener).not.toHaveBeenCalled();

    // Release jump keys & clear on blur
    target.emit('keyup', { code: 'Space', key: ' ' });
    target.emit('keyup', { code: 'ShiftRight', key: 'Shift' });
    expect(store.getInputs().player1.jump).toBe(false);
    expect(store.getInputs().player2.jump).toBe(false);

    detach();
  });

  it('finalizes completedAt immediately on 3-heart elimination in submitAnswer and supports same-tick DRAW via submitTickAnswers', () => {
    let clockMs = 10_000;
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      getTimestamp: () => {
        clockMs += 1000;
        return new Date(clockMs).toISOString();
      },
    });

    // Advance both players to Gate 1
    for (let i = 0; i < 80; i += 1) {
      const r = store.getRenderSnapshot();
      store.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player1.isGrounded && r.players.player1.position.z <= -13 && r.players.player1.position.z >= -16,
        },
        player2: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player2.isGrounded && r.players.player2.position.z <= -13 && r.players.player2.position.z >= -16,
        },
      });
      if (
        store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT' &&
        store.getUiSnapshot().players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
    }

    // 3 wrong answers on different options -> 3rd eliminates player1 immediately inside submitAnswer
    store.submitAnswer('player1', 1);
    for (let i = 0; i < 16; i += 1) store.step(0.05);
    store.submitAnswer('player1', 2);
    for (let i = 0; i < 16; i += 1) store.step(0.05);
    const elim = store.submitAnswer('player1', 3);

    expect(elim.accepted).toBe(true);
    expect(elim.eliminated).toBe(true);
    expect(elim.snapshot.status).toBe('FINISHED');
    expect(elim.snapshot.finishReason).toBe('ELIMINATION');
    expect(elim.snapshot.winnerId).toBe('player2');
    expect(elim.snapshot.completedAt).not.toBeNull();
    expect(elim.snapshot.players.player1.hearts).toBe(0);
    expect(elim.snapshot.players.player1.status).toBe('ELIMINATED');

    // Reset generates fresh seed and supports simultaneous same-tick DRAW via submitTickAnswers
    const resetUi = store.reset();
    expect(resetUi.players.player1.hearts).toBe(3);
    expect(resetUi.completedAt).toBeNull();

    for (let i = 0; i < 80; i += 1) {
      const r = store.getRenderSnapshot();
      store.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player1.isGrounded && r.players.player1.position.z <= -13 && r.players.player1.position.z >= -16,
        },
        player2: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player2.isGrounded && r.players.player2.position.z <= -13 && r.players.player2.position.z >= -16,
        },
      });
      if (
        store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT' &&
        store.getUiSnapshot().players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
    }

    store.submitTickAnswers({ player1: 1, player2: 1 });
    for (let i = 0; i < 16; i += 1) store.step(0.05);
    store.submitTickAnswers({ player1: 2, player2: 2 });
    for (let i = 0; i < 16; i += 1) store.step(0.05);
    const drawRes = store.submitTickAnswers({ player1: 3, player2: 3 });

    expect(drawRes.snapshot.status).toBe('FINISHED');
    expect(drawRes.snapshot.finishReason).toBe('DRAW');
    expect(drawRes.snapshot.winnerId).toBeNull();
    expect(drawRes.snapshot.completedAt).not.toBeNull();
    expect(drawRes.snapshot.players.player1.hearts).toBe(0);
    expect(drawRes.snapshot.players.player2.hearts).toBe(0);
  });

  it('avoids repeating puzzles across consecutive initialize() calls without explicit seed', () => {
    const store = createMatchStore();
    const first = store.initialize({ checkpointCount: 5, adaptiveDifficulty: { explicitDifficulty: 'easy' } });
    const firstIds = first.checkpointPuzzles.map((p) => p.id);

    const second = store.initialize({ checkpointCount: 5, adaptiveDifficulty: { explicitDifficulty: 'easy' } });
    const secondIds = second.checkpointPuzzles.map((p) => p.id);

    expect(second.seed).not.toBe(first.seed);
    expect(secondIds.some((id) => firstIds.includes(id))).toBe(false);
  });
});
