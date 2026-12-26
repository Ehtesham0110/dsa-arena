import { applyPlayerAnswerSubmission, resolveMatchOutcomeState } from './commands';
import {
  AUTO_RIVAL_ACCURACY_BY_DIFFICULTY,
  DEFAULT_AUTO_RIVAL_CONFIG,
  DEFAULT_CHECKPOINT_COUNT,
  DEFAULT_TIMEOUT_POLICY,
  IDLE_INPUT,
  MAX_SIMULATION_DT,
  OBSTACLE_INVULN_SECONDS,
  OBSTACLE_KNOCKBACK_Z,
  OBSTACLE_STAGGER_SECONDS,
  PLAYER_HITBOX,
  STARTING_HEARTS,
  createTrackConfig,
  getObstacleLaneOffsetX,
} from './constants';
import {
  nextRandom,
  randomRange,
  resolveMatchSeed,
  selectMatchDifficulty,
  selectMatchPuzzles,
} from './puzzles';
import type {
  AutoRivalConfig,
  AutoRivalState,
  CreateMatchOptions,
  Difficulty,
  MatchConfig,
  MatchState,
  Player2Mode,
  PlayerCheckpointState,
  PlayerId,
  PlayerInput,
  PlayerState,
  PuzzleDefinition,
  TickAnswerSubmissions,
  TimeoutPolicy,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveAutoRivalConfig(
  difficulty: Difficulty,
  partial?: Partial<AutoRivalConfig>,
): AutoRivalConfig {
  const speedFactor = clamp(
    partial?.speedFactor ?? DEFAULT_AUTO_RIVAL_CONFIG.speedFactor,
    0.1,
    1,
  );
  const defaultAccuracy =
    AUTO_RIVAL_ACCURACY_BY_DIFFICULTY[difficulty] ?? DEFAULT_AUTO_RIVAL_CONFIG.accuracy;
  const accuracy = clamp(partial?.accuracy ?? defaultAccuracy, 0, 1);
  const minThinkSeconds = Math.max(
    0,
    partial?.minThinkSeconds ?? DEFAULT_AUTO_RIVAL_CONFIG.minThinkSeconds,
  );
  const maxThinkSeconds = Math.max(
    minThinkSeconds,
    partial?.maxThinkSeconds ?? DEFAULT_AUTO_RIVAL_CONFIG.maxThinkSeconds,
  );

  return {
    speedFactor,
    accuracy,
    minThinkSeconds,
    maxThinkSeconds,
  };
}

function createInitialCheckpoints(
  puzzles: readonly PuzzleDefinition[],
): readonly PlayerCheckpointState[] {
  return puzzles.map((puzzle, index) => ({
    checkpointIndex: index,
    status: 'LOCKED',
    timeRemainingSeconds: puzzle.timeLimitSeconds,
    cooldownRemainingSeconds: 0,
    attempts: 0,
    timedOutCount: 0,
    lastSelectedOptionIndex: null,
    feedback: {
      kind: 'NONE',
      message: '',
    },
  }));
}

function createInitialPlayerState(
  id: PlayerId,
  label: string,
  laneX: number,
  startZ: number,
  puzzles: readonly PuzzleDefinition[],
): PlayerState {
  return {
    id,
    label,
    position: { x: laneX, y: 0, z: startZ },
    velocityY: 0,
    velocityZ: 0,
    isGrounded: true,
    slideRemainingSeconds: 0,
    slideCooldownRemainingSeconds: 0,
    staggerRemainingSeconds: 0,
    invulnerableRemainingSeconds: 0,
    lastLandedAtSeconds: null,
    lastHitAtSeconds: null,
    hearts: STARTING_HEARTS,
    maxHearts: STARTING_HEARTS,
    status: 'RACING',
    currentCheckpointIndex: 0,
    checkpoints: createInitialCheckpoints(puzzles),
    finishTimeSeconds: null,
  };
}

function resolveSegmentStartZ(state: MatchState, checkpointIndex: number): number {
  if (checkpointIndex <= 0) {
    return state.config.track.startZ;
  }
  return state.config.track.checkpoints[checkpointIndex - 1].z;
}

function replaceCheckpointAt(
  checkpoints: readonly PlayerCheckpointState[],
  index: number,
  updated: PlayerCheckpointState,
): readonly PlayerCheckpointState[] {
  return checkpoints.map((cp, i) => (i === index ? updated : cp));
}

function applyTimeoutPolicy(
  state: MatchState,
  player: PlayerState,
  cpIndex: number,
  cpState: PlayerCheckpointState,
  puzzle: PuzzleDefinition,
  policy: TimeoutPolicy,
): PlayerState {
  const timedOutCount = cpState.timedOutCount + 1;

  if (policy.mode === 'COOLDOWN_RETRY') {
    const cooldownSeconds = Math.max(0, policy.cooldownSeconds);
    if (cooldownSeconds === 0) {
      const resetCheckpoint: PlayerCheckpointState = {
        ...cpState,
        timeRemainingSeconds: puzzle.timeLimitSeconds,
        cooldownRemainingSeconds: 0,
        timedOutCount,
        lastSelectedOptionIndex: null,
        feedback: {
          kind: 'TIMED_OUT',
          message: 'Time expired! Timer reset — try again.',
        },
      };
      return {
        ...player,
        checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, resetCheckpoint),
      };
    }

    const cooledCheckpoint: PlayerCheckpointState = {
      ...cpState,
      timeRemainingSeconds: 0,
      cooldownRemainingSeconds: cooldownSeconds,
      timedOutCount,
      lastSelectedOptionIndex: null,
      feedback: {
        kind: 'TIMED_OUT',
        message: 'Time expired! Short cooldown before retry.',
      },
    };
    return {
      ...player,
      checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, cooledCheckpoint),
    };
  }

  if (policy.mode === 'RESPAWN_SEGMENT') {
    const respawnZ = resolveSegmentStartZ(state, cpIndex);
    const resetCheckpoint: PlayerCheckpointState = {
      ...cpState,
      timeRemainingSeconds: puzzle.timeLimitSeconds,
      cooldownRemainingSeconds: 0,
      timedOutCount,
      lastSelectedOptionIndex: null,
      feedback: {
        kind: 'TIMED_OUT',
        message: 'Time expired! Returned to segment start.',
      },
    };
    return {
      ...player,
      position: { ...player.position, y: 0, z: respawnZ },
      velocityY: 0,
      velocityZ: 0,
      isGrounded: true,
      slideRemainingSeconds: 0,
      slideCooldownRemainingSeconds: 0,
      staggerRemainingSeconds: 0,
      invulnerableRemainingSeconds: 0,
      status: 'RACING',
      checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, resetCheckpoint),
    };
  }

  // HARD_EXPIRE
  const expiredCheckpoint: PlayerCheckpointState = {
    ...cpState,
    timeRemainingSeconds: 0,
    cooldownRemainingSeconds: 0,
    timedOutCount,
    feedback: {
      kind: 'TIMED_OUT',
      message: 'Time expired! Checkpoint locked.',
    },
  };
  return {
    ...player,
    checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, expiredCheckpoint),
  };
}

