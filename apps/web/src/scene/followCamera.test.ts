import { describe, expect, it } from 'vitest';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import { createMatchStore } from '../bridge/matchStore';
import {
  BASE_CAMERA_FOV,
  COLLISION_IMPULSE_DURATION_SECONDS,
  MAX_CAMERA_BANK_RADIANS,
  UNLOCK_BOOST_DURATION_SECONDS,
  createCameraMotionState,
  createOvertakeTrackerState,
  stepCinematicCameraState,
  stepOvertakeTracker,
} from './cinematicFeedback';

const TEST_POOL = OFFLINE_AI_PUZZLES.slice(0, 5);

describe('Milestone 4.4C: Cinematic Camera & Competitive Feedback', () => {
  it('follows localPlayerId = player1 and player2 with acceleration pullback and lateral weave in AUTO_RIVAL', () => {
    for (const localPlayerId of ['player1', 'player2'] as const) {
      const store = createMatchStore({
        localPlayerId,
        player2Mode: 'AUTO_RIVAL',
        adaptiveDifficulty: { explicitDifficulty: 'easy' },
        puzzlePool: TEST_POOL,
        seed: 7,
      });

      let camState = createCameraMotionState();
      const idleStep = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 0);
      camState = idleStep.nextState;
      expect(idleStep.targets.shouldSnap).toBe(true);
      expect(idleStep.targets.targetFov).toBeCloseTo(BASE_CAMERA_FOV, 2);

      // Move target slot rightward & forward (in AUTO_RIVAL, pass inputOverrides so P2/P1 sprint clearly)
      for (let i = 0; i < 20; i++) {
        store.step(0.05, {
          [localPlayerId]: {
            forward: true,
            backward: false,
            left: false,
            right: true,
            jump: false,
          },
        });
        const res = stepCinematicCameraState(camState, store.renderRef.current, 0.05, (i + 1) * 0.05);
        camState = res.nextState;
      }

      const movedRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 1.05);
      expect(movedRes.targets.shouldSnap).toBe(false);
      // Acceleration widens FOV slightly and pulls chase framing comfortably
      expect(movedRes.targets.targetFov).toBeGreaterThan(BASE_CAMERA_FOV);
      if (localPlayerId === 'player1') {
        expect(movedRes.targets.cameraPosition.x).toBeLessThan(0);
      } else {
        expect(movedRes.targets.cameraPosition.x).toBeGreaterThan(0);
      }
    }
  });

  it('uses shared adaptive framing in LOCAL_2_PLAYER so both lanes stay visible even across large gaps', () => {
    const store = createMatchStore({
      localPlayerId: 'player1',
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: TEST_POOL,
      seed: 14,
    });

    let camState = createCameraMotionState();
    const startRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 0);
    camState = startRes.nextState;
    // Start symmetrical between P1 (-3.5) and P2 (+3.5) -> near center X = 0
    expect(Math.abs(startRes.targets.cameraPosition.x)).toBeLessThan(0.25);

    // Advance ONLY Player 1 ~22m down the bridge (jumping Hurdle 1) while Player 2 waits near start
    for (let i = 0; i < 40; i++) {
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
      const stepRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, (i + 1) * 0.05);
      camState = stepRes.nextState;
    }

    const gapRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 2.05);
    const p2Z = store.renderRef.current.players.player2.position.z;
    const p1Z = store.renderRef.current.players.player1.position.z;
    const gap = Math.abs(p2Z - p1Z);
    expect(gap).toBeGreaterThan(15);
    // Camera pulls well behind the trailing racer (P2) and centers across both lanes
    expect(gapRes.targets.cameraPosition.z).toBeGreaterThan(p2Z + 12);
    expect(gapRes.targets.cameraPosition.y).toBeGreaterThan(6.5);
    expect(gapRes.targets.targetFov).toBeGreaterThan(BASE_CAMERA_FOV + 2);
    expect(Math.abs(gapRes.targets.lookAt.x)).toBeLessThan(0.5);
  });

  it('transitions smoothly at checkpoints, triggers restrained collision recovery, and snaps cleanly on rematch reset', () => {
    const store = createMatchStore({
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: TEST_POOL,
      seed: 10,
    });

    let camState = createCameraMotionState();
    camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 0).nextState;

    // 1. Deliberately hit Hurdle 1 to verify restrained collision damping & recovery
    store.setPlayerInput('player1', { forward: true });
    let hitObserved = false;
    let peakCollisionImpulse = 0;
    for (let i = 0; i < 50; i++) {
      store.step(0.05);
      const res = stepCinematicCameraState(camState, store.renderRef.current, 0.05, (i + 1) * 0.05);
      camState = res.nextState;
      if (camState.collisionImpulseRemaining > 0) {
        hitObserved = true;
        peakCollisionImpulse = Math.max(peakCollisionImpulse, camState.collisionImpulseRemaining);
      }
      if (store.renderRef.current.players.player1.invulnerableRemainingSeconds > 0 && camState.collisionImpulseRemaining === 0) {
        break;
      }
    }
    expect(hitObserved).toBe(true);
    expect(peakCollisionImpulse).toBeLessThanOrEqual(COLLISION_IMPULSE_DURATION_SECONDS);
    // Settled cleanly before recovery finishes
    expect(camState.collisionImpulseRemaining).toBe(0);

    // 2. Continue to Gate 1 (AT_CHECKPOINT) by jumping over Hurdle 1 and verify checkpoint focus rises
    for (let i = 0; i < 120; i++) {
      const p1 = store.getRenderSnapshot().players.player1;
      store.setPlayerInput('player1', {
        forward: true,
        jump: p1.isGrounded && p1.staggerRemainingSeconds <= 0 && p1.position.z <= -13 && p1.position.z >= -17,
      });
      store.step(0.05);
      camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 3 + i * 0.05).nextState;
      if (store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT' && i > 40) {
        break;
      }
    }
    store.setPlayerInput('player1', { forward: false, jump: false });
    // Pump a few frames at checkpoint to measure smooth checkpoint focus blend
    for (let i = 0; i < 20; i++) {
      camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 10 + i * 0.05).nextState;
    }
    expect(store.getUiSnapshot().players.player1.status).toBe('AT_CHECKPOINT');
    expect(camState.checkpointFocus).toBeGreaterThan(0.8);

    // 3. Solve Gate 1 -> boost surge triggers without losing control
    const activeId = store.getUiSnapshot().players.player1.activePuzzle!.id;
    const puzzle = TEST_POOL.find((p) => p.id === activeId)!;
    store.submitAnswer('player1', puzzle.correctOptionIndex);
    const unlockRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 12.0);
    camState = unlockRes.nextState;
    expect(camState.unlockBoostRemaining).toBeCloseTo(UNLOCK_BOOST_DURATION_SECONDS, 4);

    // 4. Finish celebration camera response & clean rematch reset
    for (let i = 0; i < 600; i++) {
      const p1Render = store.getRenderSnapshot().players.player1;
      const obstacles = store.getRenderSnapshot().track.obstacles;
      const upcoming = obstacles.find(
        (o) =>
          o.z < p1Render.position.z &&
          p1Render.position.z - o.z < 3.6 &&
          o.kind !== 'MOVING_BARRIER',
      );
      const moving = obstacles.find(
        (o) =>
          o.kind === 'MOVING_BARRIER' &&
          o.z < p1Render.position.z &&
          p1Render.position.z - o.z < 3.6,
      );
      store.step(0.05, {
        player1: {
          forward: true,
          slide: upcoming?.kind === 'OVERHEAD_BARRIER',
          left: moving !== undefined,
          right: false,
          jump: p1Render.isGrounded && upcoming?.kind === 'STATIC_HURDLE',
        },
      });
      if (store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
        const pid = store.getUiSnapshot().players.player1.activePuzzle!.id;
        const puz = TEST_POOL.find((p) => p.id === pid)!;
        store.submitAnswer('player1', puz.correctOptionIndex);
      }
      if (store.getRenderSnapshot().status === 'FINISHED') break;
    }
    expect(store.getRenderSnapshot().status).toBe('FINISHED');
    const preFinishCam = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 13.0);
    camState = preFinishCam.nextState;
    for (let i = 0; i < 20; i++) {
      camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 13.1 + i * 0.05).nextState;
    }
    const postFinishCam = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 14.2);
    expect(postFinishCam.nextState.finishFocus).toBeGreaterThan(0.8);
    expect(postFinishCam.targets.cameraPosition.y).toBeGreaterThan(preFinishCam.targets.cameraPosition.y);
    expect(postFinishCam.targets.targetFov).toBeGreaterThan(preFinishCam.targets.targetFov);

    // 5. Rematch reset snaps camera immediately back to start framing with cleared filters
    store.reset();
    const resetRes = stepCinematicCameraState(postFinishCam.nextState, store.renderRef.current, 0.05, 14.25);
    expect(resetRes.targets.shouldSnap).toBe(true);
    expect(resetRes.nextState.checkpointFocus).toBe(0);
    expect(resetRes.nextState.finishFocus).toBe(0);
    expect(resetRes.nextState.collisionImpulseRemaining).toBe(0);
    expect(resetRes.nextState.unlockBoostRemaining).toBe(0);
    expect(resetRes.targets.cameraPosition.z).toBeCloseTo(9.4, 1);

    // Existing keyboard controls remain unchanged
    const inputs = store.getInputs();
    expect(inputs.player1.forward).toBe(false);
    expect(inputs.player2.forward).toBe(false);
  });

  it('detects authentic lead overtakes with deadband hysteresis and clears on reset', () => {
    let overtake = createOvertakeTrackerState();

    // Small start-line variation (< 2.6m) must NOT establish false overtake spam
    overtake = stepOvertakeTracker(overtake, -1.0, -0.5, 0.1, 0.1);
    expect(overtake.leader).toBe('TIED');
    expect(overtake.activeBanner).toBeNull();

    // Player 2 pulls clearly ahead (> 2.6m): sets initial leader without false "overtake" banner
    overtake = stepOvertakeTracker(overtake, -10, -14, 1.5, 0.1);
    expect(overtake.leader).toBe('player2');
    expect(overtake.activeBanner).toBeNull();

    // Player 1 surges past Player 2 (> 2.6m lead): genuine OVERTAKE fires for P1!
    overtake = stepOvertakeTracker(overtake, -35, -30, 3.8, 0.1);
    expect(overtake.leader).toBe('player1');
    expect(overtake.activeBanner?.overtakenBy).toBe('player1');

    // Reset clears banner immediately
    overtake = stepOvertakeTracker(overtake, 0, 0, 0, 0.05);
    expect(overtake.leader).toBe('TIED');
    expect(overtake.activeBanner).toBeNull();
  });

  it('tracks curved heading, fall look-down framing, and respawn snap on full 685m course', () => {
    const store = createMatchStore({
      courseProfile: 'full',
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: TEST_POOL,
      seed: 33,
    });

    let camState = createCameraMotionState();
    const startCam = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 0);
    camState = startCam.nextState;

    // Sprint forward through the first right curve (arcZ ~ -60)
    for (let i = 0; i < 120; i++) {
      store.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false, jump: false },
      });
      camState = stepCinematicCameraState(
        camState,
        store.renderRef.current,
        0.05,
        (i + 1) * 0.05,
      ).nextState;
    }

    const curvedCam = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 6.05);
    const p1World = store.renderRef.current.players.player1.worldPosition;
    // Camera world X/Z follows the curved track right turn rather than hovering near X = -3.5
    expect(curvedCam.targets.lookAt.x).toBeGreaterThan(2);
    expect(Math.hypot(curvedCam.targets.lookAt.x - p1World.x, curvedCam.targets.lookAt.z - p1World.z)).toBeLessThan(20);

    // Compare grounded vs falling camera framing at the SAME gap arc coordinate
    const gapPlatform = store.renderRef.current.track.platforms.find((p) => p.hasGapAfter)!;
    const groundedAtGapSnapshot = {
      ...store.renderRef.current,
      players: {
        ...store.renderRef.current.players,
        player1: {
          ...store.renderRef.current.players.player1,
          position: { x: -3.5, y: 0, z: gapPlatform.endZ - 1.5 },
          fallPhase: 'NONE' as const,
        },
      },
    };
    const groundedAtGapCam = stepCinematicCameraState(camState, groundedAtGapSnapshot, 0.05, 6.4);
    const gapSnapshot = {
      ...groundedAtGapSnapshot,
      players: {
        ...groundedAtGapSnapshot.players,
        player1: {
          ...groundedAtGapSnapshot.players.player1,
          position: { x: -3.5, y: -3.2, z: gapPlatform.endZ - 1.5 },
          fallPhase: 'FALLING' as const,
        },
      },
    };
    const fallingCam = stepCinematicCameraState(groundedAtGapCam.nextState, gapSnapshot, 0.05, 6.5);
    expect(fallingCam.targets.cameraPosition.y).toBeGreaterThan(groundedAtGapCam.targets.cameraPosition.y);
    expect(fallingCam.targets.lookAt.y).toBeLessThan(groundedAtGapCam.targets.lookAt.y);

    // Jump > 8m back onto start platform simulates respawn snap
    const respawnSnapshot = {
      ...store.renderRef.current,
      players: {
        ...store.renderRef.current.players,
        player1: {
          ...store.renderRef.current.players.player1,
          position: { x: -3.5, y: 0, z: 0 },
          fallPhase: 'NONE' as const,
        },
      },
    };
    const respawnCam = stepCinematicCameraState(fallingCam.nextState, respawnSnapshot, 0.05, 6.6);
    expect(respawnCam.targets.shouldSnap).toBe(true);
    expect(respawnCam.nextState.respawnSettleRemaining).toBeGreaterThan(0);
  });

  it('applies bounded curved banking, jump-arc widening, and Giant Clock Arena elevated framing cleanly', () => {
    const store = createMatchStore({
      courseProfile: 'full',
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: TEST_POOL,
      seed: 77,
    });

    let camState = createCameraMotionState();
    camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 0).nextState;

    // 1. High-speed curved sprint produces smooth bounded horizon bank & jump arc widens FOV
    let maxObservedBank = 0;
    for (let i = 0; i < 80; i++) {
      store.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false, jump: false },
      });
      const stepRes = stepCinematicCameraState(
        camState,
        store.renderRef.current,
        0.05,
        (i + 1) * 0.05,
      );
      camState = stepRes.nextState;
      maxObservedBank = Math.max(maxObservedBank, Math.abs(stepRes.targets.bankRadians));
    }
    expect(maxObservedBank).toBeGreaterThan(0.002);
    expect(maxObservedBank).toBeLessThanOrEqual(MAX_CAMERA_BANK_RADIANS);

    const preJumpRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 4.05);
    camState = preJumpRes.nextState;
    for (let i = 0; i < 5; i++) {
      store.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false, jump: i === 0 },
      });
      camState = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 4.1 + i * 0.05).nextState;
    }
    const airborneRes = stepCinematicCameraState(camState, store.renderRef.current, 0.05, 4.4);
    expect(airborneRes.nextState.jumpArcFocus).toBeGreaterThan(0.2);
    expect(airborneRes.targets.targetFov).toBeGreaterThan(preJumpRes.targets.targetFov);

    // 2. Approaching Giant Clock Arena (plat-1-clock) elevates camera & widens FOV without hub clipping
    const clockPlat = store.renderRef.current.track.platforms.find((p) => p.style === 'CLOCK_ARENA')!;
    const clockCenterZ = (clockPlat.startZ + clockPlat.endZ) * 0.5;
    const approachSnapshot = {
      ...store.renderRef.current,
      players: {
        ...store.renderRef.current.players,
        player1: {
          ...store.renderRef.current.players.player1,
          position: { x: -3.5, y: 0, z: clockPlat.startZ + 6 },
          velocityZ: -11,
          isGrounded: true,
          fallPhase: 'NONE' as const,
        },
      },
    };
    let clockCamState = createCameraMotionState();
    clockCamState = stepCinematicCameraState(clockCamState, approachSnapshot, 0.05, 0).nextState;
    for (let i = 0; i < 15; i++) {
      clockCamState = stepCinematicCameraState(clockCamState, approachSnapshot, 0.05, 0.05 * (i + 1)).nextState;
    }
    const clockRes = stepCinematicCameraState(clockCamState, approachSnapshot, 0.05, 1.0);
    expect(clockRes.nextState.clockArenaFocus).toBeGreaterThan(0.9);
    // Elevated safely above the 1.65m central hub & widens view to show giant rotating arms across both lanes
    expect(clockRes.targets.cameraPosition.y).toBeGreaterThan(7.0);
    expect(clockRes.targets.targetFov).toBeGreaterThan(BASE_CAMERA_FOV + 4.5);
    expect(Math.hypot(clockRes.targets.cameraPosition.z - clockCenterZ, 0)).toBeGreaterThan(10);
  });

  it('keeps local player camera strictly independent of remote opponent movement in ONLINE_HUMAN mode', () => {
    for (const localPlayerId of ['player1', 'player2'] as const) {
      const remotePlayerId = localPlayerId === 'player1' ? 'player2' : 'player1';
      const baseStore = createMatchStore({
        courseProfile: 'full',
        localPlayerId,
        player2Mode: 'ONLINE_HUMAN',
        adaptiveDifficulty: { explicitDifficulty: 'medium' },
        puzzlePool: TEST_POOL,
        seed: 55,
      });

      const baseSnap = baseStore.renderRef.current;
      const wildOpponentSnap = {
        ...baseSnap,
        players: {
          ...baseSnap.players,
          [remotePlayerId]: {
            ...baseSnap.players[remotePlayerId],
            position: { x: localPlayerId === 'player1' ? 5.2 : -5.2, y: 1.5, z: -320 },
            velocityZ: -11,
          },
        },
      };

      const camA = stepCinematicCameraState(createCameraMotionState(), baseSnap, 0.05, 0.5);
      const camB = stepCinematicCameraState(createCameraMotionState(), wildOpponentSnap, 0.05, 0.5);

      expect(camA.targets.cameraPosition).toEqual(camB.targets.cameraPosition);
      expect(camA.targets.lookAt).toEqual(camB.targets.lookAt);
      expect(camA.targets.targetFov).toBe(camB.targets.targetFov);
      expect(camA.targets.bankRadians).toBe(camB.targets.bankRadians);
    }
  });
});
