import { describe, expect, it } from 'vitest';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import { createTrackConfig } from '@dsa-arena/shared';
import { createMatchStore } from '../bridge/matchStore';
import {
  FINISH_CELEBRATION_DURATION_SECONDS,
  GATE_BURST_DURATION_SECONDS,
  GATE_CLOSED_BARRIER_Y,
  GATE_OPEN_BARRIER_Y,
  PATHWAY_WAVE_DURATION_SECONDS,
  createFinishCelebrationState,
  createGateAnimationState,
  createLanePathwayState,
  evaluatePathwayGlowAtZ,
  getTrackRenderKey,
  stepFinishCelebrationState,
  stepGateAnimationState,
  stepLanePathwayState,
} from './raceAnimations';
import { syncTrackConfigIfChanged } from './ArenaCanvas';

const SOLVABLE_POOL = OFFLINE_AI_PUZZLES.slice(0, 5);

describe('Milestone 4.4B: Interactive World & Dynamic Race Animations', () => {
  it('never triggers gate, pathway, or finish animations while checkpoints remain LOCKED and match is RACING', () => {
    const track = createTrackConfig(5);
    let gate = createGateAnimationState(0);
    let lane = createLanePathwayState('player1', track);
    let finish = createFinishCelebrationState();

    for (let i = 0; i < 40; i++) {
      const t = i * 0.05;
      gate = stepGateAnimationState(gate, 'LOCKED', 0.05, t);
      lane = stepLanePathwayState(
        lane,
        ['LOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED'],
        0.05,
        t,
      );
      finish = stepFinishCelebrationState(
        finish,
        {
          matchStatus: 'RACING',
          winnerId: null,
          player1Status: 'RACING',
          player2Status: 'RACING',
        },
        0.05,
      );
    }

    expect(gate.isUnlocked).toBe(false);
    expect(gate.barrierY).toBe(GATE_CLOSED_BARRIER_Y);
    expect(gate.burstActive).toBe(false);
    expect(gate.burstTriggerCount).toBe(0);
    expect(gate.crystalProgress.every((p) => p === 0)).toBe(true);
    expect(gate.runePulse).toBe(0);

    expect(lane.segments.every((seg) => !seg.activated && seg.triggerCount === 0)).toBe(true);
    expect(evaluatePathwayGlowAtZ(lane, -45)).toBe(0);

    expect(finish.celebrationActive).toBe(false);
    expect(finish.triggerCount).toBe(0);
  });

  it('progressively illuminates gate crystals, opens barrier, fires burst once per unlock, and resets cleanly', () => {
    let gate = createGateAnimationState(0);

    // Unlock checkpoint 0
    gate = stepGateAnimationState(gate, 'UNLOCKED', 0.05, 1.0);
    expect(gate.isUnlocked).toBe(true);
    expect(gate.burstActive).toBe(true);
    expect(gate.burstTriggerCount).toBe(1);

    // Mid-cascade (at ~0.20s): earlier crystals lead later ones sequentially
    for (let i = 0; i < 3; i++) {
      gate = stepGateAnimationState(gate, 'UNLOCKED', 0.05, 1.05 + i * 0.05);
    }
    expect(gate.crystalProgress[0]).toBeGreaterThan(gate.crystalProgress[3]);
    expect(gate.barrierY).toBeGreaterThan(GATE_CLOSED_BARRIER_Y);

    // After full cascade & burst duration: all crystals full, barrier raised, burst extinguished, NO duplicate trigger
    for (let i = 0; i < 30; i++) {
      gate = stepGateAnimationState(gate, 'UNLOCKED', 0.05, 1.2 + i * 0.05);
    }
    expect(gate.crystalProgress.every((p) => p === 1)).toBe(true);
    expect(gate.barrierY).toBeGreaterThan(GATE_OPEN_BARRIER_Y - 0.1);
    expect(gate.burstActive).toBe(false);
    expect(gate.burstTriggerCount).toBe(1);

    // Rematch reset transitions back to LOCKED cleanly without spurious burst
    for (let i = 0; i < 30; i++) {
      gate = stepGateAnimationState(gate, 'LOCKED', 0.05, 3.0 + i * 0.05);
    }
    expect(gate.isUnlocked).toBe(false);
    expect(gate.barrierY).toBe(GATE_CLOSED_BARRIER_Y);
    expect(gate.burstActive).toBe(false);
    expect(gate.burstTriggerCount).toBe(1);

    // Re-unlocking in next match triggers cleanly a second time
    gate = stepGateAnimationState(gate, 'UNLOCKED', 0.05, 5.0);
    expect(gate.burstActive).toBe(true);
    expect(gate.burstTriggerCount).toBe(2);
    expect(GATE_BURST_DURATION_SECONDS).toBeGreaterThan(0.5);
  });

  it('activates only the solving player’s gate and pathway wave in LOCAL_2_PLAYER mode without affecting opponent', () => {
    const store = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: SOLVABLE_POOL,
      seed: 12,
    });
    const track = store.getRenderSnapshot().track;

    let p1Gate0 = createGateAnimationState(0);
    let p2Gate0 = createGateAnimationState(0);
    let p1Path = createLanePathwayState('player1', track);
    let p2Path = createLanePathwayState('player2', track);

    // Drive Player 1 only to Gate 1 (jumping solid Hurdle 1 at z = -15)
    for (let i = 0; i < 200; i++) {
      const p1 = store.getRenderSnapshot().players.player1;
      store.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: p1.isGrounded && p1.position.z <= -13 && p1.position.z >= -16,
        },
      });
      if (store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
        break;
      }
    }
    expect(store.getUiSnapshot().players.player1.status).toBe('AT_CHECKPOINT');
    expect(store.getUiSnapshot().players.player2.status).toBe('RACING');

    // Before answering, both gates and lanes remain inactive
    const beforeUnlock = store.getRenderSnapshot();
    p1Gate0 = stepGateAnimationState(p1Gate0, beforeUnlock.players.player1.checkpointStatuses[0], 0.05, beforeUnlock.elapsedSeconds);
    p2Gate0 = stepGateAnimationState(p2Gate0, beforeUnlock.players.player2.checkpointStatuses[0], 0.05, beforeUnlock.elapsedSeconds);
    expect(p1Gate0.isUnlocked).toBe(false);
    expect(p2Gate0.isUnlocked).toBe(false);

    // Player 1 solves Gate 1 using the actual puzzle answer from SOLVABLE_POOL
    const activeId = store.getUiSnapshot().players.player1.activePuzzle!.id;
    const p1Puzzle = SOLVABLE_POOL.find((p) => p.id === activeId)!;
    const res = store.submitAnswer('player1', p1Puzzle.correctOptionIndex);
    expect(res.accepted).toBe(true);
    expect(res.correct).toBe(true);

    // Step animation partway through pathway wave (~0.45s < PATHWAY_WAVE_DURATION_SECONDS)
    for (let i = 0; i < 9; i++) {
      const render = store.getRenderSnapshot();
      const t = render.elapsedSeconds + i * 0.05;
      p1Gate0 = stepGateAnimationState(p1Gate0, render.players.player1.checkpointStatuses[0], 0.05, t);
      p2Gate0 = stepGateAnimationState(p2Gate0, render.players.player2.checkpointStatuses[0], 0.05, t);
      p1Path = stepLanePathwayState(p1Path, render.players.player1.checkpointStatuses, 0.05, t);
      p2Path = stepLanePathwayState(p2Path, render.players.player2.checkpointStatuses, 0.05, t);
    }

    // Player 1's Gate 1 and segment 1 pathway are energized while Player 2 stays completely untouched
    expect(p1Gate0.isUnlocked).toBe(true);
    expect(p1Gate0.burstTriggerCount).toBe(1);
    expect(p1Path.segments[0].activated).toBe(true);
    expect(p1Path.segments[0].triggerCount).toBe(1);
    expect(p1Path.segments[0].waveProgress).toBeGreaterThan(0.3);
    expect(p1Path.segments[0].waveProgress).toBeLessThan(1);
    expect(evaluatePathwayGlowAtZ(p1Path, -32)).toBeGreaterThan(0.3);
    // Downstream segment 2 (Gate 2 -> Gate 3) must remain dark until Gate 2 unlocks
    expect(evaluatePathwayGlowAtZ(p1Path, -75)).toBe(0);

    expect(p2Gate0.isUnlocked).toBe(false);
    expect(p2Gate0.burstTriggerCount).toBe(0);
    expect(p2Path.segments[0].activated).toBe(false);
    expect(p2Path.segments[0].triggerCount).toBe(0);
    expect(evaluatePathwayGlowAtZ(p2Path, -32)).toBe(0);
    expect(PATHWAY_WAVE_DURATION_SECONDS).toBeGreaterThan(0.5);
  });

  it('drives authentic opponent gate/pathway response in AUTO_RIVAL mode across P1 & P2 perspectives', () => {
    for (const localPlayerId of ['player1', 'player2'] as const) {
      const store = createMatchStore({
        player2Mode: 'AUTO_RIVAL',
        localPlayerId,
        adaptiveDifficulty: { explicitDifficulty: 'easy' },
        puzzlePool: SOLVABLE_POOL,
        autoRival: {
          speedFactor: 0.95,
          accuracy: 1,
          minThinkSeconds: 0.2,
          maxThinkSeconds: 0.3,
        },
        seed: 5,
      });
      const track = store.getRenderSnapshot().track;

      let p2Gate0 = createGateAnimationState(0);
      let p1Gate0 = createGateAnimationState(0);
      let p2Path = createLanePathwayState('player2', track);

      // Stand idle on localPlayer side while Auto-Rival races and unlocks Gate 1 independently
      for (let i = 0; i < 400; i++) {
        store.step(0.05);
        const render = store.getRenderSnapshot();
        p1Gate0 = stepGateAnimationState(p1Gate0, render.players.player1.checkpointStatuses[0], 0.05, render.elapsedSeconds);
        p2Gate0 = stepGateAnimationState(p2Gate0, render.players.player2.checkpointStatuses[0], 0.05, render.elapsedSeconds);
        p2Path = stepLanePathwayState(p2Path, render.players.player2.checkpointStatuses, 0.05, render.elapsedSeconds);
        if (render.players.player2.checkpointStatuses[0] === 'UNLOCKED') {
          break;
        }
      }

      expect(store.getRenderSnapshot().players.player2.checkpointStatuses[0]).toBe('UNLOCKED');
      expect(p2Gate0.isUnlocked).toBe(true);
      expect(p2Gate0.burstTriggerCount).toBe(1);
      expect(p2Path.segments[0].activated).toBe(true);
      // Player 1 never moved so P1 Gate 1 remains locked under both localPlayerId settings
      expect(store.getRenderSnapshot().players.player1.checkpointStatuses[0]).toBe('LOCKED');
      expect(p1Gate0.isUnlocked).toBe(false);
    }
  });

  it('triggers Finish Citadel celebration once when crossing finish line, animates without frozen timer, and preserves track physics bounds', () => {
    const store = createMatchStore({
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: SOLVABLE_POOL,
      autoRival: {
        speedFactor: 0.95,
        accuracy: 1,
        minThinkSeconds: 0.1,
        maxThinkSeconds: 0.15,
      },
      seed: 3,
    });

    const track = store.getRenderSnapshot().track;
    // Track geometry and collision bounds stay strictly unchanged from M4.4A/M4.3
    expect(track.laneCenters.player1).toBe(-3.5);
    expect(track.laneCenters.player2).toBe(3.5);
    expect(track.laneHalfWidth).toBe(1.8);
    expect(track.checkpoints.map((c) => c.z)).toEqual([-30, -60, -90, -120, -150]);
    expect(track.finishZ).toBe(-185);

    // Run until Auto-Rival wins the 5-gate race (observing real physics & collisions along the way)
    for (let i = 0; i < 2000; i++) {
      store.step(0.05);
      if (store.getRenderSnapshot().status === 'FINISHED') {
        break;
      }
    }

    const finishedRender = store.getRenderSnapshot();
    expect(finishedRender.status).toBe('FINISHED');
    expect(finishedRender.winnerId).toBe('player2');
    expect(finishedRender.players.player2.status).toBe('FINISHED');

    // Step Finish Citadel celebration using frame deltas after match status is FINISHED
    let finish = createFinishCelebrationState();
    finish = stepFinishCelebrationState(
      finish,
      {
        matchStatus: finishedRender.status,
        winnerId: finishedRender.winnerId,
        player1Status: finishedRender.players.player1.status,
        player2Status: finishedRender.players.player2.status,
      },
      0.05,
    );
    expect(finish.celebrationActive).toBe(true);
    expect(finish.triggerCount).toBe(1);
    expect(finish.winnerId).toBe('player2');

    // Subsequent frames advance celebrationProgress smoothly WITHOUT duplicate triggers
    const steps = Math.ceil(FINISH_CELEBRATION_DURATION_SECONDS / 0.05);
    for (let i = 0; i < steps; i++) {
      finish = stepFinishCelebrationState(
        finish,
        {
          matchStatus: finishedRender.status,
          winnerId: finishedRender.winnerId,
          player1Status: finishedRender.players.player1.status,
          player2Status: finishedRender.players.player2.status,
        },
        0.05,
      );
    }
    expect(finish.celebrationProgress).toBe(1);
    expect(finish.triggerCount).toBe(1);

    // Resetting match resets celebration and enables clean re-trigger on rematch
    store.reset();
    const resetRender = store.getRenderSnapshot();
    finish = stepFinishCelebrationState(
      finish,
      {
        matchStatus: resetRender.status,
        winnerId: resetRender.winnerId,
        player1Status: resetRender.players.player1.status,
        player2Status: resetRender.players.player2.status,
      },
      0.05,
    );
    expect(finish.celebrationActive).toBe(false);
    expect(finish.winnerId).toBeNull();
  });

  it('updates rendered obstacle layout key when rematch seed changes while staying referentially stable during match frames', () => {
    const trackSeedA = createTrackConfig(5, 101);
    const clonedSeedA = createTrackConfig(5, 101);
    const trackSeedB = createTrackConfig(5, 202);

    // Identical track startZ, finishZ, and checkpoints across seeds,
    // yet obstacle configuration differs deterministically by seed
    expect(trackSeedA.startZ).toBe(trackSeedB.startZ);
    expect(trackSeedA.finishZ).toBe(trackSeedB.finishZ);
    expect(trackSeedA.checkpoints).toEqual(trackSeedB.checkpoints);
    expect(trackSeedA.obstacles).not.toEqual(trackSeedB.obstacles);

    // Cloned snapshot during normal racing frames preserves exact prev reference (no spurious remounts)
    expect(getTrackRenderKey(trackSeedA)).toBe(getTrackRenderKey(clonedSeedA));
    expect(syncTrackConfigIfChanged(trackSeedA, clonedSeedA)).toBe(trackSeedA);

    // Different seeded obstacle layouts produce distinct keys and return the updated TrackConfig
    expect(getTrackRenderKey(trackSeedA)).not.toBe(getTrackRenderKey(trackSeedB));
    expect(syncTrackConfigIfChanged(trackSeedA, trackSeedB)).toBe(trackSeedB);

    // End-to-end via matchStore: step keeps track referentially stable; seeded rematch updates it
    const store = createMatchStore({ seed: 101, player2Mode: 'LOCAL_HUMAN' });
    const initialTrack = store.getUiSnapshot().track;
    store.step(0.05, {
      player1: { forward: true, slide: false, left: false, right: false, jump: false },
    });
    const steppedTrack = store.getUiSnapshot().track;
    expect(syncTrackConfigIfChanged(initialTrack, steppedTrack)).toBe(initialTrack);

    const rematchTrack = store.reset({ seed: 202 }).track;
    expect(rematchTrack.obstacles).not.toEqual(initialTrack.obstacles);
    expect(syncTrackConfigIfChanged(initialTrack, rematchTrack)).toBe(rematchTrack);
  });

  it('includes courseProfile, curve bounds, platforms, and sweeper parameters in getTrackRenderKey', () => {
    const compactTrack = createTrackConfig({ checkpointCount: 5, seed: 77, courseProfile: 'compact' });
    const fullTrack = createTrackConfig({ checkpointCount: 5, seed: 77, courseProfile: 'full' });

    expect(getTrackRenderKey(compactTrack)).not.toBe(getTrackRenderKey(fullTrack));
    expect(getTrackRenderKey(fullTrack)).toBe(
      getTrackRenderKey(createTrackConfig({ checkpointCount: 5, seed: 77, courseProfile: 'full' })),
    );

    // Verify fullTrack contains narrowed SKY_BRIDGE, broken-road CLOCK_ARENA disc, and COURSE_CENTER sweeper
    const hasNarrowBridge = fullTrack.platforms.some(
      (p) => p.style === 'SKY_BRIDGE' && (p.halfWidth ?? fullTrack.laneHalfWidth) < fullTrack.laneHalfWidth,
    );
    const hasClockArena = fullTrack.platforms.some(
      (p) => p.style === 'CLOCK_ARENA' && p.shape === 'CIRCLE',
    );
    const hasCenterSweeper = fullTrack.obstacles.some(
      (o) => o.kind === 'ROTATING_SWEEPER' && o.sweeperSpace === 'COURSE_CENTER',
    );
    expect(hasNarrowBridge).toBe(true);
    expect(hasClockArena).toBe(true);
    expect(hasCenterSweeper).toBe(true);
  });
});