function stepCheckpointTimer(
  state: MatchState,
  player: PlayerState,
  dt: number,
): PlayerState {
  if (player.status !== 'AT_CHECKPOINT') {
    return player;
  }

  const cpIndex = player.currentCheckpointIndex;
  const cpState = player.checkpoints[cpIndex];
  const puzzle = state.puzzles[cpIndex];
  if (!cpState || !puzzle || cpState.status === 'UNLOCKED') {
    return player;
  }

  // Tick active cooldowns:
  // - TIMED_OUT under COOLDOWN_RETRY pauses the timer briefly, then resets the full clock.
  // - Wrong-answer debounce cooldown locks rapid retries for 0.75s while keeping the puzzle timer ticking.
  if (cpState.cooldownRemainingSeconds > 0) {
    const nextCooldown = Math.max(0, cpState.cooldownRemainingSeconds - dt);
    const isTimeoutCooldown = cpState.feedback.kind === 'TIMED_OUT';

    if (isTimeoutCooldown) {
      if (nextCooldown === 0 && state.config.timeoutPolicy.mode === 'COOLDOWN_RETRY') {
        const resetCheckpoint: PlayerCheckpointState = {
          ...cpState,
          cooldownRemainingSeconds: 0,
          timeRemainingSeconds: puzzle.timeLimitSeconds,
          lastSelectedOptionIndex: null,
          feedback: {
            kind: 'NONE',
            message: '',
          },
        };
        return {
          ...player,
          checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, resetCheckpoint),
        };
      }

      const tickingCooldown: PlayerCheckpointState = {
        ...cpState,
        cooldownRemainingSeconds: nextCooldown,
      };
      return {
        ...player,
        checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, tickingCooldown),
      };
    }

    const nextTime = Math.max(0, cpState.timeRemainingSeconds - dt);
    const updatedBase: PlayerCheckpointState = {
      ...cpState,
      cooldownRemainingSeconds: nextCooldown,
      timeRemainingSeconds: nextTime,
    };
    if (nextTime === 0) {
      return applyTimeoutPolicy(
        state,
        player,
        cpIndex,
        updatedBase,
        puzzle,
        state.config.timeoutPolicy,
      );
    }

    return {
      ...player,
      checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, updatedBase),
    };
  }

  // Already expired (e.g., under HARD_EXPIRE)
  if (cpState.timeRemainingSeconds <= 0) {
    return player;
  }

  const nextTime = Math.max(0, cpState.timeRemainingSeconds - dt);
  if (nextTime === 0) {
    return applyTimeoutPolicy(
      state,
      player,
      cpIndex,
      cpState,
      puzzle,
      state.config.timeoutPolicy,
    );
  }

  const updatedCheckpoint: PlayerCheckpointState = {
    ...cpState,
    timeRemainingSeconds: nextTime,
  };
  return {
    ...player,
    checkpoints: replaceCheckpointAt(player.checkpoints, cpIndex, updatedCheckpoint),
  };
}

