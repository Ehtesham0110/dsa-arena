import type { CheckpointGateStatus, MatchStatus, PlayerId, PlayerStatus, TrackConfig } from '@dsa-arena/shared';

/**
 * Stable structural fingerprint for a TrackConfig covering track bounds, lane geometry,
 * checkpoint stops, and every seed-derived obstacle configuration field so ArenaCanvas
 * refreshes TrackObstacles on rematches without triggering re-renders during racing frames.
 */
export function getTrackRenderKey(track: TrackConfig): string {
  const checkpointsKey = track.checkpoints
    .map((c) => `${c.index}@${c.z}`)
    .join(',');
  const platformsKey = track.platforms
    .map(
      (p) =>
        `${p.id}:${p.segmentIndex}:${p.startZ}:${p.endZ}:${p.topY}:${p.halfWidth ?? track.laneHalfWidth}:${p.style}:${p.shape ?? 'RECT'}:${p.circleRadius ?? 0}`,
    )
    .join(';');
  const obstaclesKey = track.obstacles
    .map(
      (o) =>
        `${o.id}:${o.segmentIndex}:${o.kind}:${o.z}:${o.laneOffsetX}:${o.width}:${o.minY ?? 0}:${o.height}:${o.depth}:${o.moveRangeX ?? 0}:${o.movePeriodSeconds ?? 0}:${o.movePhaseOffset !== undefined ? o.movePhaseOffset.toFixed(6) : '0'}:${o.sweeperRadius ?? 0}:${o.sweeperArmCount ?? 1}:${o.sweeperPeriodSeconds ?? 0}:${o.sweeperDirection ?? 1}:${o.sweeperPhaseOffset !== undefined ? o.sweeperPhaseOffset.toFixed(6) : '0'}:${o.sweeperSpace ?? 'LANE'}`,
    )
    .join('|');
  const curveKey = track.curve
    ? `curved:${track.curve.minArcS}:${track.curve.maxArcS}:${track.curve.samples.length}`
    : 'straight';

  return `${track.courseProfile}:${curveKey}:${track.startZ}:${track.finishZ}:${track.laneCenters.player1}:${track.laneCenters.player2}:${track.laneHalfWidth}|${checkpointsKey}|${platformsKey}|${obstaclesKey}`;
}

export const GATE_CRYSTAL_COUNT = 5;
export const GATE_CRYSTAL_CASCADE_STEP_SECONDS = 0.085;
export const GATE_BURST_DURATION_SECONDS = 0.85;
export const PATHWAY_WAVE_DURATION_SECONDS = 0.95;
export const FINISH_CELEBRATION_DURATION_SECONDS = 2.6;

export const GATE_CLOSED_BARRIER_Y = 1.15;
export const GATE_OPEN_BARRIER_Y = 3.65;

export interface GateAnimationState {
  readonly checkpointIndex: number;
  readonly isUnlocked: boolean;
  readonly unlockElapsedSeconds: number;
  readonly barrierY: number;
  readonly barrierScaleX: number;
  readonly runePulse: number;
  readonly crystalProgress: readonly number[];
  readonly burstActive: boolean;
  readonly burstProgress: number;
  readonly burstTriggerCount: number;
}

