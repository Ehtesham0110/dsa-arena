import type {
  AutoRivalConfig,
  CourseProfile,
  CreateTrackConfigOptions,
  Difficulty,
  PlayerInput,
  PuzzleCategory,
  TimeoutPolicy,
  TrackCheckpoint,
  TrackConfig,
  TrackObstacle,
  TrackPlatform,
} from './types';

export const STARTING_HEARTS = 3;
export const WRONG_ANSWER_COOLDOWN_SECONDS = 0.75;

export const DEFAULT_COURSE_PROFILE: CourseProfile = 'compact';
export const DEFAULT_CHECKPOINT_COUNT = 5;
export const SEGMENT_LENGTH = 30;
export const FINISH_SEGMENT_LENGTH = 35;
export const FULL_COURSE_SEGMENT_LENGTH = 115;
export const FULL_COURSE_FINISH_SEGMENT_LENGTH = 110;

export const FALL_THRESHOLD_Y = -7.5;
export const FALL_RESPAWN_DELAY_SECONDS = 0.45;
export const FALL_RESPAWN_INVULN_SECONDS = 1.0;
export const PLATFORM_EDGE_SUPPORT_MARGIN = 0.22;
export const PLATFORM_STEP_TOLERANCE = 0.35;
export const SAFE_CHECKPOINT_BUFFER_METERS = 12;
export const SAFE_POST_GAP_RUNWAY_METERS = 10;
export const SAFE_PRE_GAP_RUNWAY_METERS = 10;
export const FINISH_RUNOUT_METERS = 12;

export const CHECKPOINT_CATEGORY_ORDER: readonly PuzzleCategory[] = [
  'CODE_TRACING',
  'DATA_STRUCTURES',
  'DEBUGGING',
  'ALGORITHM_TRACING',
  'COMPLEXITY',
] as const;

export const PUZZLE_CATEGORY_LABELS: Readonly<Record<PuzzleCategory, string>> = {
  CODE_TRACING: 'Code Tracing',
  DATA_STRUCTURES: 'Data Structures',
  DEBUGGING: 'Debugging',
  ALGORITHM_TRACING: 'Algorithm Tracing',
  COMPLEXITY: 'Time & Space Complexity',
};

export const DSA_TOPICS = [
  'Arrays',
  'Linked Lists',
  'Stacks and Queues',
  'Trees',
  'Heaps',
  'Graphs',
  'Disjoint Set Union',
  'Sorting',
  'Searching',
  'Recursion',
  'Two Pointers',
  'Dynamic Programming',
  'Bit Manipulation',
  'Loops & Conditionals',
  'Time Complexity',
  'Space Complexity',
] as const;

export const DIFFICULTY_PROGRESSION: Readonly<Record<Difficulty, readonly Difficulty[]>> = {
  easy: ['easy', 'easy', 'medium', 'medium', 'hard'],
  medium: ['easy', 'medium', 'medium', 'hard', 'hard'],
  hard: ['medium', 'medium', 'hard', 'hard', 'hard'],
};

export const DEFAULT_LANE_CENTERS = {
  player1: -3.5,
  player2: 3.5,
} as const;

export const DEFAULT_LANE_HALF_WIDTH = 1.8;
export const DEFAULT_FORWARD_SPEED = 11;
export const DEFAULT_SLIDE_DURATION_SECONDS = 0.65;
export const DEFAULT_SLIDE_COOLDOWN_SECONDS = 0.2;
export const DEFAULT_SLIDE_SPEED_MULTIPLIER = 1.1;
export const DEFAULT_STRAFE_SPEED = 7;

export const DEFAULT_JUMP_VELOCITY = 11.2;
export const DEFAULT_GRAVITY = 36;
export const OBSTACLE_STAGGER_SECONDS = 0.85;
export const OBSTACLE_INVULN_SECONDS = 1.05;
export const OBSTACLE_KNOCKBACK_Z = 0.55;
export const OVERHEAD_BARRIER_MIN_Y = 1.15;
export const OVERHEAD_BARRIER_HEIGHT = 2.65;
export const PLAYER_HITBOX = {
  halfWidth: 0.38,
  height: 2.1,
  slideHeight: 0.95,
  halfDepth: 0.28,
} as const;

export const AUTO_RIVAL_ACCURACY_BY_DIFFICULTY: Readonly<Record<Difficulty, number>> = {
  easy: 0.9,
  medium: 0.88,
  hard: 0.84,
};