function stepRacingPlayer(
  state: MatchState,
  player: PlayerState,
  input: PlayerInput,
  dt: number,
  forwardSpeedMultiplier = 1,
): { readonly player: PlayerState; readonly enteredCheckpoint: boolean } {
  if (player.status !== 'RACING') {
    return { player, enteredCheckpoint: false };
  }

  const { track } = state.config;
  const nextElapsedSeconds = state.elapsedSeconds + dt;
  const laneCenter = track.laneCenters[player.id];
  const minX = laneCenter - track.laneHalfWidth;
  const maxX = laneCenter + track.laneHalfWidth;

  const staggerRemaining = Math.max(0, player.staggerRemainingSeconds - dt);
  const invulnRemaining = Math.max(0, player.invulnerableRemainingSeconds - dt);
  const isStaggered = staggerRemaining > 0;

  let slideCooldown = Math.max(0, player.slideCooldownRemainingSeconds - dt);
  let slideRemaining = Math.max(0, player.slideRemainingSeconds - dt);
  if (player.slideRemainingSeconds > 0 && slideRemaining === 0) {
    slideCooldown = Math.max(slideCooldown, track.slideCooldownSeconds);
  }

  // 1. Vertical jump, timed slide & gravity integration (Jump cancels active slide immediately)
  let nextVelocityY = player.velocityY;
  let nextIsGrounded = player.isGrounded;
  let nextLastLandedAt = player.lastLandedAtSeconds;

  if (isStaggered) {
    if (slideRemaining > 0) {
      slideCooldown = Math.max(slideCooldown, track.slideCooldownSeconds);
    }
    slideRemaining = 0;
  } else if (Boolean(input.jump) && player.isGrounded) {
    slideRemaining = 0;
    slideCooldown = 0;
    nextVelocityY = track.jumpVelocity;
    nextIsGrounded = false;
  } else if (
    Boolean(input.slide) &&
    player.isGrounded &&
    slideRemaining <= 0 &&
    slideCooldown <= 0
  ) {
    slideRemaining = track.slideDurationSeconds;
  }

  let nextY = player.position.y;
  if (!nextIsGrounded || nextVelocityY !== 0) {
    const prevVy = nextVelocityY;
    nextVelocityY -= track.gravity * dt;
    nextY = player.position.y + 0.5 * (prevVy + nextVelocityY) * dt;
    if (nextY <= 0) {
      nextY = 0;
      nextVelocityY = 0;
      if (!player.isGrounded) {
        nextLastLandedAt = nextElapsedSeconds;
      }
      nextIsGrounded = true;
    } else {
      nextIsGrounded = false;
    }
  }

  let nextSlideRemaining = nextIsGrounded && !isStaggered ? slideRemaining : 0;
  let nextSlideCooldown = slideCooldown;
  const isSliding = nextSlideRemaining > 0;

  // 2. Planar movement (no backward walking; sliding maintains forward glide momentum)
  const netStrafe = isStaggered ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const movingForward = !isStaggered && (Boolean(input.forward) || isSliding);
  const effectiveForwardSpeed =
    track.forwardSpeed *
    forwardSpeedMultiplier *
    (isSliding ? track.slideSpeedMultiplier : 1);
  let velocityZ = movingForward ? -effectiveForwardSpeed : 0;

  const nextX = clamp(player.position.x + netStrafe * track.strafeSpeed * dt, minX, maxX);
  const prevZ = player.position.z;
  let rawNextZ = Math.min(track.startZ, prevZ + velocityZ * dt);

  // 3. Checkpoint gate check (runs BEFORE obstacle recovery; jumping/sliding never bypasses locked gates)
  const cpIndex = player.currentCheckpointIndex;
  if (cpIndex < track.checkpoints.length) {
    const targetCheckpoint = track.checkpoints[cpIndex];
    const cpState = player.checkpoints[cpIndex];

    if (cpState.status === 'LOCKED' && rawNextZ <= targetCheckpoint.z) {
      return {
        enteredCheckpoint: true,
        player: {
          ...player,
          position: { x: nextX, y: 0, z: targetCheckpoint.z },
          velocityY: 0,
          velocityZ: 0,
          isGrounded: true,
          slideRemainingSeconds: 0,
          slideCooldownRemainingSeconds: 0,
          staggerRemainingSeconds: 0,
          invulnerableRemainingSeconds: invulnRemaining,
          lastLandedAtSeconds: nextLastLandedAt,
          status: 'AT_CHECKPOINT',
        },
      };
    }
  }

  // 4. Deterministic solid AABB obstacle resolution in current segment:
  // Solid blocking runs unconditionally (even during invulnerability) so players can never walk through obstacles.
  let nextStagger = staggerRemaining;
  let nextInvuln = invulnRemaining;
  let nextLastHitAt = player.lastHitAtSeconds;

  if (track.obstacles.length > 0) {
    const sweptMinZ = Math.min(prevZ, rawNextZ) - PLAYER_HITBOX.halfDepth;
    const sweptMaxZ = Math.max(prevZ, rawNextZ) + PLAYER_HITBOX.halfDepth;
    const playerMinX = nextX - PLAYER_HITBOX.halfWidth;
    const playerMaxX = nextX + PLAYER_HITBOX.halfWidth;
    const playerMinY = nextY;
    const playerMaxY =
      nextY + (isSliding ? PLAYER_HITBOX.slideHeight : PLAYER_HITBOX.height);
    const segmentStartZ = resolveSegmentStartZ(state, cpIndex);
    const segmentEndZ =
      cpIndex < track.checkpoints.length
        ? track.checkpoints[cpIndex].z
        : track.finishZ;

    for (const obs of track.obstacles) {
      if (obs.segmentIndex !== cpIndex) {
        continue;
      }

      const obsMinZ = obs.z - obs.depth / 2;
      const obsMaxZ = obs.z + obs.depth / 2;
      if (sweptMaxZ < obsMinZ || sweptMinZ > obsMaxZ) {
        continue;
      }

      const obsCenterX = laneCenter + getObstacleLaneOffsetX(obs, nextElapsedSeconds);
      const obsMinX = obsCenterX - obs.width / 2;
      const obsMaxX = obsCenterX + obs.width / 2;
      if (playerMaxX < obsMinX || playerMinX > obsMaxX) {
        continue;
      }

      const obsMinY = obs.minY ?? 0;
      const obsMaxY = obs.height;
      if (playerMaxY <= obsMinY || playerMinY >= obsMaxY) {
        continue;
      }

      const approachingFromBehind = prevZ < obs.z - 1e-6;
      const canTriggerPenalty = !isStaggered && nextInvuln <= 0;
      const knockbackOffset = canTriggerPenalty ? OBSTACLE_KNOCKBACK_Z : 0;

      if (approachingFromBehind) {
        const safeBackRecoveryZ = Math.max(
          segmentEndZ,
          obs.z - obs.depth / 2 - PLAYER_HITBOX.halfDepth - 0.08 - knockbackOffset,
        );
        rawNextZ = Math.min(rawNextZ, safeBackRecoveryZ);
      } else {
        const safeFrontRecoveryZ = Math.min(
          segmentStartZ,
          obs.z + obs.depth / 2 + PLAYER_HITBOX.halfDepth + 0.08 + knockbackOffset,
        );
        rawNextZ = Math.max(rawNextZ, safeFrontRecoveryZ);
      }

      velocityZ = 0;
      if (canTriggerPenalty) {
        nextStagger = OBSTACLE_STAGGER_SECONDS;
        nextInvuln = OBSTACLE_INVULN_SECONDS;
        if (nextSlideRemaining > 0) {
          nextSlideRemaining = 0;
          nextSlideCooldown = Math.max(nextSlideCooldown, track.slideCooldownSeconds);
        }
        nextLastHitAt = nextElapsedSeconds;
      }
      break;
    }
  }

  // 5. Finish line check (only after all checkpoints are unlocked)
  const allCheckpointsCleared = cpIndex >= track.checkpoints.length;
  if (allCheckpointsCleared && rawNextZ <= track.finishZ) {
    const deltaZ = prevZ - rawNextZ;
    const crossingFraction =
      deltaZ > 0 ? clamp((prevZ - track.finishZ) / deltaZ, 0, 1) : 1;
    const exactFinishTime = state.elapsedSeconds + dt * crossingFraction;

    return {
      enteredCheckpoint: false,
      player: {
        ...player,
        position: { x: nextX, y: 0, z: track.finishZ },
        velocityY: 0,
        velocityZ: 0,
        isGrounded: true,
        slideRemainingSeconds: 0,
        slideCooldownRemainingSeconds: 0,
        staggerRemainingSeconds: 0,
        invulnerableRemainingSeconds: nextInvuln,
        lastLandedAtSeconds: nextLastLandedAt,
        lastHitAtSeconds: nextLastHitAt,
        status: 'FINISHED',
        finishTimeSeconds: exactFinishTime,
      },
    };
  }

  return {
    enteredCheckpoint: false,
    player: {
      ...player,
      position: { x: nextX, y: nextY, z: rawNextZ },
      velocityY: nextVelocityY,
      velocityZ,
      isGrounded: nextIsGrounded,
      slideRemainingSeconds: nextSlideRemaining,
      slideCooldownRemainingSeconds: nextSlideCooldown,
      staggerRemainingSeconds: nextStagger,
      invulnerableRemainingSeconds: nextInvuln,
      lastLandedAtSeconds: nextLastLandedAt,
      lastHitAtSeconds: nextLastHitAt,
    },
  };
}

