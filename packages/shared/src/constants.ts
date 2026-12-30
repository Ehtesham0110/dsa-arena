import { buildCourseCurve } from './courseCurve';
import type {
  AutoRivalConfig,
  CourseProfile,
  CreateTrackConfigOptions,
  Difficulty,
  ObstacleKind,
  ObstacleSequencePattern,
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
  'Strings',
  'Hashing',
  'Linked Lists',
  'Stacks and Queues',
  'Trees',
  'Heaps',
  'Graphs',
  'Disjoint Set Union',
  'Sorting',
  'Searching',
  'Recursion',
  'Backtracking',
  'Two Pointers',
  'Greedy Algorithms',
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
export const DEFAULT_SWEEPER_RADIUS = 1.38;
export const DEFAULT_SWEEPER_HUB_RADIUS = 0.32;
export const DEFAULT_SWEEPER_HUB_HEIGHT = 0.85;
export const DEFAULT_SWEEPER_ARM_RADIUS = 0.14;
export const DEFAULT_SWEEPER_ARM_HEIGHT = 0.52;
export const DEFAULT_SWEEPER_PERIOD_SECONDS = 2.8;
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

export interface RotatingSweeperRuntimeState {
  readonly baseAngleRadians: number;
  readonly armAnglesRadians: readonly number[];
  readonly radius: number;
  readonly hubRadius: number;
  readonly armRadius: number;
  readonly baseY: number;
  readonly armMinY: number;
  readonly armMaxY: number;
  readonly hubTopY: number;
  readonly periodSeconds: number;
  readonly direction: 1 | -1;
}

/**
 * Evaluates a `ROTATING_SWEEPER` hazard's exact angular rotation and collision bounds at
 * authoritative match time `elapsedSeconds`. Shared identically across competitors.
 */
export function getRotatingSweeperState(
  obstacle: TrackObstacle,
  elapsedSeconds: number,
): RotatingSweeperRuntimeState {
  const radius = Math.max(0.1, obstacle.sweeperRadius ?? DEFAULT_SWEEPER_RADIUS);
  const hubRadius = Math.max(0, Math.min(radius - 0.05, obstacle.sweeperHubRadius ?? DEFAULT_SWEEPER_HUB_RADIUS));
  const armRadius = Math.max(0.04, obstacle.sweeperArmRadius ?? DEFAULT_SWEEPER_ARM_RADIUS);
  const baseY = obstacle.minY ?? 0;
  const armCenterOffsetY = obstacle.sweeperArmHeight ?? DEFAULT_SWEEPER_ARM_HEIGHT;
  const armMinY = baseY + Math.max(0, armCenterOffsetY - armRadius);
  const armMaxY = baseY + armCenterOffsetY + armRadius;
  const hubTopY = Math.max(obstacle.height, baseY + DEFAULT_SWEEPER_HUB_HEIGHT);
  const periodSeconds =
    obstacle.sweeperPeriodSeconds && obstacle.sweeperPeriodSeconds > 0
      ? obstacle.sweeperPeriodSeconds
      : DEFAULT_SWEEPER_PERIOD_SECONDS;
  const phase = obstacle.sweeperPhaseOffset ?? 0;
  const direction: 1 | -1 = obstacle.sweeperDirection === -1 ? -1 : 1;
  const armCount: 1 | 2 = obstacle.sweeperArmCount === 2 ? 2 : 1;
  const baseAngleRadians =
    phase + direction * ((2 * Math.PI * elapsedSeconds) / periodSeconds);
  const armAnglesRadians: readonly number[] =
    armCount === 2 ? [baseAngleRadians, baseAngleRadians + Math.PI] : [baseAngleRadians];

  return {
    baseAngleRadians,
    armAnglesRadians,
    radius,
    hubRadius,
    armRadius,
    baseY,
    armMinY,
    armMaxY,
    hubTopY,
    periodSeconds,
    direction,
  };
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
  width = 1.5,
  moveRangeX = 1.05,
): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'MOVING_BARRIER',
    z,
    laneOffsetX: 0,
    width,
    minY: baseY,
    height: baseY + 2.2,
    depth: 0.6,
    moveRangeX,
    movePeriodSeconds,
    movePhaseOffset,
  };
}