export function createGateAnimationState(checkpointIndex: number): GateAnimationState {
  return {
    checkpointIndex,
    isUnlocked: false,
    unlockElapsedSeconds: 0,
    barrierY: GATE_CLOSED_BARRIER_Y,
    barrierScaleX: 1,
    runePulse: 0,
    crystalProgress: new Array(GATE_CRYSTAL_COUNT).fill(0),
    burstActive: false,
    burstProgress: 0,
    burstTriggerCount: 0,
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Advances a single checkpoint gate's animation strictly from authoritative
 * game state (`status === 'UNLOCKED'`), firing its energy burst at most once
 * per LOCKED -> UNLOCKED transition and resetting cleanly if the match resets.
 */
export function stepGateAnimationState(
  prev: GateAnimationState,
  status: CheckpointGateStatus,
  dt: number,
  clockElapsedSeconds: number,
): GateAnimationState {
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  const targetUnlocked = status === 'UNLOCKED';

  // Match reset or rewind back to LOCKED cleanly resets trigger latches.
  if (!targetUnlocked) {
    if (!prev.isUnlocked && !prev.burstActive && prev.unlockElapsedSeconds === 0 && prev.barrierY === GATE_CLOSED_BARRIER_Y) {
      return prev;
    }
    const factor = 1 - Math.exp(-10 * clampedDt);
    const nextBarrierY =
      Math.abs(prev.barrierY - GATE_CLOSED_BARRIER_Y) < 0.005
        ? GATE_CLOSED_BARRIER_Y
        : lerp(prev.barrierY, GATE_CLOSED_BARRIER_Y, factor);
    const nextScaleX =
      Math.abs(prev.barrierScaleX - 1) < 0.005
        ? 1
        : lerp(prev.barrierScaleX, 1, factor);
    return {
      checkpointIndex: prev.checkpointIndex,
      isUnlocked: false,
      unlockElapsedSeconds: 0,
      barrierY: nextBarrierY,
      barrierScaleX: nextScaleX,
      runePulse: 0,
      crystalProgress: prev.crystalProgress.map((p) => (p < 0.01 ? 0 : lerp(p, 0, factor))),
      burstActive: false,
      burstProgress: 0,
      burstTriggerCount: prev.burstTriggerCount,
    };
  }

  const justUnlocked = !prev.isUnlocked;
  const unlockElapsedSeconds = prev.unlockElapsedSeconds + clampedDt;

  const liftFactor = 1 - Math.exp(-8.5 * clampedDt);
  const barrierY = lerp(prev.barrierY, GATE_OPEN_BARRIER_Y, liftFactor);
  // Subtle magic seal taper before settling neatly inside the lintel crown
  const targetScaleX = unlockElapsedSeconds < 0.35 ? 0.88 : 0.96;
  const barrierScaleX = lerp(prev.barrierScaleX, targetScaleX, liftFactor);

  const crystalProgress = Array.from({ length: GATE_CRYSTAL_COUNT }, (_, idx) => {
    const startAt = idx * GATE_CRYSTAL_CASCADE_STEP_SECONDS;
    if (unlockElapsedSeconds <= startAt) {
      return 0;
    }
    return clamp01((unlockElapsedSeconds - startAt) / 0.16);
  });

  const surge = unlockElapsedSeconds < 0.7 ? Math.sin((unlockElapsedSeconds / 0.7) * Math.PI) : 0;
  const ambientWave = 0.25 + 0.12 * Math.sin(clockElapsedSeconds * 3.2 + prev.checkpointIndex);
  const runePulse = Math.max(ambientWave, surge);

  const burstActive =
    justUnlocked || (prev.burstActive && unlockElapsedSeconds < GATE_BURST_DURATION_SECONDS);
  const burstProgress = burstActive
    ? clamp01(unlockElapsedSeconds / GATE_BURST_DURATION_SECONDS)
    : prev.burstProgress;

  return {
    checkpointIndex: prev.checkpointIndex,
    isUnlocked: true,
    unlockElapsedSeconds,
    barrierY,
    barrierScaleX,
    runePulse,
    crystalProgress,
    burstActive,
    burstProgress,
    burstTriggerCount: justUnlocked ? prev.burstTriggerCount + 1 : prev.burstTriggerCount,
  };
}

export interface PathwaySegmentState {
  readonly segmentIndex: number; // 1..checkpointCount (segment after gate index - 1)
  readonly startZ: number;
  readonly endZ: number;
  readonly activated: boolean;
  readonly waveProgress: number; // 0..1 forward travel along bridge
  readonly waveHeadZ: number;
  readonly energyIntensity: number; // 0 idle -> 1 peak surge -> 0.55 sustained active glow
  readonly triggerCount: number;
}

export interface LanePathwayState {
  readonly playerId: PlayerId;
  readonly segments: readonly PathwaySegmentState[];
}

export function getTrackSegmentBounds(
  track: TrackConfig,
): readonly { readonly segmentIndex: number; readonly startZ: number; readonly endZ: number }[] {
  return track.checkpoints.map((cp, index) => {
    const nextZ =
      index + 1 < track.checkpoints.length
        ? track.checkpoints[index + 1].z
        : track.finishZ;
    return {
      segmentIndex: index + 1,
      startZ: cp.z - 0.65,
      endZ: nextZ - 0.65,
    };
  });
}

export function createLanePathwayState(
  playerId: PlayerId,
  track: TrackConfig,
): LanePathwayState {
  return {
    playerId,
    segments: getTrackSegmentBounds(track).map((seg) => ({
      segmentIndex: seg.segmentIndex,
      startZ: seg.startZ,
      endZ: seg.endZ,
      activated: false,
      waveProgress: 0,
      waveHeadZ: seg.startZ,
      energyIntensity: 0,
      triggerCount: 0,
    })),
  };
}

/**
 * Updates per-lane bridge pathway illumination for a single player (`player1` or `player2`).
 * Segment `k` unlocks and energizes strictly when checkpoint `k - 1` transitions to `'UNLOCKED'`.
 */
export function stepLanePathwayState(
  prev: LanePathwayState,
  checkpointStatuses: readonly CheckpointGateStatus[],
  dt: number,
  clockElapsedSeconds: number,
): LanePathwayState {
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  let anyChanged = false;

  const nextSegments = prev.segments.map((seg, idx) => {
    const isUnlocked = checkpointStatuses[idx] === 'UNLOCKED';
    if (!isUnlocked) {
      if (!seg.activated && seg.energyIntensity === 0 && seg.waveProgress === 0) {
        return seg;
      }
      anyChanged = true;
      return {
        ...seg,
        activated: false,
        waveProgress: 0,
        waveHeadZ: seg.startZ,
        energyIntensity: 0,
      };
    }

    const justActivated = !seg.activated;
    const nextProgress = justActivated
      ? clamp01(clampedDt / PATHWAY_WAVE_DURATION_SECONDS)
      : clamp01(seg.waveProgress + clampedDt / PATHWAY_WAVE_DURATION_SECONDS);
    // Ease-out front edge racing forward down -Z toward next checkpoint/finish
    const eased = 1 - Math.pow(1 - nextProgress, 2.2);
    const waveHeadZ = lerp(seg.startZ, seg.endZ, eased);
    const travelPulse = nextProgress < 1 ? Math.sin(nextProgress * Math.PI) * 0.45 : 0;
    const steadyShimmer = 0.55 + 0.08 * Math.sin(clockElapsedSeconds * 2.8 + idx);
    const energyIntensity = Math.min(1, steadyShimmer + travelPulse);

    if (
      !justActivated &&
      nextProgress === 1 &&
      Math.abs(energyIntensity - seg.energyIntensity) < 0.002 &&
      seg.waveHeadZ === waveHeadZ
    ) {
      return seg;
    }

    anyChanged = true;
    return {
      ...seg,
      activated: true,
      waveProgress: nextProgress,
      waveHeadZ,
      energyIntensity,
      triggerCount: justActivated ? seg.triggerCount + 1 : seg.triggerCount,
    };
  });

  if (!anyChanged) {
    return prev;
  }

  return {
    playerId: prev.playerId,
    segments: nextSegments,
  };
}

/**
 * Evaluates normalized activation glow `[0, 1]` at deck coordinate `z` for a given lane,
 * allowing floor tile seams to illuminate sequentially as the activation wave passes.
 */
export function evaluatePathwayGlowAtZ(
  laneState: LanePathwayState,
  z: number,
): number {
  for (const seg of laneState.segments) {
    // Bridge direction goes along -Z (startZ >= z >= endZ)
    if (z <= seg.startZ + 0.5 && z >= seg.endZ - 0.5) {
      if (!seg.activated) {
        return 0;
      }
      if (z >= seg.waveHeadZ) {
        return seg.energyIntensity;
      }
      // Smooth leading ramp slightly ahead of waveHeadZ
      const aheadDist = seg.waveHeadZ - z;
      if (aheadDist < 3.2) {
        return seg.energyIntensity * (1 - aheadDist / 3.2) * 0.6;
      }
      return 0;
    }
  }
  return 0;
}

export interface FinishCelebrationState {
  readonly player1Finished: boolean;
  readonly player2Finished: boolean;
  readonly celebrationActive: boolean;
  readonly celebrationElapsedSeconds: number;
  readonly celebrationProgress: number;
  readonly triggerCount: number;
  readonly winnerId: PlayerId | null;
}

export function createFinishCelebrationState(): FinishCelebrationState {
  return {
    player1Finished: false,
    player2Finished: false,
    celebrationActive: false,
    celebrationElapsedSeconds: 0,
    celebrationProgress: 0,
    triggerCount: 0,
    winnerId: null,
  };
}

/**
 * Advances Finish Citadel celebration using wall-clock frame delta so the finish
 * burst continues smoothly even though `matchStore` freezes `elapsedSeconds` on FINISHED.
 */
export function stepFinishCelebrationState(
  prev: FinishCelebrationState,
  params: {
    readonly matchStatus: MatchStatus;
    readonly winnerId: PlayerId | null;
    readonly player1Status: PlayerStatus;
    readonly player2Status: PlayerStatus;
  },
  dt: number,
): FinishCelebrationState {
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  const p1Fin = params.player1Status === 'FINISHED';
  const p2Fin = params.player2Status === 'FINISHED';
  const hasFinisher = p1Fin || p2Fin || params.matchStatus === 'FINISHED';

  if (!hasFinisher) {
    if (!prev.celebrationActive && prev.triggerCount === 0 && !prev.player1Finished && !prev.player2Finished) {
      return prev;
    }
    return {
      player1Finished: false,
      player2Finished: false,
      celebrationActive: false,
      celebrationElapsedSeconds: 0,
      celebrationProgress: 0,
      triggerCount: prev.triggerCount,
      winnerId: null,
    };
  }

  const p1New = p1Fin && !prev.player1Finished;
  const p2New = p2Fin && !prev.player2Finished;
  const matchNewlyFinished =
    params.matchStatus === 'FINISHED' && !prev.player1Finished && !prev.player2Finished;
  const shouldTriggerBurst = !prev.celebrationActive && (p1New || p2New || matchNewlyFinished);

  const nextElapsed = shouldTriggerBurst
    ? clampedDt
    : prev.celebrationElapsedSeconds + clampedDt;
  const nextProgress = clamp01(nextElapsed / FINISH_CELEBRATION_DURATION_SECONDS);

  return {
    player1Finished: p1Fin,
    player2Finished: p2Fin,
    celebrationActive: true,
    celebrationElapsedSeconds: nextElapsed,
    celebrationProgress: nextProgress,
    triggerCount: shouldTriggerBurst ? prev.triggerCount + 1 : prev.triggerCount,
    winnerId: params.winnerId ?? prev.winnerId,
  };
}