const MOVING_BARRIER_APPROACH_DISTANCE = 7.5;
const MOVING_BARRIER_SAFE_OFFSET = 1.42;
const MOVING_BARRIER_INNER_STOP_OFFSET = 1.36;
const MOVING_BARRIER_CLEAR_BACK_MARGIN = 0.05;

function evaluateMovingBarrierSideClearance(
  obs: MatchState['config']['track']['obstacles'][number],
  elapsedSeconds: number,
  tStart: number,
  tEnd: number,
  candidateOffsetX: number,
): number {
  const combinedHalfWidth = PLAYER_HITBOX.halfWidth + obs.width / 2;
  const conservativeOffsetX =
    Math.sign(candidateOffsetX) * MOVING_BARRIER_INNER_STOP_OFFSET;
  const samples = 5;
  let minClearance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < samples; i += 1) {
    const frac = i / (samples - 1);
    const sampleTime = elapsedSeconds + tStart + (tEnd - tStart) * frac;
    const obsOffsetX = getObstacleLaneOffsetX(obs, sampleTime);
    const clearance = Math.abs(conservativeOffsetX - obsOffsetX) - combinedHalfWidth;
    if (clearance < minClearance) {
      minClearance = clearance;
    }
  }

  return minClearance;
}

function chooseMovingBarrierTargetOffset(
  state: MatchState,
  player: PlayerState,
  obs: MatchState['config']['track']['obstacles'][number],
  distanceAhead: number,
): number {
  const { track } = state.config;
  const laneCenter = track.laneCenters[player.id];
  const playerOffsetX = player.position.x - laneCenter;
  const effectiveSpeed = Math.max(
    0.1,
    track.forwardSpeed * state.config.autoRival.speedFactor,
  );

  const overlapHalfZ = obs.depth / 2 + PLAYER_HITBOX.halfDepth;
  const tStart = Math.max(0, (distanceAhead - overlapHalfZ) / effectiveSpeed);
  const tEnd = Math.max(tStart, (distanceAhead + overlapHalfZ) / effectiveSpeed);

  const leftOffset = -MOVING_BARRIER_SAFE_OFFSET;
  const rightOffset = MOVING_BARRIER_SAFE_OFFSET;

  const leftClearance = evaluateMovingBarrierSideClearance(
    obs,
    state.elapsedSeconds,
    tStart,
    tEnd,
    leftOffset,
  );
  const rightClearance = evaluateMovingBarrierSideClearance(
    obs,
    state.elapsedSeconds,
    tStart,
    tEnd,
    rightOffset,
  );

  const leftReachable =
    Math.abs(leftOffset - playerOffsetX) / track.strafeSpeed <= tStart + 0.04;
  const rightReachable =
    Math.abs(rightOffset - playerOffsetX) / track.strafeSpeed <= tStart + 0.04;

  const leftScore = leftClearance + (leftReachable ? 0 : -10);
  const rightScore = rightClearance + (rightReachable ? 0 : -10);

  // If both sides offer comfortable clearance and are reachable, keep current lane side
  if (
    leftReachable &&
    rightReachable &&
    leftClearance >= 0.25 &&
    rightClearance >= 0.25
  ) {
    return playerOffsetX <= 0 ? leftOffset : rightOffset;
  }

  return leftScore >= rightScore ? leftOffset : rightOffset;
}