/**
 * Default Milestone 1/2 timeout policy:
 * Applies a short submission cooldown with TIMED_OUT feedback, then resets the
 * checkpoint timer so neither player gets permanently softlocked at a gate.
 */
export const DEFAULT_TIMEOUT_POLICY: TimeoutPolicy = {
  mode: 'COOLDOWN_RETRY',
  cooldownSeconds: 2.5,
};

export const DEFAULT_AUTO_RIVAL_CONFIG: AutoRivalConfig = {
  speedFactor: 0.94,
  accuracy: AUTO_RIVAL_ACCURACY_BY_DIFFICULTY.medium,
  minThinkSeconds: 2.5,
  maxThinkSeconds: 4.5,
};

export const IDLE_INPUT: PlayerInput = {
  forward: false,
  slide: false,
  left: false,
  right: false,
  jump: false,
};

export const MAX_SIMULATION_DT = 0.05;

/**
 * Evaluates a track obstacle's lane-relative X offset at simulation time `elapsedSeconds`.
 * Shared by both engine collision checks and 3D presentation to guarantee zero drift.
 */
export function getObstacleLaneOffsetX(
  obstacle: TrackObstacle,
  elapsedSeconds: number,
): number {
  if (
    obstacle.kind !== 'MOVING_BARRIER' ||
    !obstacle.moveRangeX ||
    !obstacle.movePeriodSeconds ||
    obstacle.movePeriodSeconds <= 0
  ) {
    return obstacle.laneOffsetX;
  }

  const phase = obstacle.movePhaseOffset ?? 0;
  const angle = (2 * Math.PI * elapsedSeconds) / obstacle.movePeriodSeconds + phase;
  return obstacle.laneOffsetX + obstacle.moveRangeX * Math.sin(angle);
}

function hashObstacleSeed(seed: number, index: number): number {
  let x = ((seed >>> 0) ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function createHurdleObstacle(
  id: string,
  segmentIndex: number,
  z: number,
  baseY = 0,
): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'STATIC_HURDLE',
    z,
    laneOffsetX: 0,
    width: 3.3,
    minY: baseY,
    height: baseY + 1.0,
    depth: 0.55,
  };
}

function createOverheadObstacle(
  id: string,
  segmentIndex: number,
  z: number,
  baseY = 0,
): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'OVERHEAD_BARRIER',
    z,
    laneOffsetX: 0,
    width: 3.3,
    minY: baseY + OVERHEAD_BARRIER_MIN_Y,
    height: baseY + OVERHEAD_BARRIER_HEIGHT,
    depth: 0.65,
  };
}

function createMovingObstacle(
  id: string,
  segmentIndex: number,
  z: number,
  movePeriodSeconds: number,
  movePhaseOffset: number,
  baseY = 0,
): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'MOVING_BARRIER',
    z,
    laneOffsetX: 0,
    width: 1.5,
    minY: baseY,
    height: baseY + 2.2,
    depth: 0.6,
    moveRangeX: 1.05,
    movePeriodSeconds,
    movePhaseOffset,
  };
}

/**
 * Analytical horizontal reach of a grounded jump across flat ground using engine constants.
 */
export function getMaxFlatJumpDistanceMeters(
  forwardSpeed = DEFAULT_FORWARD_SPEED,
  jumpVelocity = DEFAULT_JUMP_VELOCITY,
  gravity = DEFAULT_GRAVITY,
): number {
  if (gravity <= 0 || forwardSpeed <= 0 || jumpVelocity <= 0) {
    return 0;
  }
  return (forwardSpeed * 2 * jumpVelocity) / gravity;
}

/**
 * Generates deterministic, lane-symmetric platform geometry and jumpable gaps per segment.
 * - `'compact'` preserves a single unbroken deck spanning `[startZ, finishZ - FINISH_RUNOUT_METERS]`.
 * - `'full'` splits longer course segments into floating anchor islands, elevated stepping islands,
 *   sky bridges, and physically jumpable gaps (`4.0m–4.5m`) with generous post-gap and checkpoint buffers.
 */