export interface CreateRotatingSweeperOptions {
  readonly id: string;
  readonly segmentIndex: number;
  readonly z: number;
  readonly laneOffsetX?: number;
  readonly sweeperSpace?: 'LANE' | 'COURSE_CENTER';
  readonly baseY?: number;
  readonly radius?: number;
  readonly hubRadius?: number;
  readonly armRadius?: number;
  readonly armHeight?: number;
  readonly armCount?: 1 | 2;
  readonly periodSeconds?: number;
  readonly phaseOffset?: number;
  readonly direction?: 1 | -1;
}

/**
 * Creates a deterministic, lane-symmetric `ROTATING_SWEEPER` (clock-hand) obstacle.
 */
export function createRotatingSweeperObstacle(
  options: CreateRotatingSweeperOptions,
): TrackObstacle {
  const baseY = options.baseY ?? 0;
  const radius = options.radius ?? DEFAULT_SWEEPER_RADIUS;
  const hubRadius = options.hubRadius ?? DEFAULT_SWEEPER_HUB_RADIUS;
  const armRadius = options.armRadius ?? DEFAULT_SWEEPER_ARM_RADIUS;
  const armHeight = options.armHeight ?? DEFAULT_SWEEPER_ARM_HEIGHT;
  const armCount: 1 | 2 = options.armCount === 2 ? 2 : 1;
  const periodSeconds = options.periodSeconds ?? DEFAULT_SWEEPER_PERIOD_SECONDS;
  const phaseOffset = options.phaseOffset ?? 0;
  const direction: 1 | -1 = options.direction === -1 ? -1 : 1;
  const sweeperSpace = options.sweeperSpace ?? 'LANE';
  const defaultHubHeight =
    sweeperSpace === 'COURSE_CENTER' ? 1.65 : DEFAULT_SWEEPER_HUB_HEIGHT;

  return {
    id: options.id,
    segmentIndex: options.segmentIndex,
    kind: 'ROTATING_SWEEPER',
    z: options.z,
    laneOffsetX: options.laneOffsetX ?? 0,
    width: radius * 2,
    minY: baseY,
    height: Math.max(baseY + defaultHubHeight, baseY + armHeight + armRadius),
    depth: radius * 2,
    sweeperRadius: radius,
    sweeperHubRadius: hubRadius,
    sweeperArmRadius: armRadius,
    sweeperArmHeight: armHeight,
    sweeperArmCount: armCount,
    sweeperPeriodSeconds: periodSeconds,
    sweeperPhaseOffset: phaseOffset,
    sweeperDirection: direction,
    sweeperSpace,
  };
}

export interface ObstacleValidationIssue {
  readonly obstacleId: string;
  readonly field: string;
  readonly message: string;
}

/**
 * Validates obstacle parameters, physical avoidability, and (when `track` is supplied)
 * safe clearances from start, checkpoints, finish, and floating-platform gaps.
 */