function computeAutoRivalInput(
  state: MatchState,
  player: PlayerState,
): {
  readonly input: PlayerInput;
  readonly committedObstacleId: string | null;
  readonly committedTargetOffsetX: number | null;
} {
  if (player.status !== 'RACING') {
    return {
      input: IDLE_INPUT,
      committedObstacleId: null,
      committedTargetOffsetX: null,
    };
  }

  const { track } = state.config;
  const laneCenter = track.laneCenters[player.id];
  const cpIndex = player.currentCheckpointIndex;

  let jump = false;
  let slide = false;
  let left = false;
  let right = false;
  let underOverhead = false;
  let committedObstacleId = state.autoRivalState.committedObstacleId ?? null;
  let committedTargetOffsetX = state.autoRivalState.committedTargetOffsetX ?? null;
  let activeMovingBarrier:
    | {
        readonly obs: MatchState['config']['track']['obstacles'][number];
        readonly distanceAhead: number;
      }
    | null = null;

  for (const obs of track.obstacles) {
    if (obs.segmentIndex !== cpIndex) {
      continue;
    }

    const distanceAhead = player.position.z - obs.z;
    const clearBackThreshold = -(
      obs.depth / 2 +
      PLAYER_HITBOX.halfDepth +
      MOVING_BARRIER_CLEAR_BACK_MARGIN
    );
    if (distanceAhead < clearBackThreshold) {
      continue;
    }

    if (
      obs.kind === 'OVERHEAD_BARRIER' &&
      distanceAhead >= clearBackThreshold &&
      distanceAhead <= 4.3 &&
      player.staggerRemainingSeconds <= 0
    ) {
      underOverhead = true;
      if (
        player.isGrounded &&
        player.slideRemainingSeconds <= 0 &&
        player.slideCooldownRemainingSeconds <= 0
      ) {
        slide = true;
      }
    }

    if (
      obs.kind === 'STATIC_HURDLE' &&
      distanceAhead >= 1.2 &&
      distanceAhead <= 3.3 &&
      player.isGrounded &&
      player.staggerRemainingSeconds <= 0
    ) {
      jump = true;
    }

    if (
      obs.kind === 'MOVING_BARRIER' &&
      distanceAhead <= MOVING_BARRIER_APPROACH_DISTANCE &&
      (!activeMovingBarrier || distanceAhead < activeMovingBarrier.distanceAhead)
    ) {
      activeMovingBarrier = { obs, distanceAhead };
    }
  }

  if (underOverhead && slide) {
    jump = false;
  }

  if (activeMovingBarrier && player.staggerRemainingSeconds <= 0) {
    const { obs, distanceAhead } = activeMovingBarrier;
    if (committedObstacleId !== obs.id || committedTargetOffsetX === null) {
      committedObstacleId = obs.id;
      committedTargetOffsetX = chooseMovingBarrierTargetOffset(
        state,
        player,
        obs,
        distanceAhead,
      );
    }

    const targetX = clamp(
      laneCenter + committedTargetOffsetX,
      laneCenter - track.laneHalfWidth,
      laneCenter + track.laneHalfWidth,
    );

    // Move monotonically toward the committed lane side without bouncing back
    if (committedTargetOffsetX < 0) {
      if (player.position.x > targetX + 0.06) {
        left = true;
      }
    } else if (committedTargetOffsetX > 0) {
      if (player.position.x < targetX - 0.06) {
        right = true;
      }
    }
  } else {
    committedObstacleId = null;
    committedTargetOffsetX = null;
  }

  return {
    input: {
      forward: true,
      slide,
      left,
      right,
      jump,
    },
    committedObstacleId,
    committedTargetOffsetX,
  };
}