export function buildCoursePlatforms(
  checkpoints: readonly TrackCheckpoint[],
  startZ = 0,
  finishZ = -185,
  seed = 0x5f3759df,
  courseProfile: CourseProfile = DEFAULT_COURSE_PROFILE,
): readonly TrackPlatform[] {
  if (courseProfile === 'compact') {
    return [
      {
        id: 'plat-compact-main',
        segmentIndex: 0,
        startZ,
        endZ: finishZ - FINISH_RUNOUT_METERS,
        topY: 0,
        style: 'ANCHOR_ISLAND',
        hasGapBefore: false,
        hasGapAfter: false,
      },
    ];
  }

  const platforms: TrackPlatform[] = [];
  const segmentBounds: Array<{ index: number; fromZ: number; toZ: number }> = [];

  for (let i = 0; i < checkpoints.length; i += 1) {
    const fromZ = i === 0 ? startZ : checkpoints[i - 1].z;
    const toZ = checkpoints[i].z;
    segmentBounds.push({ index: i, fromZ, toZ });
  }
  const lastCpZ = checkpoints[checkpoints.length - 1].z;
  segmentBounds.push({
    index: checkpoints.length,
    fromZ: lastCpZ,
    toZ: finishZ,
  });

  const gapWidthFor = (rawStep: number, maxWidth: number): number => {
    const raw = 4.0 + (rawStep % 6) * 0.1;
    return Math.round(Math.min(maxWidth, raw) * 100) / 100;
  };

  for (const seg of segmentBounds) {
    const idx = seg.index;
    const isFinalSprint = idx === checkpoints.length;
    const segLen = seg.fromZ - seg.toZ;
    const tailExtension = isFinalSprint ? FINISH_RUNOUT_METERS : 0;

    if (segLen < 55) {
      platforms.push({
        id: `plat-${idx}-solid`,
        segmentIndex: idx,
        startZ: seg.fromZ,
        endZ: seg.toZ - tailExtension,
        topY: 0,
        style: 'ANCHOR_ISLAND',
        hasGapBefore: false,
        hasGapAfter: false,
      });
      continue;
    }

    const segHash = hashObstacleSeed(seed, idx + 101);

    if (segLen < 90) {
      const gapWidth = gapWidthFor(segHash >>> 3, 4.4);
      const midOffset = Math.round(segLen * 0.5 * 100) / 100;
      const gapStartOffset = Math.max(22, midOffset - gapWidth / 2);
      const gapEndOffset = gapStartOffset + gapWidth;

      platforms.push(
        {
          id: `plat-${idx}-anchor`,
          segmentIndex: idx,
          startZ: seg.fromZ,
          endZ: seg.fromZ - gapStartOffset,
          topY: 0,
          style: 'ANCHOR_ISLAND',
          hasGapBefore: false,
          hasGapAfter: true,
        },
        {
          id: `plat-${idx}-approach`,
          segmentIndex: idx,
          startZ: seg.fromZ - gapEndOffset,
          endZ: seg.toZ - tailExtension,
          topY: 0,
          style: 'ANCHOR_ISLAND',
          hasGapBefore: true,
          hasGapAfter: false,
        },
      );
      continue;
    }

    // Standard full-course segment (>= 90m, e.g. 115m / 110m):
    // 4 islands separated by 3 jumpable open-sky gaps with >= 22m anchor buffers at gates/start/finish.
    const anchorLen = 24 + (segHash & 3); // 24..27m safe start/gate island
    const midAElevated = ((segHash >>> 2) & 1) === 1;
    const midBElevated = !midAElevated && ((segHash >>> 4) & 1) === 1;
    const midATopY = midAElevated ? 0.45 : 0;
    const midBTopY = midBElevated ? 0.45 : 0;

    // Limit gap width to <= 4.2m whenever the landing deck steps UP so jump timing stays generous.
    const gap1 = gapWidthFor(segHash >>> 5, midATopY > 0 ? 4.2 : 4.5);
    const gap2 = gapWidthFor(segHash >>> 9, midBTopY > midATopY ? 4.2 : 4.5);
    const gap3 = gapWidthFor(segHash >>> 13, 4.4);

    const remainingForMidAndApproach = segLen - anchorLen - (gap1 + gap2 + gap3);
    const approachLen = Math.max(22, Math.min(25, Math.round(remainingForMidAndApproach * 0.3)));
    const combinedMidLen = remainingForMidAndApproach - approachLen;
    const midALen = Math.round((combinedMidLen * 0.52) * 100) / 100;
    const midBLen = Math.round((combinedMidLen - midALen) * 100) / 100;

    const p0Start = seg.fromZ;
    const p0End = p0Start - anchorLen;
    const p1Start = p0End - gap1;
    const p1End = p1Start - midALen;
    const p2Start = p1End - gap2;
    const p2End = p2Start - midBLen;
    const p3Start = p2End - gap3;
    const p3End = seg.toZ - tailExtension;

    platforms.push(
      {
        id: `plat-${idx}-anchor`,
        segmentIndex: idx,
        startZ: p0Start,
        endZ: p0End,
        topY: 0,
        style: 'ANCHOR_ISLAND',
        hasGapBefore: false,
        hasGapAfter: true,
      },
      {
        id: `plat-${idx}-mid-a`,
        segmentIndex: idx,
        startZ: p1Start,
        endZ: p1End,
        topY: midATopY,
        style: midATopY > 0 ? 'FLOATING_ISLAND' : 'SKY_BRIDGE',
        hasGapBefore: true,
        hasGapAfter: true,
      },
      {
        id: `plat-${idx}-mid-b`,
        segmentIndex: idx,
        startZ: p2Start,
        endZ: p2End,
        topY: midBTopY,
        style: midBTopY > 0 ? 'FLOATING_ISLAND' : 'SKY_BRIDGE',
        hasGapBefore: true,
        hasGapAfter: true,
      },
      {
        id: `plat-${idx}-approach`,
        segmentIndex: idx,
        startZ: p3Start,
        endZ: p3End,
        topY: 0,
        style: 'ANCHOR_ISLAND',
        hasGapBefore: true,
        hasGapAfter: false,
      },
    );
  }

  return platforms;
}

