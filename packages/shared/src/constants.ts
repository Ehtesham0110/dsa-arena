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
export const DEFAULT_BACKWARD_SPEED = 6;
export const DEFAULT_STRAFE_SPEED = 7;

export const DEFAULT_JUMP_VELOCITY = 11.2;
export const DEFAULT_GRAVITY = 36;
export const OBSTACLE_STAGGER_SECONDS = 0.45;
export const OBSTACLE_INVULN_SECONDS = 0.9;
export const PLAYER_HITBOX = {
  halfWidth: 0.38,
  height: 2.1,
  halfDepth: 0.28,
} as const;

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
  accuracy: 0.78,
  minThinkSeconds: 2.5,
  maxThinkSeconds: 4.5,
};

export const IDLE_INPUT: PlayerInput = {
  forward: false,
  backward: false,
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

/**
 * Builds deterministic, lane-symmetric obstacles placed cleanly in the mid-zone
 * of each track segment, leaving generous clearance around start, checkpoints, and finish.
 */
export function buildTrackObstacles(
  checkpoints: readonly TrackCheckpoint[],
  startZ = 0,
  finishZ = -185,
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
  const movingPhases = [0, Math.PI / 2, Math.PI, 0.7, 1.4];

  for (const seg of segmentBounds) {
    const length = seg.fromZ - seg.toZ;
    if (length < 20) {
      continue;
    }

    const idx = seg.index;
    const isFinalSprint = idx === checkpoints.length;

    if (idx === 0) {
      obstacles.push({
        id: `obs-${idx}-hurdle`,
        segmentIndex: idx,
        kind: 'STATIC_HURDLE',
        z: seg.fromZ - 15,
        laneOffsetX: 0,
        width: 3.3,
        height: 1.0,
        depth: 0.55,
      });
    } else if (idx === 1 && !isFinalSprint) {
      obstacles.push({
        id: `obs-${idx}-moving`,
        segmentIndex: idx,
        kind: 'MOVING_BARRIER',
        z: seg.fromZ - 15,
        laneOffsetX: 0,
        width: 1.5,
        height: 2.2,
        depth: 0.6,
        moveRangeX: 1.05,
        movePeriodSeconds: movingPeriods[0],
        movePhaseOffset: movingPhases[0],
      });
    } else {
      const hurdleFirst = idx % 2 === 0;
      const firstZ = seg.fromZ - 11;
      const secondZ = seg.fromZ - 21;
      const periodIdx = idx % movingPeriods.length;

      obstacles.push({
        id: `obs-${idx}-hurdle`,
        segmentIndex: idx,
        kind: 'STATIC_HURDLE',
        z: hurdleFirst ? firstZ : secondZ,
        laneOffsetX: 0,
        width: 3.3,
        height: 1.0,
        depth: 0.55,
      });
      obstacles.push({
        id: `obs-${idx}-moving`,
        segmentIndex: idx,
        kind: 'MOVING_BARRIER',
        z: hurdleFirst ? secondZ : firstZ,
        laneOffsetX: 0,
        width: 1.5,
        height: 2.2,
        depth: 0.6,
        moveRangeX: 1.05,
        movePeriodSeconds: movingPeriods[periodIdx],
        movePhaseOffset: movingPhases[periodIdx],
      });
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

export function createTrackConfig(checkpointCount = DEFAULT_CHECKPOINT_COUNT): TrackConfig {
  const startZ = 0;
  const checkpoints = buildTrackCheckpoints(checkpointCount, startZ, SEGMENT_LENGTH);
  const lastCheckpointZ = checkpoints[checkpoints.length - 1].z;
  const finishZ = lastCheckpointZ - FINISH_SEGMENT_LENGTH;
  const obstacles = buildTrackObstacles(checkpoints, startZ, finishZ);

  return {
    startZ,
    finishZ,
    laneCenters: { ...DEFAULT_LANE_CENTERS },
    laneHalfWidth: DEFAULT_LANE_HALF_WIDTH,
    forwardSpeed: DEFAULT_FORWARD_SPEED,
    backwardSpeed: DEFAULT_BACKWARD_SPEED,
    strafeSpeed: DEFAULT_STRAFE_SPEED,
    jumpVelocity: DEFAULT_JUMP_VELOCITY,
    gravity: DEFAULT_GRAVITY,
    checkpoints,
    obstacles,
  };
}