function chooseAutoRivalOption(
  puzzle: PuzzleDefinition,
  autoRival: AutoRivalConfig,
  triedOptionIndices: readonly number[],
  lastSelectedOptionIndex: number | null,
  rngState: number,
): { readonly optionIndex: number | null; readonly rngState: number } {
  const allWrongIndices: number[] = [];
  for (let i = 0; i < puzzle.options.length; i += 1) {
    if (i !== puzzle.correctOptionIndex) {
      allWrongIndices.push(i);
    }
  }

  const untriedWrong = allWrongIndices.filter(
    (idx) => !triedOptionIndices.includes(idx) && idx !== lastSelectedOptionIndex,
  );
  const retryableWrong = allWrongIndices.filter(
    (idx) => idx !== lastSelectedOptionIndex,
  );

  const accuracyRoll = nextRandom(rngState);
  let nextRng = accuracyRoll.rngState;
  const wantsCorrect = accuracyRoll.value < autoRival.accuracy;

  if (wantsCorrect && puzzle.options[puzzle.correctOptionIndex] !== undefined) {
    return { optionIndex: puzzle.correctOptionIndex, rngState: nextRng };
  }

  const wrongPool = untriedWrong.length > 0 ? untriedWrong : retryableWrong;
  if (wrongPool.length > 0) {
    const pickRoll = nextRandom(nextRng);
    nextRng = pickRoll.rngState;
    const picked = wrongPool[Math.floor(pickRoll.value * wrongPool.length)];
    return { optionIndex: picked, rngState: nextRng };
  }

  // No non-duplicate wrong option exists (e.g., 2-option puzzle right after guessing
  // the sole wrong option); defer submission cleanly rather than forcing a correct answer
  // or triggering an infinite DUPLICATE_SUBMISSION loop.
  return { optionIndex: null, rngState: nextRng };
}

function scheduleAutoRivalThink(
  rngState: number,
  config: AutoRivalConfig,
  triedOptionIndices: readonly number[] = [],
): { readonly autoRivalState: AutoRivalState; readonly rngState: number } {
  const roll = randomRange(rngState, config.minThinkSeconds, config.maxThinkSeconds);
  return {
    rngState: roll.rngState,
    autoRivalState: {
      thinkTimerSeconds: 0,
      targetThinkSeconds: roll.value,
      triedOptionIndices,
    },
  };
}

function stepAutoRivalPuzzleAttempt(
  state: MatchState,
  dt: number,
): MatchState {
  if (state.player2Mode !== 'AUTO_RIVAL' || state.status === 'FINISHED') {
    return state;
  }

  const rival = state.players.player2;
  if (rival.status !== 'AT_CHECKPOINT') {
    return state;
  }

  const cpIndex = rival.currentCheckpointIndex;
  const cpState = rival.checkpoints[cpIndex];
  const puzzle = state.puzzles[cpIndex];
  if (!cpState || !puzzle || cpState.status === 'UNLOCKED') {
    return state;
  }

  // Respect cooldowns and expired timers identically to human players
  if (cpState.cooldownRemainingSeconds > 0 || cpState.timeRemainingSeconds <= 0) {
    return state;
  }

  let nextRng = state.rngState;
  let autoState = state.autoRivalState;

  if (autoState.targetThinkSeconds <= 0) {
    const scheduled = scheduleAutoRivalThink(
      nextRng,
      state.config.autoRival,
      autoState.triedOptionIndices,
    );
    nextRng = scheduled.rngState;
    autoState = scheduled.autoRivalState;
  }

  const nextThinkTimer = autoState.thinkTimerSeconds + dt;
  if (nextThinkTimer < autoState.targetThinkSeconds) {
    return {
      ...state,
      rngState: nextRng,
      autoRivalState: {
        ...autoState,
        thinkTimerSeconds: nextThinkTimer,
      },
    };
  }

  const choice = chooseAutoRivalOption(
    puzzle,
    state.config.autoRival,
    autoState.triedOptionIndices,
    cpState.lastSelectedOptionIndex,
    nextRng,
  );
  nextRng = choice.rngState;

  if (choice.optionIndex === null) {
    const rescheduled = scheduleAutoRivalThink(
      nextRng,
      {
        ...state.config.autoRival,
        minThinkSeconds: Math.max(0.5, state.config.autoRival.minThinkSeconds),
        maxThinkSeconds: Math.max(0.5, state.config.autoRival.maxThinkSeconds),
      },
      autoState.triedOptionIndices,
    );
    return {
      ...state,
      rngState: rescheduled.rngState,
      autoRivalState: rescheduled.autoRivalState,
    };
  }

  const stateWithRng: MatchState = {
    ...state,
    rngState: nextRng,
    autoRivalState: {
      ...autoState,
      thinkTimerSeconds: nextThinkTimer,
    },
  };

  const result = applyPlayerAnswerSubmission(
    stateWithRng,
    'player2',
    choice.optionIndex,
    { ignoreMatchFinished: true },
  );
  if (result.accepted && result.correct) {
    return result.state;
  }
  if (result.eliminated) {
    return result.state;
  }

  const updatedTried = autoState.triedOptionIndices.includes(choice.optionIndex)
    ? autoState.triedOptionIndices
    : [...autoState.triedOptionIndices, choice.optionIndex];

  const rescheduled = scheduleAutoRivalThink(
    result.state.rngState,
    result.state.config.autoRival,
    updatedTried,
  );

  return {
    ...result.state,
    rngState: rescheduled.rngState,
    autoRivalState: rescheduled.autoRivalState,
  };
}