/**
 * Resolves the highest walkable platform surface supporting `(z, x)` from `prevY`,
 * or `null` if the position is over an open gap void or beneath all matching decks.
 */
export function resolvePlatformSurfaceAt(
  track: TrackConfig,
  z: number,
  x: number,
  prevY: number,
  laneCenterX?: number,
): TrackPlatform | null {
  let best: TrackPlatform | null = null;
  for (const plat of track.platforms) {
    if (
      z > plat.startZ + PLATFORM_EDGE_SUPPORT_MARGIN ||
      z < plat.endZ - PLATFORM_EDGE_SUPPORT_MARGIN
    ) {
      continue;
    }
    if (laneCenterX !== undefined) {
      const allowedHalfWidth = (plat.halfWidth ?? track.laneHalfWidth) + PLATFORM_EDGE_SUPPORT_MARGIN;
      if (Math.abs(x - laneCenterX) > allowedHalfWidth) {
        continue;
      }
    }
    if (prevY < plat.topY - PLATFORM_STEP_TOLERANCE) {
      continue;
    }
    if (!best || plat.topY > best.topY) {
      best = plat;
    }
  }
  return best;
}

/**
 * Resolves the surface topY at a known track Z anchor (e.g. start or checkpoint).
 */
export function resolvePlatformTopYAtZ(track: TrackConfig, z: number): number {
  let matchedTopY = 0;
  let found = false;
  for (const plat of track.platforms) {
    if (z <= plat.startZ + 1e-6 && z >= plat.endZ - 1e-6) {
      if (!found || plat.topY > matchedTopY) {
        matchedTopY = plat.topY;
        found = true;
      }
    }
  }
  return found ? matchedTopY : 0;
}

/**
 * Returns the authoritative respawn Z coordinate for a player:
 * - Before solving checkpoint 0: starting platform (`track.startZ`).
 * - After solving checkpoint `k`: that last successfully solved checkpoint (`checkpoints[k].z`).
 */
export function resolveCheckpointRespawnZ(
  track: TrackConfig,
  currentCheckpointIndex: number,
): number {
  if (currentCheckpointIndex <= 0 || track.checkpoints.length === 0) {
    return track.startZ;
  }
  const lastSolvedIdx = Math.min(currentCheckpointIndex - 1, track.checkpoints.length - 1);
  return track.checkpoints[lastSolvedIdx].z;
}

/**
 * Builds deterministic, seed-reproducible, lane-symmetric obstacles placed cleanly in
 * safe runway zones of track segments or islands, leaving generous clearance around
 * start, checkpoints, finish, respawn points, and platform gaps.
 */
