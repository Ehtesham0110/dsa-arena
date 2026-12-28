import { evaluateCourseFrame } from '@dsa-arena/shared';
import type { PlayerId } from '@dsa-arena/shared';
import type { MatchRenderSnapshot } from '../bridge/matchStore';

export type RaceLeader = PlayerId | 'TIED';

export interface OvertakeTrackerState {
  readonly leader: RaceLeader;
  readonly hasEstablishedLeader: boolean;
  readonly activeBanner: {
    readonly overtakenBy: PlayerId;
    readonly remainingSeconds: number;
  } | null;
}

export const OVERTAKE_DEADBAND_Z = 2.6; // ~1.4% track length hysteresis
export const OVERTAKE_BANNER_DURATION_SECONDS = 2.0;

export function createOvertakeTrackerState(): OvertakeTrackerState {
  return {
    leader: 'TIED',
    hasEstablishedLeader: false,
    activeBanner: null,
  };
}

/**
 * Detects genuine lead swaps between Player 1 and Player 2 with hysteresis
 * so tiny start-line velocity differences never spam overtake alerts.
 */
export function stepOvertakeTracker(
  prev: OvertakeTrackerState,
  p1Z: number,
  p2Z: number,
  elapsedSeconds: number,
  dt: number,
): OvertakeTrackerState {
  const clampedDt = Math.max(0, Math.min(dt, 0.1));

  // Reset cleanly on match restart
  if (elapsedSeconds < 0.05 && p1Z > -1 && p2Z > -1) {
    if (prev.leader === 'TIED' && !prev.hasEstablishedLeader && !prev.activeBanner) {
      return prev;
    }
    return createOvertakeTrackerState();
  }

  let banner = prev.activeBanner
    ? prev.activeBanner.remainingSeconds - clampedDt > 0
      ? {
          overtakenBy: prev.activeBanner.overtakenBy,
          remainingSeconds: prev.activeBanner.remainingSeconds - clampedDt,
        }
      : null
    : null;

  // Smaller Z is further forward (-Z racing direction)
  const leadGapZ = p2Z - p1Z; // > 0 when player1 is ahead
  let nextLeader = prev.leader;
  let hasEstablishedLeader = prev.hasEstablishedLeader;

  if (leadGapZ >= OVERTAKE_DEADBAND_Z) {
    if (prev.hasEstablishedLeader && prev.leader === 'player2') {
      banner = {
        overtakenBy: 'player1',
        remainingSeconds: OVERTAKE_BANNER_DURATION_SECONDS,
      };
    }
    nextLeader = 'player1';
    hasEstablishedLeader = true;
  } else if (leadGapZ <= -OVERTAKE_DEADBAND_Z) {
    if (prev.hasEstablishedLeader && prev.leader === 'player1') {
      banner = {
        overtakenBy: 'player2',
        remainingSeconds: OVERTAKE_BANNER_DURATION_SECONDS,
      };
    }
    nextLeader = 'player2';
    hasEstablishedLeader = true;
  }

  if (
    nextLeader === prev.leader &&
    hasEstablishedLeader === prev.hasEstablishedLeader &&
    banner === prev.activeBanner
  ) {
    return prev;
  }

  return {
    leader: nextLeader,
    hasEstablishedLeader,
    activeBanner: banner,
  };
}

export interface CameraMotionState {
  readonly initializedForPlayer: PlayerId | null;
  readonly initializedMode: MatchRenderSnapshot['player2Mode'] | null;
  readonly lastElapsedSeconds: number;
  readonly lastLocalZ: number;
  readonly lastLocalHitAt: number | null;
  readonly lastLocalLandedAt: number | null;
  readonly lastLocalRespawnedAt: number | null;
  readonly lastLocalUnlockedCount: number;
  readonly smoothedSpeedRatio: number;
  readonly smoothedLateralOffset: number;
  readonly smoothedCurveBiasX: number;
  readonly smoothedBankRadians: number;
  readonly jumpArcFocus: number;
  readonly clockArenaFocus: number;
  readonly checkpointFocus: number;
  readonly finishFocus: number;
  readonly collisionImpulseRemaining: number;
  readonly unlockBoostRemaining: number;
  readonly landingSettleRemaining: number;
  readonly respawnSettleRemaining: number;
}