/**
 * Creates a fresh MatchState with match-level adaptive difficulty, seeded obstacles, and shared puzzles.
 */
export function createInitialMatchState(options: CreateMatchOptions = {}): MatchState {
  const checkpointCount = options.checkpointCount ?? DEFAULT_CHECKPOINT_COUNT;
  const seed = resolveMatchSeed(options.seed);
  const track = createTrackConfig(checkpointCount, seed);
  const timeoutPolicy = options.timeoutPolicy ?? DEFAULT_TIMEOUT_POLICY;
  const difficulty = selectMatchDifficulty(options.adaptiveDifficulty);
  const autoRival = resolveAutoRivalConfig(difficulty, options.autoRival);
  const player2Mode: Player2Mode = options.player2Mode ?? 'AUTO_RIVAL';

  const config: MatchConfig = {
    checkpointCount,
    timeoutPolicy,
    autoRival,
    track,
  };

  const puzzleSelection = selectMatchPuzzles(
    difficulty,
    checkpointCount,
    options.puzzlePool,
    seed,
    options.excludePuzzleIds,
  );

  const players: Record<PlayerId, PlayerState> = {
    player1: createInitialPlayerState(
      'player1',
      'Player 1',
      track.laneCenters.player1,
      track.startZ,
      puzzleSelection.puzzles,
    ),
    player2: createInitialPlayerState(
      'player2',
      player2Mode === 'AUTO_RIVAL' ? 'Auto-Rival' : 'Player 2',
      track.laneCenters.player2,
      track.startZ,
      puzzleSelection.puzzles,
    ),
  };

  return {
    status: 'RACING',
    finishReason: null,
    seed,
    elapsedSeconds: 0,
    difficulty,
    player2Mode,
    winnerId: null,
    rngState: puzzleSelection.rngState,
    config,
    puzzles: puzzleSelection.puzzles,
    players,
    autoRivalState: {
      thinkTimerSeconds: 0,
      targetThinkSeconds: 0,
      triedOptionIndices: [],
    },
  };
}

/**
 * Advances the pure match simulation by `dt` seconds (clamped to MAX_SIMULATION_DT).
 * Evaluates movement, collisions, checkpoint timers, same-tick submissions, Auto-Rival,
 * and end-of-tick match outcome resolution (including simultaneous-elimination draws).
 */
export function stepSimulation(
  state: MatchState,
  inputs: Partial<Record<PlayerId, PlayerInput>>,
  dt: number,
  answerSubmissions?: TickAnswerSubmissions,
): MatchState {
  if (state.status === 'FINISHED' || !Number.isFinite(dt) || dt <= 0) {
    return state;
  }

  const clampedDt = Math.min(dt, MAX_SIMULATION_DT);

  const p1Input = inputs.player1 ?? IDLE_INPUT;
  const isAutoRival = state.player2Mode === 'AUTO_RIVAL';
  const autoRivalDecision = isAutoRival
    ? computeAutoRivalInput(state, state.players.player2)
    : null;
  const p2Input: PlayerInput = isAutoRival
    ? autoRivalDecision!.input
    : (inputs.player2 ?? IDLE_INPUT);

  // 1. Tick checkpoint timers/cooldowns for players currently waiting at a checkpoint
  const p1AfterTimer = stepCheckpointTimer(state, state.players.player1, clampedDt);
  const p2AfterTimer = stepCheckpointTimer(state, state.players.player2, clampedDt);

  // 2. Advance racing movement & detect checkpoint/finish arrivals
  const p1Move = stepRacingPlayer(state, p1AfterTimer, p1Input, clampedDt, 1);
  const p2Move = stepRacingPlayer(
    state,
    p2AfterTimer,
    p2Input,
    clampedDt,
    isAutoRival ? state.config.autoRival.speedFactor : 1,
  );

  let nextRng = state.rngState;
  let nextAutoRivalState: AutoRivalState = autoRivalDecision
    ? {
        ...state.autoRivalState,
        committedObstacleId: autoRivalDecision.committedObstacleId,
        committedTargetOffsetX: autoRivalDecision.committedTargetOffsetX,
      }
    : state.autoRivalState;

  if (isAutoRival && p2Move.enteredCheckpoint) {
    const scheduled = scheduleAutoRivalThink(nextRng, state.config.autoRival, []);
    nextRng = scheduled.rngState;
    nextAutoRivalState = scheduled.autoRivalState;
  }

  // If RESPAWN_SEGMENT sent Auto-Rival back to segment start, clear previous tried options
  if (
    isAutoRival &&
    p2AfterTimer.status === 'RACING' &&
    state.players.player2.status === 'AT_CHECKPOINT'
  ) {
    nextAutoRivalState = {
      thinkTimerSeconds: 0,
      targetThinkSeconds: 0,
      triedOptionIndices: [],
      committedObstacleId: null,
      committedTargetOffsetX: null,
    };
  }

  let nextState: MatchState = {
    ...state,
    elapsedSeconds: state.elapsedSeconds + clampedDt,
    rngState: nextRng,
    autoRivalState: nextAutoRivalState,
    players: {
      player1: p1Move.player,
      player2: p2Move.player,
    },
  };

  // 3. Apply explicit same-tick submissions without prematurely terminating before AI/other player
  if (answerSubmissions) {
    for (const playerId of ['player1', 'player2'] as const) {
      const optionIndex = answerSubmissions[playerId];
      if (optionIndex === undefined) {
        continue;
      }
      const res = applyPlayerAnswerSubmission(nextState, playerId, optionIndex, {
        ignoreMatchFinished: true,
      });
      if (res.accepted) {
        nextState = res.state;
      }
    }
  }

  // 4. Process Auto-Rival puzzle thinking and submissions through the same answer rules
  // Skip on the exact arrival frame so think time stays synchronized with checkpoint timer ticks.
  if (!p2Move.enteredCheckpoint && answerSubmissions?.player2 === undefined) {
    nextState = stepAutoRivalPuzzleAttempt(nextState, clampedDt);
  }

  // 5. Resolve match outcome once for all events in this tick
  return resolveMatchOutcomeState(nextState);
}