export function buildTrackObstacles(
  checkpoints: readonly TrackCheckpoint[],
  startZ = 0,
  finishZ = -185,
  seed = 0x5f3759df,
  platforms?: readonly TrackPlatform[],
): readonly TrackObstacle[] {
  const obstacles: TrackObstacle[] = [];
  const hasGaps = Boolean(platforms?.some((p) => p.hasGapBefore || p.hasGapAfter));

  const segmentBounds: Array<{ index: number; fromZ: number; toZ: number }> = [];
  for (let i = 0; i < checkpoints.length; i += 1) {
    const fromZ = i === 0 ? startZ : checkpoints[i - 1].z;
    const toZ = checkpoints[i].z;
    segmentBounds.push({ index: i, fromZ, toZ });
  }
  const lastCpZ = checkpoints[checkpoints.length - 1].z;
  segmentBounds.push({
    index: checkpoints.length,
    fromZ: lastCpZ,
    toZ: finishZ,
  });

  const movingPeriods = [2.4, 2.2, 2.0, 1.9, 1.85];

  if (!hasGaps) {
    for (const seg of segmentBounds) {
      const length = seg.fromZ - seg.toZ;
      if (length < 20) {
        continue;
      }

      const idx = seg.index;
      const isFinalSprint = idx === checkpoints.length;
      const segHash = hashObstacleSeed(seed, idx);
      const seededPhase = ((segHash & 0xffff) / 65536) * Math.PI * 2;
      const periodIdx = idx % movingPeriods.length;

      if (idx === 0) {
        obstacles.push(createHurdleObstacle(`obs-${idx}-hurdle`, idx, seg.fromZ - 15));
      } else if (idx === 1 && !isFinalSprint) {
        obstacles.push(createOverheadObstacle(`obs-${idx}-overhead`, idx, seg.fromZ - 15));
      } else {
        const firstZ = seg.fromZ - 11;
        const secondZ = seg.fromZ - (isFinalSprint ? 23 : 21);
        const useOverheadInsteadOfHurdle = ((segHash >>> 16) + idx) % 2 === 1;
        const jumperFirst = ((segHash >>> 20) + idx) % 2 === 0;

        const primaryStatic = useOverheadInsteadOfHurdle
          ? createOverheadObstacle(
              `obs-${idx}-overhead`,
              idx,
              jumperFirst ? firstZ : secondZ,
            )
          : createHurdleObstacle(
              `obs-${idx}-hurdle`,
              idx,
              jumperFirst ? firstZ : secondZ,
            );
        const movingObs = createMovingObstacle(
          `obs-${idx}-moving`,
          idx,
          jumperFirst ? secondZ : firstZ,
          movingPeriods[periodIdx],
          seededPhase,
        );

        if (jumperFirst) {
          obstacles.push(primaryStatic, movingObs);
        } else {
          obstacles.push(movingObs, primaryStatic);
        }
      }
    }
    return obstacles;
  }

  // Gap-aware obstacle generation for full floating-island courses:
  // Only place obstacles on platforms that preserve >= 10m post-gap landing,
  // >= 10m pre-gap takeoff, and >= 12m start/checkpoint/finish/respawn buffers.
  const allPlatforms = platforms ?? [];
  for (const seg of segmentBounds) {
    const idx = seg.index;
    const segHash = hashObstacleSeed(seed, idx);
    const seededPhase = ((segHash & 0xffff) / 65536) * Math.PI * 2;
    const periodIdx = idx % movingPeriods.length;
    const segPlatforms = allPlatforms.filter(
      (p) => p.segmentIndex === idx && p.hasGapBefore && p.hasGapAfter,
    );

    segPlatforms.forEach((plat, pIdx) => {
      const safeHighZ = plat.startZ - SAFE_POST_GAP_RUNWAY_METERS;
      const safeLowZ = plat.endZ + SAFE_PRE_GAP_RUNWAY_METERS;
      if (safeHighZ < safeLowZ) {
        return;
      }
      const centerZ = Math.round(((safeHighZ + safeLowZ) * 0.5) * 100) / 100;
      const obsKindSelector = (idx + pIdx + (segHash >>> 16)) % 3;

      if (idx === 0 && pIdx === 0) {
        obstacles.push(
          createHurdleObstacle(`obs-${idx}-${pIdx}-hurdle`, idx, centerZ, plat.topY),
        );
      } else if (obsKindSelector === 0) {
        obstacles.push(
          createHurdleObstacle(`obs-${idx}-${pIdx}-hurdle`, idx, centerZ, plat.topY),
        );
      } else if (obsKindSelector === 1) {
        obstacles.push(
          createOverheadObstacle(`obs-${idx}-${pIdx}-overhead`, idx, centerZ, plat.topY),
        );
      } else {
        obstacles.push(
          createMovingObstacle(
            `obs-${idx}-${pIdx}-moving`,
            idx,
            centerZ,
            movingPeriods[(periodIdx + pIdx) % movingPeriods.length],
            (seededPhase + pIdx * 1.1) % (Math.PI * 2),
            plat.topY,
          ),
        );
      }
    });
  }

  return obstacles;
}

