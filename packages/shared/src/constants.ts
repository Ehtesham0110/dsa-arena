import type {
  AutoRivalConfig,
  Difficulty,
  PlayerInput,
  PuzzleCategory,
  TimeoutPolicy,
  TrackCheckpoint,
  TrackConfig,
  TrackObstacle,
} from './types';

export const STARTING_HEARTS = 3;
export const WRONG_ANSWER_COOLDOWN_SECONDS = 0.75;

export const DEFAULT_CHECKPOINT_COUNT = 5;
export const SEGMENT_LENGTH = 30;
export const FINISH_SEGMENT_LENGTH = 35;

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

function createHurdleObstacle(id: string, segmentIndex: number, z: number): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'STATIC_HURDLE',
    z,
    laneOffsetX: 0,
    width: 3.3,
    minY: 0,
    height: 1.0,
    depth: 0.55,
  };
}

function createOverheadObstacle(id: string, segmentIndex: number, z: number): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'OVERHEAD_BARRIER',
    z,
    laneOffsetX: 0,
    width: 3.3,
    minY: OVERHEAD_BARRIER_MIN_Y,
    height: OVERHEAD_BARRIER_HEIGHT,
    depth: 0.65,
  };
}

function createMovingObstacle(
  id: string,
  segmentIndex: number,
  z: number,
  movePeriodSeconds: number,
  movePhaseOffset: number,
): TrackObstacle {
  return {
    id,
    segmentIndex,
    kind: 'MOVING_BARRIER',
    z,
    laneOffsetX: 0,
    width: 1.5,
    minY: 0,
    height: 2.2,
    depth: 0.6,
    moveRangeX: 1.05,
    movePeriodSeconds,
    movePhaseOffset,
  };
}

/**
 * Builds deterministic, seed-reproducible, lane-symmetric obstacles placed cleanly in
 * the mid-zone of each track segment, leaving generous clearance around start, checkpoints, and finish.
 */
export function buildTrackObstacles(
  checkpoints: readonly TrackCheckpoint[],
  startZ = 0,
  finishZ = -185,
  seed = 0x5f3759df,
): readonly TrackObstacle[] {
  const obstacles: TrackObstacle[] = [];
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
  checkpointCount = DEFAULT_CHECKPOINT_COUNT,
  seed = 0x5f3759df,
): TrackConfig {
  const startZ = 0;
  const checkpoints = buildTrackCheckpoints(checkpointCount, startZ, SEGMENT_LENGTH);
  const lastCheckpointZ = checkpoints[checkpoints.length - 1].z;
  const finishZ = lastCheckpointZ - FINISH_SEGMENT_LENGTH;
  const obstacles = buildTrackObstacles(checkpoints, startZ, finishZ, seed);

  return {
    startZ,
    finishZ,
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
    obstacles,
  };
}