/**
 * Toggles Player 2 between Auto-Rival and 2-Player Local Keyboard mode mid-match.
 */
export function setPlayer2Mode(state: MatchState, mode: Player2Mode): MatchState {
  if (state.player2Mode === mode) {
    return state;
  }

  let nextRng = state.rngState;
  let nextAutoRivalState: AutoRivalState = {
    thinkTimerSeconds: 0,
    targetThinkSeconds: 0,
    triedOptionIndices: [],
  };

  if (mode === 'AUTO_RIVAL' && state.players.player2.status === 'AT_CHECKPOINT') {
    const scheduled = scheduleAutoRivalThink(nextRng, state.config.autoRival, []);
    nextRng = scheduled.rngState;
    nextAutoRivalState = scheduled.autoRivalState;
  }

  return {
    ...state,
    player2Mode: mode,
    rngState: nextRng,
    autoRivalState: nextAutoRivalState,
    players: {
      ...state.players,
      player2: {
        ...state.players.player2,
        label: mode === 'AUTO_RIVAL' ? 'Auto-Rival' : 'Player 2',
      },
    },
  };
}

/**
 * Resets a match for a rematch with a fresh seed (unless explicitly overridden)
 * while preserving configuration.
 *
 * Determinism vs repeat-avoidance rule:
 * - Unseeded rematches (`overrides.seed === undefined`) inherit the previous match's puzzle IDs
 *   as `excludePuzzleIds` (unless overridden) to avoid immediate back-to-back repeats.
 * - Explicit-seed resets (`overrides.seed` supplied without `overrides.excludePuzzleIds`) omit
 *   previous-match exclusions so resetting to an explicit seed deterministically reproduces
 *   `createInitialMatchState({ seed })` regardless of prior match history.
 */
export function resetMatch(
  state: MatchState,
  overrides: CreateMatchOptions = {},
): MatchState {
  const previousDefaultAcc =
    AUTO_RIVAL_ACCURACY_BY_DIFFICULTY[state.difficulty] ?? DEFAULT_AUTO_RIVAL_CONFIG.accuracy;
  const hasCustomAccuracy = state.config.autoRival.accuracy !== previousDefaultAcc;
  const preservedAutoRival: Partial<AutoRivalConfig> = hasCustomAccuracy
    ? state.config.autoRival
    : {
        speedFactor: state.config.autoRival.speedFactor,
        minThinkSeconds: state.config.autoRival.minThinkSeconds,
        maxThinkSeconds: state.config.autoRival.maxThinkSeconds,
      };

  const hasExplicitSeed =
    overrides.seed !== undefined && Number.isFinite(overrides.seed);
  const excludePuzzleIds =
    overrides.excludePuzzleIds !== undefined
      ? overrides.excludePuzzleIds
      : hasExplicitSeed
        ? undefined
        : state.puzzles.map((puzzle) => puzzle.id);

  return createInitialMatchState({
    checkpointCount: overrides.checkpointCount ?? state.config.checkpointCount,
    player2Mode: overrides.player2Mode ?? state.player2Mode,
    adaptiveDifficulty: overrides.adaptiveDifficulty ?? {
      explicitDifficulty: state.difficulty,
    },
    timeoutPolicy: overrides.timeoutPolicy ?? state.config.timeoutPolicy,
    autoRival: overrides.autoRival ?? preservedAutoRival,
    puzzlePool: overrides.puzzlePool,
    excludePuzzleIds,
    seed: overrides.seed,
  });
}