export function validateTrackObstacle(
  obstacle: TrackObstacle,
  track?: TrackConfig,
): readonly ObstacleValidationIssue[] {
  const issues: ObstacleValidationIssue[] = [];
  const laneHalfWidth = track?.laneHalfWidth ?? DEFAULT_LANE_HALF_WIDTH;
  const jumpApexOffset =
    track !== undefined
      ? (track.jumpVelocity * track.jumpVelocity) / (2 * track.gravity)
      : (DEFAULT_JUMP_VELOCITY * DEFAULT_JUMP_VELOCITY) / (2 * DEFAULT_GRAVITY);

  if (!obstacle.id || obstacle.id.trim().length === 0) {
    issues.push({
      obstacleId: obstacle.id,
      field: 'id',
      message: 'Obstacle ID must be non-empty.',
    });
  }

  if (obstacle.kind === 'ROTATING_SWEEPER') {
    const radius = obstacle.sweeperRadius ?? 0;
    const hubRadius = obstacle.sweeperHubRadius ?? DEFAULT_SWEEPER_HUB_RADIUS;
    const armRadius = obstacle.sweeperArmRadius ?? DEFAULT_SWEEPER_ARM_RADIUS;
    const period = obstacle.sweeperPeriodSeconds ?? 0;
    const armHeight = obstacle.sweeperArmHeight ?? DEFAULT_SWEEPER_ARM_HEIGHT;
    const armCount = obstacle.sweeperArmCount ?? 1;
    const direction = obstacle.sweeperDirection ?? 1;

    if (!Number.isFinite(radius) || radius <= 0) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperRadius',
        message: 'sweeperRadius must be a positive finite number.',
      });
    }
    if (!Number.isFinite(hubRadius) || hubRadius < 0 || (radius > 0 && hubRadius >= radius)) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperHubRadius',
        message: 'sweeperHubRadius must be in [0, sweeperRadius).',
      });
    }
    if (!Number.isFinite(armRadius) || armRadius <= 0) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperArmRadius',
        message: 'sweeperArmRadius must be positive.',
      });
    }
    if (!Number.isFinite(period) || period <= 0) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperPeriodSeconds',
        message: 'sweeperPeriodSeconds must be positive.',
      });
    }
    if (armCount !== 1 && armCount !== 2) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperArmCount',
        message: 'sweeperArmCount must be 1 or 2.',
      });
    }
    if (direction !== 1 && direction !== -1) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperDirection',
        message: 'sweeperDirection must be 1 or -1.',
      });
    }

    const armBottomOffset = armHeight - armRadius;
    const armTopOffset = armHeight + armRadius;
    const canJumpOver = armTopOffset <= jumpApexOffset - 0.35;
    const canSlideUnder = armBottomOffset >= PLAYER_HITBOX.slideHeight + 0.1;
    const leftBypassGap = obstacle.laneOffsetX + laneHalfWidth - radius;
    const rightBypassGap = laneHalfWidth - obstacle.laneOffsetX - radius;
    const canBypassLaterally =
      Math.max(leftBypassGap, rightBypassGap) >= PLAYER_HITBOX.halfWidth * 2;
    if (!canJumpOver && !canSlideUnder && !canBypassLaterally) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'sweeperArmHeight',
        message: 'Sweeper cannot be cleared by jumping, sliding, or lateral bypass.',
      });
    }
  }

  if (track) {
    const reachZ =
      obstacle.kind === 'ROTATING_SWEEPER'
        ? Math.max(obstacle.depth / 2, obstacle.sweeperRadius ?? DEFAULT_SWEEPER_RADIUS)
        : obstacle.depth / 2;
    const minExtentZ = obstacle.z - reachZ;
    const maxExtentZ = obstacle.z + reachZ;

    const gateBuffer =
      track.courseProfile === 'compact' ? 8 : SAFE_CHECKPOINT_BUFFER_METERS;
    if (Math.abs(obstacle.z - track.startZ) - reachZ < gateBuffer - 1e-6) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'z',
        message: 'Obstacle violates start platform safety buffer.',
      });
    }
    if (Math.abs(obstacle.z - track.finishZ) - reachZ < gateBuffer - 1e-6) {
      issues.push({
        obstacleId: obstacle.id,
        field: 'z',
        message: 'Obstacle violates finish line safety buffer.',
      });
    }
    for (const cp of track.checkpoints) {
      if (Math.abs(obstacle.z - cp.z) - reachZ < gateBuffer - 1e-6) {
        issues.push({
          obstacleId: obstacle.id,
          field: 'z',
          message: `Obstacle violates checkpoint ${cp.index} safety buffer.`,
        });
      }
    }

    if (track.platforms.some((p) => p.hasGapBefore || p.hasGapAfter)) {
      const host = track.platforms.find(
        (p) =>
          p.segmentIndex === obstacle.segmentIndex &&
          maxExtentZ <= p.startZ + 1e-6 &&
          minExtentZ >= p.endZ - 1e-6,
      );
      if (!host) {
        issues.push({
          obstacleId: obstacle.id,
          field: 'z',
          message: 'Obstacle extends over or beyond a platform gap boundary.',
        });
      } else {
        const minEdgeClearance =
          host.style === 'CLOCK_ARENA' || obstacle.sweeperSpace === 'COURSE_CENTER'
            ? 0.8
            : SAFE_POST_GAP_RUNWAY_METERS;
        const minTakeoffClearance =
          host.style === 'CLOCK_ARENA' || obstacle.sweeperSpace === 'COURSE_CENTER'
            ? 0.8
            : SAFE_PRE_GAP_RUNWAY_METERS;
        if (host.hasGapBefore && host.startZ - maxExtentZ < minEdgeClearance - 1e-6) {
          issues.push({
            obstacleId: obstacle.id,
            field: 'z',
            message: 'Obstacle violates post-gap landing runway distance.',
          });
        }
        if (host.hasGapAfter && minExtentZ - host.endZ < minTakeoffClearance - 1e-6) {
          issues.push({
            obstacleId: obstacle.id,
            field: 'z',
            message: 'Obstacle violates pre-gap takeoff runway distance.',
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Validates all obstacles on a `TrackConfig` for unique IDs, valid dimensions, avoidability,
 * and gap/checkpoint/respawn buffer compliance.
 */
export function validateTrackObstacles(
  track: TrackConfig,
): readonly ObstacleValidationIssue[] {
  const issues: ObstacleValidationIssue[] = [];
  const seenIds = new Set<string>();
  const bySegment = new Map<number, TrackObstacle[]>();

  for (const obs of track.obstacles) {
    if (seenIds.has(obs.id)) {
      issues.push({
        obstacleId: obs.id,
        field: 'id',
        message: `Duplicate obstacle ID "${obs.id}".`,
      });
    }
    seenIds.add(obs.id);
    issues.push(...validateTrackObstacle(obs, track));
    const list = bySegment.get(obs.segmentIndex) ?? [];
    list.push(obs);
    bySegment.set(obs.segmentIndex, list);
  }

  const minGapBetweenObstacles = track.courseProfile === 'compact' ? 7.5 : 9.0;
  for (const segList of bySegment.values()) {
    const ordered = [...segList].sort((a, b) => b.z - a.z);
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const a = ordered[i];
      const b = ordered[i + 1];
      const reachA =
        a.kind === 'ROTATING_SWEEPER'
          ? Math.max(a.depth / 2, a.sweeperRadius ?? DEFAULT_SWEEPER_RADIUS)
          : a.depth / 2;
      const reachB =
        b.kind === 'ROTATING_SWEEPER'
          ? Math.max(b.depth / 2, b.sweeperRadius ?? DEFAULT_SWEEPER_RADIUS)
          : b.depth / 2;
      const gap = a.z - reachA - (b.z + reachB);
      if (gap < minGapBetweenObstacles - 1e-6) {
        issues.push({
          obstacleId: b.id,
          field: 'z',
          message: `Insufficient reaction separation (${gap.toFixed(2)}m) after obstacle "${a.id}".`,
        });
      }
    }
  }

  return issues;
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

    // Segment 1: Giant Broken-Road Clock Crossing
    // Entry Bridge terminates before open air -> Giant Circular Clock Disc in the gap -> separate Exit Bridge
    if (idx === 1) {
      const anchorLen = 25 + (segHash & 2); // 25..27m safe Gate 1 exit / entry bridge
      const clockRadius = 11.6; // 23.2m diameter circular sky disc spanning both P1 & P2 lanes
      const gap1 = 3.85 + (((segHash >>> 5) & 1) * 0.1); // 3.85..3.95 center (~4.45..4.55 at lane x=+-3.5)
      const gap2 = 3.85 + (((segHash >>> 11) & 1) * 0.1);
      const gap3 = gapWidthFor(segHash >>> 13, 4.4);

      const p0Start = seg.fromZ;
      const p0End = p0Start - anchorLen;
      const p1Start = Math.round((p0End - gap1) * 100) / 100;
      const p1End = Math.round((p1Start - clockRadius * 2) * 100) / 100;
      const p2Start = Math.round((p1End - gap2) * 100) / 100;
      const remaining = p2Start - seg.toZ - gap3;
      const approachLen = Math.max(22, Math.min(25, Math.round(remaining * 0.42)));
      const p2End = Math.round((p2Start - (remaining - approachLen)) * 100) / 100;
      const p3Start = Math.round((p2End - gap3) * 100) / 100;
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
          id: `plat-${idx}-clock`,
          segmentIndex: idx,
          startZ: p1Start,
          endZ: p1End,
          topY: 0,
          style: 'CLOCK_ARENA',
          shape: 'CIRCLE',
          circleRadius: clockRadius,
          hasGapBefore: true,
          hasGapAfter: true,
        },
        {
          id: `plat-${idx}-exit`,
          segmentIndex: idx,
          startZ: p2Start,
          endZ: p2End,
          topY: 0,
          style: 'SKY_BRIDGE',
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
      continue;
    }

    // Standard full-course segment (>= 90m, e.g. 115m / 110m):
    // Alternates between 3-island challenge gauntlets (hosting 2-3 obstacle sequences on a ~58m mid deck)
    // and 4-island stepping runs (hosting 3 gaps, elevated islands, and single-obstacle landings).
    const useLongGauntletMid =
      isFinalSprint ||
      idx === 3 ||
      (idx >= 2 && ((segHash >>> 17) & 1) === 1);

    if (useLongGauntletMid) {
      const anchorLen = 24 + (segHash & 2); // 24..26m safe start/gate anchor island
      const midElevated = ((segHash >>> 2) & 1) === 1;
      const midTopY = midElevated ? 0.45 : 0;
      const gap1 = gapWidthFor(segHash >>> 5, midTopY > 0 ? 4.2 : 4.5);
      const gap2 = gapWidthFor(segHash >>> 11, 4.4);
      const remaining = segLen - anchorLen - (gap1 + gap2);
      const approachLen = Math.max(22, Math.min(25, Math.round(remaining * 0.28)));
      const midLen = Math.round((remaining - approachLen) * 100) / 100;

      const p0Start = seg.fromZ;
      const p0End = p0Start - anchorLen;
      const p1Start = p0End - gap1;
      const p1End = p1Start - midLen;
      const p2Start = p1End - gap2;
      const p2End = seg.toZ - tailExtension;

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
          id: `plat-${idx}-gauntlet`,
          segmentIndex: idx,
          startZ: p1Start,
          endZ: p1End,
          topY: midTopY,
          style: idx === 3 || midTopY === 0 ? 'SKY_BRIDGE' : 'FLOATING_ISLAND',
          ...(idx === 3 ? { halfWidth: 1.68 } : {}),
          hasGapBefore: true,
          hasGapAfter: true,
        },
        {
          id: `plat-${idx}-approach`,
          segmentIndex: idx,
          startZ: p2Start,
          endZ: p2End,
          topY: 0,
          style: 'ANCHOR_ISLAND',
          hasGapBefore: true,
          hasGapAfter: false,
        },
      );
      continue;
    }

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
 * Returns the leading/trailing Z coordinate of `plat` at lateral position `x`
 * (evaluating the circular rim chord for `shape === 'CIRCLE'`).
 */
export function resolvePlatformEdgeBeforeZ(plat: TrackPlatform, x: number): number {
  if (plat.shape === 'CIRCLE' && plat.circleRadius) {
    const cz = (plat.startZ + plat.endZ) * 0.5;
    const clampedX = Math.min(Math.abs(x), plat.circleRadius);
    return cz + Math.sqrt(Math.max(0, plat.circleRadius * plat.circleRadius - clampedX * clampedX));
  }
  return plat.startZ;
}

export function resolvePlatformEdgeAfterZ(plat: TrackPlatform, x: number): number {
  if (plat.shape === 'CIRCLE' && plat.circleRadius) {
    const cz = (plat.startZ + plat.endZ) * 0.5;
    const clampedX = Math.min(Math.abs(x), plat.circleRadius);
    return cz - Math.sqrt(Math.max(0, plat.circleRadius * plat.circleRadius - clampedX * clampedX));
  }
  return plat.endZ;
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
    if (laneCenterX !== undefined) {
      const allowedHalfWidth = (plat.halfWidth ?? track.laneHalfWidth) + PLATFORM_EDGE_SUPPORT_MARGIN;
      if (Math.abs(x - laneCenterX) > allowedHalfWidth) {
        continue;
      }
    }
    if (plat.shape === 'CIRCLE' && plat.circleRadius) {
      const cz = (plat.startZ + plat.endZ) * 0.5;
      const dist = Math.hypot(x, z - cz);
      if (dist > plat.circleRadius + PLATFORM_EDGE_SUPPORT_MARGIN) {
        continue;
      }
    } else if (
      z > plat.startZ + PLATFORM_EDGE_SUPPORT_MARGIN ||
      z < plat.endZ - PLATFORM_EDGE_SUPPORT_MARGIN
    ) {
      continue;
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

interface DifficultyObstacleBalance {
  readonly sequenceSpacingMeters: number;
  readonly movingWidth: number;
  readonly movingRangeX: number;
  readonly movingPeriods: readonly number[];
  readonly sweeperRadius: number;
  readonly sweeperPeriods: readonly number[];
  readonly twoArmFromSegment: number;
  readonly tripleFromSegment: number;
  readonly doubleFromSegment: number;
}

const DIFFICULTY_OBSTACLE_BALANCE: Readonly<Record<Difficulty, DifficultyObstacleBalance>> = {
  easy: {
    sequenceSpacingMeters: 15.2,
    movingWidth: 1.32,
    movingRangeX: 0.96,
    movingPeriods: [2.75, 2.6, 2.45],
    sweeperRadius: 1.24,
    sweeperPeriods: [3.2, 3.05, 2.95],
    twoArmFromSegment: 5,
    tripleFromSegment: 5,
    doubleFromSegment: 2,
  },
  medium: {
    sequenceSpacingMeters: 14.0,
    movingWidth: 1.5,
    movingRangeX: 1.05,
    movingPeriods: [2.35, 2.2, 2.05],
    sweeperRadius: 1.34,
    sweeperPeriods: [2.85, 2.7, 2.55],
    twoArmFromSegment: 3,
    tripleFromSegment: 3,
    doubleFromSegment: 1,
  },
  hard: {
    sequenceSpacingMeters: 12.6,
    movingWidth: 1.62,
    movingRangeX: 1.05,
    movingPeriods: [2.05, 1.9, 1.8],
    sweeperRadius: 1.38,
    sweeperPeriods: [2.5, 2.4, 2.3],
    twoArmFromSegment: 1,
    tripleFromSegment: 2,
    doubleFromSegment: 1,
  },
};

const DOUBLE_SEQUENCE_RECIPES: readonly (readonly [ObstacleKind, ObstacleKind])[] = [
  ['STATIC_HURDLE', 'OVERHEAD_BARRIER'],
  ['OVERHEAD_BARRIER', 'MOVING_BARRIER'],
  ['MOVING_BARRIER', 'ROTATING_SWEEPER'],
  ['ROTATING_SWEEPER', 'STATIC_HURDLE'],
  ['STATIC_HURDLE', 'MOVING_BARRIER'],
];

const TRIPLE_SEQUENCE_RECIPES: readonly (readonly [ObstacleKind, ObstacleKind, ObstacleKind])[] = [
  ['STATIC_HURDLE', 'OVERHEAD_BARRIER', 'STATIC_HURDLE'],
  ['MOVING_BARRIER', 'STATIC_HURDLE', 'ROTATING_SWEEPER'],
  ['ROTATING_SWEEPER', 'OVERHEAD_BARRIER', 'MOVING_BARRIER'],
  ['OVERHEAD_BARRIER', 'MOVING_BARRIER', 'ROTATING_SWEEPER'],
];

const FINALE_SEQUENCE_RECIPES: readonly (readonly [ObstacleKind, ObstacleKind, ObstacleKind])[] = [
  ['STATIC_HURDLE', 'OVERHEAD_BARRIER', 'ROTATING_SWEEPER'],
  ['ROTATING_SWEEPER', 'OVERHEAD_BARRIER', 'MOVING_BARRIER'],
  ['MOVING_BARRIER', 'ROTATING_SWEEPER', 'STATIC_HURDLE'],
];

function selectSequencePatternForSegment(
  segmentIndex: number,
  isFinalSprint: boolean,
  segHash: number,
  balance: DifficultyObstacleBalance,
  usableSpan: number,
): { readonly pattern: ObstacleSequencePattern; readonly kinds: readonly ObstacleKind[] } {
  const canFitTriple = usableSpan >= balance.sequenceSpacingMeters * 2 + 3.2;
  const canFitDouble = usableSpan >= balance.sequenceSpacingMeters + 3.2;

  if (isFinalSprint && segmentIndex >= balance.tripleFromSegment && canFitTriple) {
    const recipe =
      FINALE_SEQUENCE_RECIPES[(segHash >>> 8) % FINALE_SEQUENCE_RECIPES.length];
    return { pattern: 'FINALE_GAUNTLET', kinds: recipe };
  }

  if (
    segmentIndex >= balance.tripleFromSegment &&
    canFitTriple &&
    (segmentIndex === 3 || ((segHash >>> 12) & 1) === 1)
  ) {
    const recipe =
      TRIPLE_SEQUENCE_RECIPES[(segmentIndex + (segHash >>> 14)) % TRIPLE_SEQUENCE_RECIPES.length];
    return { pattern: 'TRIPLE_CHALLENGE', kinds: recipe };
  }

  if (segmentIndex >= balance.doubleFromSegment && canFitDouble) {
    const recipe =
      DOUBLE_SEQUENCE_RECIPES[(segmentIndex + (segHash >>> 16)) % DOUBLE_SEQUENCE_RECIPES.length];
    return { pattern: 'DOUBLE_COMBO', kinds: recipe };
  }

  const singleKinds: readonly ObstacleKind[] =
    segmentIndex === 0
      ? ['STATIC_HURDLE', 'OVERHEAD_BARRIER']
      : ['STATIC_HURDLE', 'OVERHEAD_BARRIER', 'MOVING_BARRIER', 'ROTATING_SWEEPER'];
  return {
    pattern: 'SINGLE_INTRO',
    kinds: [singleKinds[(segmentIndex + (segHash >>> 16)) % singleKinds.length]],
  };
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
  difficulty: Difficulty = 'medium',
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

  // Gap-aware, difficulty-scaled sequence generation for full floating-island courses:
  // Enforces >= 10m post-gap landing, >= 10m pre-gap takeoff, >= 12m checkpoint/respawn buffers,
  // and consistent reaction-time spacing between consecutive obstacles.
  const balance = DIFFICULTY_OBSTACLE_BALANCE[difficulty] ?? DIFFICULTY_OBSTACLE_BALANCE.medium;
  const allPlatforms = platforms ?? [];

  const instantiateObstacle = (
    kind: ObstacleKind,
    idPrefix: string,
    segmentIndex: number,
    z: number,
    baseY: number,
    stepHash: number,
    slotIndex: number,
    maxSweeperRadius: number,
  ): TrackObstacle => {
    const phase = (((stepHash & 0xffff) / 65536) * Math.PI * 2 + slotIndex * 1.35) % (Math.PI * 2);
    if (kind === 'STATIC_HURDLE') {
      return createHurdleObstacle(`${idPrefix}-hurdle`, segmentIndex, z, baseY);
    }
    if (kind === 'OVERHEAD_BARRIER') {
      return createOverheadObstacle(`${idPrefix}-overhead`, segmentIndex, z, baseY);
    }
    if (kind === 'MOVING_BARRIER') {
      const period =
        balance.movingPeriods[(segmentIndex + slotIndex) % balance.movingPeriods.length];
      return createMovingObstacle(
        `${idPrefix}-moving`,
        segmentIndex,
        z,
        period,
        phase,
        baseY,
        balance.movingWidth,
        balance.movingRangeX,
      );
    }

    const direction: 1 | -1 = ((stepHash >>> (18 + slotIndex)) & 1) === 1 ? -1 : 1;
    const armCount: 1 | 2 =
      segmentIndex >= balance.twoArmFromSegment && ((stepHash >>> (20 + slotIndex)) & 1) === 1
        ? 2
        : 1;
    const basePeriod =
      balance.sweeperPeriods[(segmentIndex + slotIndex) % balance.sweeperPeriods.length];
    const sweeperPeriod = armCount === 2 ? Math.max(2.6, basePeriod) : basePeriod;
    return createRotatingSweeperObstacle({
      id: `${idPrefix}-sweeper`,
      segmentIndex,
      z,
      baseY,
      radius: Math.max(1.1, Math.min(balance.sweeperRadius, maxSweeperRadius)),
      armCount,
      periodSeconds: sweeperPeriod,
      phaseOffset: phase,
      direction,
    });
  };

  for (const seg of segmentBounds) {
    const idx = seg.index;
    const isFinalSprint = idx === checkpoints.length;
    const segHash = hashObstacleSeed(seed, idx);
    const segPlatforms = allPlatforms.filter(
      (p) => p.segmentIndex === idx && p.hasGapBefore && p.hasGapAfter,
    );

    segPlatforms.forEach((plat, pIdx) => {
      const platHash = hashObstacleSeed(segHash, idx * 17 + pIdx);
      const safeHighZ = plat.startZ - SAFE_POST_GAP_RUNWAY_METERS;
      const safeLowZ = plat.endZ + SAFE_PRE_GAP_RUNWAY_METERS;
      const centerZ = Math.round(((plat.startZ + plat.endZ) * 0.5) * 100) / 100;

      // Dedicated Giant Broken-Road Clock Gap hazard centered across BOTH racing lanes
      if (plat.style === 'CLOCK_ARENA') {
        const direction: 1 | -1 = ((platHash >>> 18) & 1) === 1 ? -1 : 1;
        const armCount: 1 | 2 = difficulty === 'easy' ? 1 : 2;
        const periodSeconds =
          difficulty === 'hard' ? 7.0 : difficulty === 'medium' ? 7.8 : 6.8;
        const phase = ((platHash & 0xffff) / 65536) * Math.PI * 2;
        obstacles.push(
          createRotatingSweeperObstacle({
            id: `obs-${idx}-${pIdx}-giant-clock`,
            segmentIndex: idx,
            z: centerZ,
            baseY: plat.topY,
            laneOffsetX: 0,
            sweeperSpace: 'COURSE_CENTER',
            radius: 6.75,
            hubRadius: 1.4,
            armRadius: 0.2,
            armHeight: 0.5,
            armCount,
            periodSeconds,
            phaseOffset: phase,
            direction,
          }),
        );
        return;
      }

      if (safeHighZ < safeLowZ) {
        return;
      }

      const usableSpan = safeHighZ - safeLowZ;
      const seqCenterZ = Math.round(((safeHighZ + safeLowZ) * 0.5) * 100) / 100;
      const maxSweeperRadius = Math.round(((usableSpan * 0.5) - 0.05) * 100) / 100;
      const isLongGauntlet = usableSpan >= balance.sequenceSpacingMeters + 3.2;

      if (isLongGauntlet) {
        const selection = selectSequencePatternForSegment(
          idx,
          isFinalSprint,
          platHash,
          balance,
          usableSpan,
        );
        const count = selection.kinds.length;
        const step = balance.sequenceSpacingMeters;
        const startOffset = ((count - 1) * step) * 0.5;

        selection.kinds.forEach((kind, kIdx) => {
          const z = Math.round((seqCenterZ + startOffset - kIdx * step) * 100) / 100;
          const slotMaxRadius = Math.min(
            safeHighZ - z - 0.05,
            z - safeLowZ - 0.05,
          );
          const resolvedKind: ObstacleKind =
            kind === 'ROTATING_SWEEPER' && slotMaxRadius < 1.1 ? 'STATIC_HURDLE' : kind;

          obstacles.push(
            instantiateObstacle(
              resolvedKind,
              `obs-${idx}-${pIdx}-s${kIdx}`,
              idx,
              z,
              plat.topY,
              platHash,
              kIdx,
              slotMaxRadius,
            ),
          );
        });
        return;
      }

      // Shorter stepping islands (between 3 gaps): focused 1-obstacle hazard
      const singleCanSweeper = idx >= 1 && maxSweeperRadius >= 1.1;
      const kindChoices: readonly ObstacleKind[] =
        idx === 0 && pIdx === 0
          ? ['STATIC_HURDLE']
          : idx === 0
            ? ['OVERHEAD_BARRIER', 'MOVING_BARRIER']
            : singleCanSweeper
              ? ['STATIC_HURDLE', 'OVERHEAD_BARRIER', 'MOVING_BARRIER', 'ROTATING_SWEEPER']
              : ['STATIC_HURDLE', 'OVERHEAD_BARRIER', 'MOVING_BARRIER'];

      const forceSweeperGate1 = idx === 1 && pIdx === 1 && singleCanSweeper;
      const chosenKind: ObstacleKind = forceSweeperGate1
        ? 'ROTATING_SWEEPER'
        : kindChoices[(idx + pIdx + (platHash >>> 16)) % kindChoices.length];

      obstacles.push(
        instantiateObstacle(
          chosenKind,
          `obs-${idx}-${pIdx}`,
          idx,
          seqCenterZ,
          plat.topY,
          platHash,
          pIdx,
          maxSweeperRadius,
        ),
      );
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
  difficultyArg: Difficulty = 'medium',
): TrackConfig {
  const options: CreateTrackConfigOptions =
    typeof checkpointCountOrOptions === 'number'
      ? { checkpointCount: checkpointCountOrOptions, seed: seedArg, difficulty: difficultyArg }
      : checkpointCountOrOptions;

  const checkpointCount = options.checkpointCount ?? DEFAULT_CHECKPOINT_COUNT;
  const seed = options.seed ?? seedArg;
  const courseProfile: CourseProfile = options.courseProfile ?? DEFAULT_COURSE_PROFILE;
  const difficulty: Difficulty = options.difficulty ?? difficultyArg;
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
  const curve = buildCourseCurve(startZ, finishZ, courseProfile, seed);
  const obstacles = buildTrackObstacles(
    checkpoints,
    startZ,
    finishZ,
    seed,
    platforms,
    difficulty,
  );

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
    curve,
    checkpoints,
    platforms,
    obstacles,
  };
}

export function createFullCourseTrackConfig(
  checkpointCount = DEFAULT_CHECKPOINT_COUNT,
  seed = 0x5f3759df,
  difficulty: Difficulty = 'medium',
): TrackConfig {
  return createTrackConfig({
    checkpointCount,
    seed,
    courseProfile: 'full',
    difficulty,
  });
}