export interface CinematicCameraTargets {
  readonly localPlayerId: PlayerId;
  readonly opponentId: PlayerId;
  readonly shouldSnap: boolean;
  readonly cameraPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly lookAt: { readonly x: number; readonly y: number; readonly z: number };
  readonly targetFov: number;
  readonly bankRadians: number;
  readonly zDelta: number;
}

export const BASE_CAMERA_FOV = 55;
export const COLLISION_IMPULSE_DURATION_SECONDS = 0.24;
export const UNLOCK_BOOST_DURATION_SECONDS = 0.65;
export const LANDING_SETTLE_DURATION_SECONDS = 0.24;
export const RESPAWN_SETTLE_DURATION_SECONDS = 0.45;
export const MAX_CAMERA_BANK_RADIANS = 0.045;

export function createCameraMotionState(): CameraMotionState {
  return {
    initializedForPlayer: null,
    initializedMode: null,
    lastElapsedSeconds: 0,
    lastLocalZ: 0,
    lastLocalHitAt: null,
    lastLocalLandedAt: null,
    lastLocalRespawnedAt: null,
    lastLocalUnlockedCount: 0,
    smoothedSpeedRatio: 0,
    smoothedLateralOffset: 0,
    smoothedCurveBiasX: 0,
    smoothedBankRadians: 0,
    jumpArcFocus: 0,
    clockArenaFocus: 0,
    checkpointFocus: 0,
    finishFocus: 0,
    collisionImpulseRemaining: 0,
    unlockBoostRemaining: 0,
    landingSettleRemaining: 0,
    respawnSettleRemaining: 0,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function countUnlocked(statuses: readonly string[]): number {
  let count = 0;
  for (const s of statuses) {
    if (s === 'UNLOCKED') count += 1;
  }
  return count;
}

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function evaluateClockArenaFocusTarget(
  track: MatchRenderSnapshot['track'],
  minPlayerZ: number,
  maxPlayerZ: number,
): number {
  for (const plat of track.platforms) {
    if (plat.style !== 'CLOCK_ARENA') continue;
    // Engage approaching the broken entry edge (+12m before startZ) through the exit bridge landing (-5m past endZ)
    const enterZ = plat.startZ + 12;
    const exitZ = plat.endZ - 5;
    if (minPlayerZ <= enterZ && maxPlayerZ >= exitZ) {
      return 1;
    }
  }
  return 0;
}

/**
 * Pure M4.4C / M4.6.4 Sonic-style third-person & shared-2P camera solver:
 * - Single-player (`AUTO_RIVAL` for P1 or P2): speed-responsive chase pullback & FOV,
 *   curve-anticipation lookahead + restrained turn banking, jump/gap arc widening,
 *   landing settle compression, vertical fall tracking, respawn settle, and Giant Clock Arena framing.
 * - `LOCAL_2_PLAYER` (`LOCAL_HUMAN`): adaptive dual-lane framing keeping both P1 and P2
 *   visible symmetrically with Giant Clock Arena clearance and zero clipping.
 */
export function stepCinematicCameraState(
  prev: CameraMotionState,
  render: MatchRenderSnapshot,
  dt: number,
  clockSeconds: number,
): { readonly nextState: CameraMotionState; readonly targets: CinematicCameraTargets } {
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  const localPlayerId = render.localPlayerId;
  const opponentId: PlayerId = localPlayerId === 'player1' ? 'player2' : 'player1';
  const localPlayer = render.players[localPlayerId];
  const opponent = render.players[opponentId];
  const isLocalTwoPlayer = render.player2Mode === 'LOCAL_HUMAN';

  const unlockedCount = countUnlocked(localPlayer.checkpointStatuses);
  const eitherUnlockedNow = isLocalTwoPlayer
    ? countUnlocked(render.players.player1.checkpointStatuses) +
      countUnlocked(render.players.player2.checkpointStatuses)
    : unlockedCount;

  // Respawn teleports the player backward (+Z) to the start or last solved checkpoint
  const isRespawnSnap =
    localPlayer.position.z - prev.lastLocalZ > 8 &&
    prev.initializedForPlayer === localPlayerId;

  const isMatchReset =
    (render.elapsedSeconds < prev.lastElapsedSeconds - 0.05) ||
    (render.elapsedSeconds < 0.1 && prev.lastLocalZ < -2 && localPlayer.position.z > -1.5);

  const shouldSnap =
    prev.initializedForPlayer !== localPlayerId ||
    prev.initializedMode !== render.player2Mode ||
    isMatchReset ||
    isRespawnSnap;

  const smoothFactor = 1 - Math.exp(-8 * clampedDt);
  const slowFactor = 1 - Math.exp(-4.5 * clampedDt);
  const bankFactor = 1 - Math.exp(-6.2 * clampedDt);

  const forwardSpeed = Math.max(1, render.track.forwardSpeed);
  const rawSpeedRatio = clamp(-localPlayer.velocityZ / forwardSpeed, -0.35, 1.15);
  const smoothedSpeedRatio = shouldSnap
    ? rawSpeedRatio
    : lerp(prev.smoothedSpeedRatio, rawSpeedRatio, smoothFactor);

  const laneCenter = render.track.laneCenters[localPlayerId];
  const rawLateral = isLocalTwoPlayer
    ? (render.players.player1.position.x - render.track.laneCenters.player1 +
        render.players.player2.position.x - render.track.laneCenters.player2) *
      0.22
    : clamp(localPlayer.position.x - laneCenter, -1.8, 1.8) * 0.36;
  const smoothedLateralOffset = shouldSnap
    ? rawLateral
    : lerp(prev.smoothedLateralOffset, rawLateral, smoothFactor);

  // Curve turn-rate anticipation & restrained Sonic-style horizon roll
  const refArcZ = isLocalTwoPlayer
    ? (render.players.player1.position.z + render.players.player2.position.z) * 0.5
    : localPlayer.position.z;
  const headingNow = evaluateCourseFrame(render.track, refArcZ, 0, 0).headingRadians;
  const headingAhead = evaluateCourseFrame(render.track, refArcZ - 10, 0, 0).headingRadians;
  const headingDelta = normalizeAngleDelta(headingAhead - headingNow);
  const speedWeight = clamp(smoothedSpeedRatio, 0, 1.1);
  const isLocalFallingNow = !isLocalTwoPlayer && localPlayer.fallPhase !== 'NONE';
  const rawCurveBiasX = render.track.curve
    ? clamp(-headingDelta * 3.8 * speedWeight, -1.15, 1.15)
    : 0;
  const rawBankRadians =
    render.track.curve && !isLocalFallingNow && render.status === 'RACING'
      ? clamp(-headingDelta * 0.22 * speedWeight, -MAX_CAMERA_BANK_RADIANS, MAX_CAMERA_BANK_RADIANS)
      : 0;
  const smoothedCurveBiasX = shouldSnap
    ? rawCurveBiasX
    : lerp(prev.smoothedCurveBiasX, rawCurveBiasX, slowFactor);
  const smoothedBankRadians = shouldSnap
    ? rawBankRadians
    : lerp(prev.smoothedBankRadians, rawBankRadians, bankFactor);

  // Subtle focus elevation when player is stopped answering a checkpoint puzzle
  const targetCheckpointFocus = isLocalTwoPlayer
    ? localPlayer.status === 'AT_CHECKPOINT' && opponent.status === 'AT_CHECKPOINT'
      ? 0.55
      : 0
    : localPlayer.status === 'AT_CHECKPOINT'
      ? 1
      : 0;
  const checkpointFocus = shouldSnap
    ? targetCheckpointFocus
    : lerp(prev.checkpointFocus, targetCheckpointFocus, slowFactor);

  const targetFinishFocus = render.status === 'FINISHED' ? 1 : 0;
  const finishFocus = shouldSnap
    ? targetFinishFocus
    : lerp(prev.finishFocus, targetFinishFocus, slowFactor);

  // Airborne jump-arc framing (widen lookahead slightly over gaps without jitter)
  const targetJumpArc =
    !isLocalTwoPlayer &&
    !localPlayer.isGrounded &&
    localPlayer.fallPhase === 'NONE' &&
    render.status === 'RACING'
      ? clamp(Math.max(0.25, localPlayer.position.y * 0.55), 0, 1)
      : 0;
  const jumpArcFocus = shouldSnap
    ? targetJumpArc
    : lerp(prev.jumpArcFocus, targetJumpArc, smoothFactor);

  // Giant Broken-Road Clock Arena elevated cinematic framing
  const minZForArena = isLocalTwoPlayer
    ? Math.min(render.players.player1.position.z, render.players.player2.position.z)
    : localPlayer.position.z;
  const maxZForArena = isLocalTwoPlayer
    ? Math.max(render.players.player1.position.z, render.players.player2.position.z)
    : localPlayer.position.z;
  const targetClockArenaFocus = evaluateClockArenaFocusTarget(
    render.track,
    minZForArena,
    maxZForArena,
  );
  const clockArenaFocus = shouldSnap
    ? targetClockArenaFocus
    : lerp(prev.clockArenaFocus, targetClockArenaFocus, slowFactor);

  const newHit =
    !shouldSnap &&
    localPlayer.lastHitAtSeconds !== null &&
    localPlayer.lastHitAtSeconds !== prev.lastLocalHitAt;
  const collisionImpulseRemaining = shouldSnap
    ? 0
    : newHit
      ? COLLISION_IMPULSE_DURATION_SECONDS
      : Math.max(0, prev.collisionImpulseRemaining - clampedDt);

  const newLanding =
    !shouldSnap &&
    localPlayer.isGrounded &&
    localPlayer.lastLandedAtSeconds !== null &&
    localPlayer.lastLandedAtSeconds !== prev.lastLocalLandedAt;
  const landingSettleRemaining = shouldSnap
    ? 0
    : newLanding
      ? LANDING_SETTLE_DURATION_SECONDS
      : Math.max(0, prev.landingSettleRemaining - clampedDt);

  const newRespawn =
    isRespawnSnap ||
    (!isMatchReset &&
      localPlayer.lastRespawnedAtSeconds !== null &&
      localPlayer.lastRespawnedAtSeconds !== prev.lastLocalRespawnedAt);
  const respawnSettleRemaining = isMatchReset
    ? 0
    : newRespawn
      ? RESPAWN_SETTLE_DURATION_SECONDS
      : Math.max(0, prev.respawnSettleRemaining - clampedDt);

  const newUnlock = !shouldSnap && eitherUnlockedNow > prev.lastLocalUnlockedCount;
  const unlockBoostRemaining = shouldSnap
    ? 0
    : newUnlock
      ? UNLOCK_BOOST_DURATION_SECONDS
      : Math.max(0, prev.unlockBoostRemaining - clampedDt);

  const hitRatio = collisionImpulseRemaining / COLLISION_IMPULSE_DURATION_SECONDS;
  // Heavily damped subtle impact dip (max ~0.085m, never jarring shake)
  const impactOffsetY =
    hitRatio > 0 ? -Math.sin(hitRatio * Math.PI) * 0.085 : 0;
  const impactOffsetX =
    hitRatio > 0 ? Math.sin(clockSeconds * 52) * 0.055 * hitRatio : 0;

  const landRatio = landingSettleRemaining / LANDING_SETTLE_DURATION_SECONDS;
  const landingDipY =
    landRatio > 0 ? -Math.sin(landRatio * Math.PI) * 0.13 : 0;

  const respawnRatio = respawnSettleRemaining / RESPAWN_SETTLE_DURATION_SECONDS;
  const respawnWave = respawnRatio > 0 ? Math.sin(respawnRatio * Math.PI * 0.5) : 0;

  const unlockWave =
    unlockBoostRemaining > 0
      ? Math.sin((1 - unlockBoostRemaining / UNLOCK_BOOST_DURATION_SECONDS) * Math.PI)
      : 0;

  const zDelta = localPlayer.position.z - opponent.position.z; // > 0 if opponent ahead (-Z)

  if (isLocalTwoPlayer) {
    const p1Pos = render.players.player1.position;
    const p2Pos = render.players.player2.position;
    const leadZ = Math.min(p1Pos.z, p2Pos.z);
    const trailZ = Math.max(p1Pos.z, p2Pos.z);
    const gap = Math.max(0, trailZ - leadZ);

    // Frame symmetrically along the actual curved road tangent, pulling back to keep both lanes & Giant Clock visible
    const midX = lerp((p1Pos.x + p2Pos.x) * 0.25 + smoothedLateralOffset, 0, clockArenaFocus * 0.35);
    const extraBack = Math.min(gap * 0.44, 13.5) + clockArenaFocus * 2.4;
    const extraUp = Math.min(gap * 0.22, 5.0) + clockArenaFocus * 2.85;
    const camArcZ = trailZ + 10.2 + extraBack + unlockWave * 0.5 + finishFocus * 1.8;
    const lookBlendZ = lerp(trailZ, leadZ, 0.48) - 7.8 - clockArenaFocus * 2.6;
    const lookArcZ = lerp(
      lookBlendZ - extraBack * 0.22,
      render.track.finishZ - 2.5,
      finishFocus * 0.45,
    );
    const winnerX =
      render.winnerId === 'player2'
        ? render.track.laneCenters.player2
        : render.winnerId === 'player1'
          ? render.track.laneCenters.player1
          : 0;
    const lookLateralX = lerp(
      lerp((p1Pos.x + p2Pos.x) * 0.18 + smoothedCurveBiasX * 0.45, 0, clockArenaFocus * 0.55),
      winnerX * 0.25,
      finishFocus,
    );

    const camCurvePos = evaluateCourseFrame(
      render.track,
      camArcZ,
      midX + impactOffsetX * 0.5,
      5.55 + extraUp - checkpointFocus * 0.1 + finishFocus * 1.1 + impactOffsetY,
    ).worldPosition;
    const lookCurvePos = evaluateCourseFrame(
      render.track,
      lookArcZ,
      lookLateralX,
      1.38 + checkpointFocus * 0.35 + finishFocus * 0.8 + clockArenaFocus * 0.25,
    ).worldPosition;

    return {
      nextState: {
        initializedForPlayer: localPlayerId,
        initializedMode: render.player2Mode,
        lastElapsedSeconds: render.elapsedSeconds,
        lastLocalZ: localPlayer.position.z,
        lastLocalHitAt: localPlayer.lastHitAtSeconds,
        lastLocalLandedAt: localPlayer.lastLandedAtSeconds,
        lastLocalRespawnedAt: localPlayer.lastRespawnedAtSeconds,
        lastLocalUnlockedCount: eitherUnlockedNow,
        smoothedSpeedRatio,
        smoothedLateralOffset,
        smoothedCurveBiasX,
        smoothedBankRadians,
        jumpArcFocus,
        clockArenaFocus,
        checkpointFocus,
        finishFocus,
        collisionImpulseRemaining,
        unlockBoostRemaining,
        landingSettleRemaining,
        respawnSettleRemaining,
      },
      targets: {
        localPlayerId,
        opponentId,
        shouldSnap,
        cameraPosition: camCurvePos,
        lookAt: lookCurvePos,
        targetFov:
          BASE_CAMERA_FOV +
          Math.min(gap * 0.18, 4.5) +
          clockArenaFocus * 3.2 +
          unlockWave * 1.1 +
          finishFocus * 1.6,
        bankRadians: smoothedBankRadians * 0.45,
        zDelta,
      },
    };
  }

  // Single-player / Perspective Mode (`AUTO_RIVAL` or strictly independent `ONLINE_HUMAN`)
  const isOnlineMode = render.player2Mode === 'ONLINE_HUMAN';
  const absGap = isOnlineMode ? 0 : Math.abs(zDelta);
  const gapExtraBack = isOnlineMode
    ? 0
    : zDelta >= 0
      ? Math.min(absGap * 0.14, 3.8)
      : Math.min(absGap * 0.22, 5.8);
  const gapExtraUp = isOnlineMode ? 0 : Math.min(absGap * 0.08, 2.4);
  const aheadBias = !isOnlineMode && zDelta > 0 ? Math.min(zDelta * 0.2, 5.0) : 0;

  const sprintBack = Math.max(0, smoothedSpeedRatio) * 0.85;
  const sprintDropY = Math.max(0, smoothedSpeedRatio) * 0.22;
  const sprintLookZ = Math.max(0, smoothedSpeedRatio) * 2.0;

  const isLocalFalling = localPlayer.fallPhase !== 'NONE';
  const camLocalOffsetX =
    lerp(
      localPlayer.position.x * 0.48 + smoothedLateralOffset * 0.55,
      localPlayer.position.x * 0.28,
      clockArenaFocus,
    ) + impactOffsetX;
  const camOffsetY =
    5.4 +
    gapExtraUp -
    sprintDropY +
    jumpArcFocus * 0.65 +
    clockArenaFocus * 2.3 +
    checkpointFocus * 0.42 +
    finishFocus * 1.25 +
    impactOffsetY +
    landingDipY +
    respawnWave * 0.45 +
    (isLocalFalling ? 1.35 : Math.max(0, localPlayer.position.y) * 0.28);
  const camArcZ =
    localPlayer.position.z +
    9.4 +
    gapExtraBack +
    sprintBack +
    jumpArcFocus * 0.85 +
    clockArenaFocus * 2.85 -
    checkpointFocus * 1.15 +
    unlockWave * 0.85 +
    finishFocus * 2.1 +
    respawnWave * 0.9;

  const lookLocalOffsetX = lerp(
    localPlayer.position.x * (isOnlineMode ? 0.5 : 0.36) +
      (isOnlineMode ? 0 : opponent.position.x * 0.14) +
      smoothedLateralOffset * 0.35 +
      smoothedCurveBiasX,
    0,
    clockArenaFocus * 0.62,
  );
  // When falling, pitch look-down partially toward the falling player without clipping under clouds
  const lookOffsetY = isLocalFalling
    ? Math.max(-3.0, localPlayer.position.y * 0.52) + 0.55
    : 1.38 +
      checkpointFocus * 0.72 +
      finishFocus * 0.95 +
      clockArenaFocus * 0.35 +
      Math.max(0, localPlayer.position.y) * 0.22;
  const lookArcZ = isLocalFalling
    ? localPlayer.position.z - 2.0
    : localPlayer.position.z -
      8.6 -
      aheadBias -
      sprintLookZ -
      jumpArcFocus * 2.2 -
      clockArenaFocus * 2.6 +
      checkpointFocus * 0.8 -
      finishFocus * 2.4;

  const camWorld = evaluateCourseFrame(
    render.track,
    camArcZ,
    camLocalOffsetX,
    camOffsetY,
  ).worldPosition;
  const lookWorld = evaluateCourseFrame(
    render.track,
    lookArcZ,
    lookLocalOffsetX,
    lookOffsetY,
  ).worldPosition;

  const targetFov =
    BASE_CAMERA_FOV +
    Math.max(0, smoothedSpeedRatio) * 3.1 +
    jumpArcFocus * 1.8 +
    clockArenaFocus * 3.8 -
    checkpointFocus * 1.6 +
    unlockWave * 1.6 +
    finishFocus * 1.8 -
    respawnWave * 1.5;

  return {
    nextState: {
      initializedForPlayer: localPlayerId,
      initializedMode: render.player2Mode,
      lastElapsedSeconds: render.elapsedSeconds,
      lastLocalZ: localPlayer.position.z,
      lastLocalHitAt: localPlayer.lastHitAtSeconds,
      lastLocalLandedAt: localPlayer.lastLandedAtSeconds,
      lastLocalRespawnedAt: localPlayer.lastRespawnedAtSeconds,
      lastLocalUnlockedCount: eitherUnlockedNow,
      smoothedSpeedRatio,
      smoothedLateralOffset,
      smoothedCurveBiasX,
      smoothedBankRadians,
      jumpArcFocus,
      clockArenaFocus,
      checkpointFocus,
      finishFocus,
      collisionImpulseRemaining,
      unlockBoostRemaining,
      landingSettleRemaining,
      respawnSettleRemaining,
    },
    targets: {
      localPlayerId,
      opponentId,
      shouldSnap,
      cameraPosition: camWorld,
      lookAt: lookWorld,
      targetFov,
      bankRadians: smoothedBankRadians,
      zDelta,
    },
  };
}