export function buildTrackCheckpoints(
  checkpointCount: number,
  startZ = 0,
  segmentLength = SEGMENT_LENGTH,
): readonly TrackCheckpoint[] {
  if (!Number.isInteger(checkpointCount) || checkpointCount < 1) {
    throw new Error(`checkpointCount must be an integer >= 1, received ${checkpointCount}`);
  }

  const checkpoints: TrackCheckpoint[] = [];
  for (let i = 0; i < checkpointCount; i += 1) {
    checkpoints.push({
      index: i,
      z: startZ - segmentLength * (i + 1),
    });
  }
  return checkpoints;
}

export function createTrackConfig(
  checkpointCountOrOptions: number | CreateTrackConfigOptions = DEFAULT_CHECKPOINT_COUNT,
  seedArg = 0x5f3759df,
): TrackConfig {
  const options: CreateTrackConfigOptions =
    typeof checkpointCountOrOptions === 'number'
      ? { checkpointCount: checkpointCountOrOptions, seed: seedArg }
      : checkpointCountOrOptions;

  const checkpointCount = options.checkpointCount ?? DEFAULT_CHECKPOINT_COUNT;
  const seed = options.seed ?? seedArg;
  const courseProfile: CourseProfile = options.courseProfile ?? DEFAULT_COURSE_PROFILE;
  const segmentLength =
    options.segmentLength ??
    (courseProfile === 'full' ? FULL_COURSE_SEGMENT_LENGTH : SEGMENT_LENGTH);
  const finishSegmentLength =
    options.finishSegmentLength ??
    (courseProfile === 'full' ? FULL_COURSE_FINISH_SEGMENT_LENGTH : FINISH_SEGMENT_LENGTH);

  const startZ = 0;
  const checkpoints = buildTrackCheckpoints(checkpointCount, startZ, segmentLength);
  const lastCheckpointZ = checkpoints[checkpoints.length - 1].z;
  const finishZ = lastCheckpointZ - finishSegmentLength;
  const platforms =
    options.platforms ??
    buildCoursePlatforms(checkpoints, startZ, finishZ, seed, courseProfile);
  const obstacles = buildTrackObstacles(checkpoints, startZ, finishZ, seed, platforms);

  return {
    courseProfile,
    startZ,
    finishZ,
    fallThresholdY: options.fallThresholdY ?? FALL_THRESHOLD_Y,
    fallRespawnDelaySeconds:
      options.fallRespawnDelaySeconds ?? FALL_RESPAWN_DELAY_SECONDS,
    laneCenters: { ...DEFAULT_LANE_CENTERS },
    laneHalfWidth: DEFAULT_LANE_HALF_WIDTH,
    forwardSpeed: DEFAULT_FORWARD_SPEED,
    slideSpeedMultiplier: DEFAULT_SLIDE_SPEED_MULTIPLIER,
    slideDurationSeconds: DEFAULT_SLIDE_DURATION_SECONDS,
    slideCooldownSeconds: DEFAULT_SLIDE_COOLDOWN_SECONDS,
    strafeSpeed: DEFAULT_STRAFE_SPEED,
    jumpVelocity: DEFAULT_JUMP_VELOCITY,
    gravity: DEFAULT_GRAVITY,
    checkpoints,
    platforms,
    obstacles,
  };
}

export function createFullCourseTrackConfig(
  checkpointCount = DEFAULT_CHECKPOINT_COUNT,
  seed = 0x5f3759df,
): TrackConfig {
  return createTrackConfig({
    checkpointCount,
    seed,
    courseProfile: 'full',
  });
}
