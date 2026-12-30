import {
  IDLE_INPUT,
  MAX_SIMULATION_DT,
  createInitialMatchState,
  getPlayerActivePuzzlePrompt,
  getPlayerTrackProgress,
  resetMatch,
  setPlayer2Mode as engineSetPlayer2Mode,
  stepSimulation,
  submitPuzzleAnswer,
  submitTickAnswers as engineSubmitTickAnswers,
} from '@dsa-arena/shared';
import type {
  AnswerFeedback,
  CheckpointGateStatus,
  CreateMatchOptions,
  Difficulty,
  MatchFinishReason,
  MatchState,
  MatchStatus,
  Player2Mode,
  PlayerCheckpointState,
  PlayerId,
  PlayerInput,
  PlayerState,
  PlayerStatus,
  PublicPuzzlePrompt,
  PuzzleCategory,
  PuzzleDefinition,
  SubmitAnswerRejectReason,
  TickAnswerSubmissions,
  TrackConfig,
  Vec3,
} from '@dsa-arena/shared';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import type { CharacterAppearance } from '../profile';

export const DEFAULT_UI_UPDATE_INTERVAL_SECONDS = 0.1;

export type PlayerAppearanceMap = Readonly<Partial<Record<PlayerId, CharacterAppearance>>>;

export function getOpponentPlayerId(localPlayerId: PlayerId): PlayerId {
  return localPlayerId === 'player1' ? 'player2' : 'player1';
}

export interface UnlockedCheckpointBanner {
  readonly checkpointIndex: number;
  readonly message: string;
  readonly explanation?: string;
}

export interface PlayerUiSnapshot {
  readonly id: PlayerId;
  readonly label: string;
  readonly position: Vec3;
  readonly velocityZ: number;
  readonly status: PlayerStatus;
  readonly progress: number;
  readonly hearts: number;
  readonly maxHearts: number;
  readonly slideRemainingSeconds: number;
  readonly currentCheckpointIndex: number;
  readonly timeRemainingSeconds: number;
  readonly cooldownRemainingSeconds: number;
  readonly attempts: number;
  readonly timedOutCount: number;
  readonly feedback: AnswerFeedback;
  readonly lastUnlockedCheckpoint: UnlockedCheckpointBanner | null;
  readonly activeCheckpoint: PlayerCheckpointState | null;
  readonly checkpoints: readonly PlayerCheckpointState[];
  readonly activePuzzle: PublicPuzzlePrompt | null;
  readonly finishTimeSeconds: number | null;
}

export interface MatchCheckpointPuzzleMeta {
  readonly checkpointIndex: number;
  readonly id: string;
  readonly category: PuzzleCategory;
  readonly topic: string;
  readonly difficulty: Difficulty;
  readonly question: string;
  /** Revealed only after the match finishes so active gates never leak explanations. */
  readonly explanation?: string;
}

export interface MatchUiSnapshot {
  readonly matchId: string;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly initialPlayer2Mode: Player2Mode;
  readonly initialDifficulty: Difficulty;
  readonly localPlayerId: PlayerId;
  readonly playerAppearances: PlayerAppearanceMap;
  readonly status: MatchStatus;
  readonly finishReason: MatchFinishReason | null;
  readonly seed: number;
  readonly elapsedSeconds: number;
  readonly countdownRemainingSeconds: number;
  readonly hasCountdown: boolean;
  readonly difficulty: Difficulty;
  readonly player2Mode: Player2Mode;
  readonly winnerId: PlayerId | null;
  readonly checkpointCount: number;
  readonly checkpointPuzzles: readonly MatchCheckpointPuzzleMeta[];
  readonly track: TrackConfig;
  readonly players: Readonly<Record<PlayerId, PlayerUiSnapshot>>;
}

export interface PlayerRenderSnapshot {
  readonly id: PlayerId;
  readonly position: Vec3;
  readonly worldPosition: Vec3;
  readonly headingRadians: number;
  readonly velocityY: number;
  readonly velocityZ: number;
  readonly isGrounded: boolean;
  readonly fallPhase: PlayerState['fallPhase'];
  readonly fallRespawnRemainingSeconds: number;
  readonly fallStartedAtSeconds: number | null;
  readonly lastRespawnedAtSeconds: number | null;
  readonly slideRemainingSeconds: number;
  readonly hearts: number;
  readonly maxHearts: number;
  readonly staggerRemainingSeconds: number;
  readonly invulnerableRemainingSeconds: number;
  readonly lastLandedAtSeconds: number | null;
  readonly lastHitAtSeconds: number | null;
  readonly status: PlayerStatus;
  readonly currentCheckpointIndex: number;
  readonly checkpointStatuses: readonly CheckpointGateStatus[];
}

export interface MatchRenderSnapshot {
  readonly status: MatchStatus;
  readonly finishReason: MatchFinishReason | null;
  readonly elapsedSeconds: number;
  readonly localPlayerId: PlayerId;
  readonly playerAppearances: PlayerAppearanceMap;
  readonly player2Mode: Player2Mode;
  readonly winnerId: PlayerId | null;
  readonly track: TrackConfig;
  readonly players: Readonly<Record<PlayerId, PlayerRenderSnapshot>>;
}

export interface StoreSubmitAnswerResult {
  readonly accepted: boolean;
  readonly correct: boolean;
  readonly unlockedCheckpointIndex: number | null;
  readonly eliminated: boolean;
  readonly reason?: SubmitAnswerRejectReason;
  readonly snapshot: MatchUiSnapshot;
}

export interface StoreTickAnswerResults {
  readonly snapshot: MatchUiSnapshot;
  readonly results: Readonly<Partial<Record<PlayerId, StoreSubmitAnswerResult>>>;
}

export type MatchStoreListener = (snapshot: MatchUiSnapshot) => void;

export interface KeyboardEventLike {
  readonly key: string;
  readonly code?: string;
  readonly repeat?: boolean;
  preventDefault?: () => void;
}

export interface KeyboardEventTarget {
  addEventListener(type: 'keydown' | 'keyup' | 'blur', listener: (event: any) => void): void;
  removeEventListener(
    type: 'keydown' | 'keyup' | 'blur',
    listener: (event: any) => void,
  ): void;
}

export interface MatchStoreOptions extends CreateMatchOptions {
  /** Minimum interval in seconds between continuous HUD progress/timer notifications (~10 Hz default). */
  readonly uiUpdateIntervalSeconds?: number;
  /** Optional custom match ID generator (useful for deterministic unit tests). */
  readonly createMatchId?: () => string;
  /** Optional ISO timestamp provider (useful for deterministic unit tests). */
  readonly getTimestamp?: () => string;
  /** Which lane/player slot belongs to the local human perspective (defaults to 'player1'). */
  readonly localPlayerId?: PlayerId;
  /** Optional custom or remote appearances assigned per player slot. */
  readonly playerAppearances?: PlayerAppearanceMap;
  /** Optional synchronized pre-race countdown duration in seconds (default 0 for headless tests). */
  readonly countdownSeconds?: number;
}

export type InitializeMatchOptions = CreateMatchOptions & {
  readonly localPlayerId?: PlayerId;
  readonly playerAppearances?: PlayerAppearanceMap;
  readonly countdownSeconds?: number;
};

interface ActiveMatchMetadata {
  readonly matchId: string;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly initialPlayer2Mode: Player2Mode;
  readonly initialDifficulty: Difficulty;
  readonly localPlayerId: PlayerId;
  readonly playerAppearances: PlayerAppearanceMap;
  readonly hasCountdown: boolean;
}

type Direction = keyof PlayerInput;

interface KeyBinding {
  readonly slot: 'primary' | 'secondary';
  readonly direction: Direction;
  readonly token: string;
}

const KEY_BINDINGS: Readonly<Record<string, KeyBinding>> = {
  // Primary controls: WASD + Space (controls localPlayerId in single-player/online, or player1 in 2P Local)
  KeyW: { slot: 'primary', direction: 'forward', token: 'w' },
  w: { slot: 'primary', direction: 'forward', token: 'w' },
  KeyS: { slot: 'primary', direction: 'slide', token: 's' },
  s: { slot: 'primary', direction: 'slide', token: 's' },
  KeyA: { slot: 'primary', direction: 'left', token: 'a' },
  a: { slot: 'primary', direction: 'left', token: 'a' },
  KeyD: { slot: 'primary', direction: 'right', token: 'd' },
  d: { slot: 'primary', direction: 'right', token: 'd' },
  Space: { slot: 'primary', direction: 'jump', token: 'Space' },
  ' ': { slot: 'primary', direction: 'jump', token: 'Space' },

  // Secondary controls (active ONLY in LOCAL_HUMAN 2-Player mode): Arrow keys + Right Shift / Slash / Numpad0
  ArrowUp: { slot: 'secondary', direction: 'forward', token: 'ArrowUp' },
  ArrowDown: { slot: 'secondary', direction: 'slide', token: 'ArrowDown' },
  ArrowLeft: { slot: 'secondary', direction: 'left', token: 'ArrowLeft' },
  ArrowRight: { slot: 'secondary', direction: 'right', token: 'ArrowRight' },
  ShiftRight: { slot: 'secondary', direction: 'jump', token: 'ShiftRight' },
  Slash: { slot: 'secondary', direction: 'jump', token: 'Slash' },
  '/': { slot: 'secondary', direction: 'jump', token: 'Slash' },
  Numpad0: { slot: 'secondary', direction: 'jump', token: 'Numpad0' },
};

const PREVENT_DEFAULT_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  ' ',
]);

function cloneTrackConfig(track: TrackConfig): TrackConfig {
  return {
    courseProfile: track.courseProfile,
    startZ: track.startZ,
    finishZ: track.finishZ,
    fallThresholdY: track.fallThresholdY,
    fallRespawnDelaySeconds: track.fallRespawnDelaySeconds,
    laneCenters: { ...track.laneCenters },
    laneHalfWidth: track.laneHalfWidth,
    forwardSpeed: track.forwardSpeed,
    slideSpeedMultiplier: track.slideSpeedMultiplier,
    slideDurationSeconds: track.slideDurationSeconds,
    slideCooldownSeconds: track.slideCooldownSeconds,
    strafeSpeed: track.strafeSpeed,
    jumpVelocity: track.jumpVelocity,
    gravity: track.gravity,
    curve: track.curve
      ? {
          stepMeters: track.curve.stepMeters,
          minArcS: track.curve.minArcS,
          maxArcS: track.curve.maxArcS,
          samples: track.curve.samples.map((s) => ({ ...s })),
        }
      : null,
    checkpoints: track.checkpoints.map((cp) => ({ ...cp })),
    platforms: track.platforms.map((plat) => ({ ...plat })),
    obstacles: track.obstacles.map((obs) => ({ ...obs })),
  };
}

function cloneCheckpointState(cp: PlayerCheckpointState): PlayerCheckpointState {
  return {
    ...cp,
    feedback: { ...cp.feedback },
  };
}

function buildPlayerUiSnapshot(state: MatchState, playerId: PlayerId): PlayerUiSnapshot {
  const player = state.players[playerId];
  const checkpoints = player.checkpoints.map(cloneCheckpointState);
  const activeCheckpoint = checkpoints[player.currentCheckpointIndex] ?? null;
  const displayCheckpoint =
    activeCheckpoint ?? checkpoints[checkpoints.length - 1] ?? null;

  const previousCp =
    player.currentCheckpointIndex > 0
      ? checkpoints[player.currentCheckpointIndex - 1] ?? null
      : null;
  const lastUnlockedCheckpoint: UnlockedCheckpointBanner | null =
    previousCp &&
    previousCp.status === 'UNLOCKED' &&
    previousCp.feedback.kind === 'UNLOCKED'
      ? {
          checkpointIndex: previousCp.checkpointIndex,
          message: previousCp.feedback.message,
          explanation: previousCp.feedback.explanation,
        }
      : null;

  return {
    id: player.id,
    label: player.label,
    position: { ...player.position },
    velocityZ: player.velocityZ,
    status: player.status,
    progress: getPlayerTrackProgress(state, playerId),
    hearts: player.hearts,
    maxHearts: player.maxHearts,
    slideRemainingSeconds: player.slideRemainingSeconds,
    currentCheckpointIndex: player.currentCheckpointIndex,
    timeRemainingSeconds: displayCheckpoint?.timeRemainingSeconds ?? 0,
    cooldownRemainingSeconds: displayCheckpoint?.cooldownRemainingSeconds ?? 0,
    attempts: displayCheckpoint?.attempts ?? 0,
    timedOutCount: displayCheckpoint?.timedOutCount ?? 0,
    feedback: displayCheckpoint
      ? { ...displayCheckpoint.feedback }
      : { kind: 'NONE', message: '' },
    lastUnlockedCheckpoint,
    activeCheckpoint,
    checkpoints,
    activePuzzle: getPlayerActivePuzzlePrompt(state, playerId),
    finishTimeSeconds: player.finishTimeSeconds,
  };
}

function buildCheckpointPuzzles(state: MatchState): readonly MatchCheckpointPuzzleMeta[] {
  const isFinished = state.status === 'FINISHED';
  return state.puzzles.map((puzzle, index) => ({
    checkpointIndex: index,
    id: puzzle.id,
    category: puzzle.category,
    topic: puzzle.topic,
    difficulty: puzzle.difficulty,
    question: puzzle.question,
    ...(isFinished ? { explanation: puzzle.explanation } : {}),
  }));
}

function clonePlayerAppearances(
  appearances?: PlayerAppearanceMap,
): PlayerAppearanceMap {
  if (!appearances) {
    return {};
  }
  const cloned: Partial<Record<PlayerId, CharacterAppearance>> = {};
  if (appearances.player1) {
    cloned.player1 = { ...appearances.player1 };
  }
  if (appearances.player2) {
    cloned.player2 = { ...appearances.player2 };
  }
  return cloned;
}

function buildUiSnapshot(
  state: MatchState,
  metadata: ActiveMatchMetadata,
  countdownRemainingSeconds: number,
): MatchUiSnapshot {
  return {
    matchId: metadata.matchId,
    startedAt: metadata.startedAt,
    completedAt: metadata.completedAt,
    initialPlayer2Mode: metadata.initialPlayer2Mode,
    initialDifficulty: metadata.initialDifficulty,
    localPlayerId: metadata.localPlayerId,
    playerAppearances: metadata.playerAppearances,
    status: state.status,
    finishReason: state.finishReason,
    seed: state.seed,
    elapsedSeconds: state.elapsedSeconds,
    countdownRemainingSeconds,
    hasCountdown: metadata.hasCountdown,
    difficulty: state.difficulty,
    player2Mode: state.player2Mode,
    winnerId: state.winnerId,
    checkpointCount: state.config.checkpointCount,
    checkpointPuzzles: buildCheckpointPuzzles(state),
    track: cloneTrackConfig(state.config.track),
    players: {
      player1: buildPlayerUiSnapshot(state, 'player1'),
      player2: buildPlayerUiSnapshot(state, 'player2'),
    },
  };
}

function buildPlayerRenderSnapshot(
  state: MatchState,
  playerId: PlayerId,
): PlayerRenderSnapshot {
  const player = state.players[playerId];
  return {
    id: player.id,
    position: { ...player.position },
    worldPosition: { ...player.worldPosition },
    headingRadians: player.headingRadians,
    velocityY: player.velocityY,
    velocityZ: player.velocityZ,
    isGrounded: player.isGrounded,
    fallPhase: player.fallPhase,
    fallRespawnRemainingSeconds: player.fallRespawnRemainingSeconds,
    fallStartedAtSeconds: player.fallStartedAtSeconds,
    lastRespawnedAtSeconds: player.lastRespawnedAtSeconds,
    slideRemainingSeconds: player.slideRemainingSeconds,
    hearts: player.hearts,
    maxHearts: player.maxHearts,
    staggerRemainingSeconds: player.staggerRemainingSeconds,
    invulnerableRemainingSeconds: player.invulnerableRemainingSeconds,
    lastLandedAtSeconds: player.lastLandedAtSeconds,
    lastHitAtSeconds: player.lastHitAtSeconds,
    status: player.status,
    currentCheckpointIndex: player.currentCheckpointIndex,
    checkpointStatuses: player.checkpoints.map((cp) => cp.status),
  };
}

function buildRenderSnapshot(
  state: MatchState,
  metadata: ActiveMatchMetadata,
): MatchRenderSnapshot {
  return {
    status: state.status,
    finishReason: state.finishReason,
    elapsedSeconds: state.elapsedSeconds,
    localPlayerId: metadata.localPlayerId,
    playerAppearances: metadata.playerAppearances,
    player2Mode: state.player2Mode,
    winnerId: state.winnerId,
    track: cloneTrackConfig(state.config.track),
    players: {
      player1: buildPlayerRenderSnapshot(state, 'player1'),
      player2: buildPlayerRenderSnapshot(state, 'player2'),
    },
  };
}

function hasPlayerDiscreteChange(prev: PlayerUiSnapshot, curr: PlayerUiSnapshot): boolean {
  if (
    prev.status !== curr.status ||
    prev.label !== curr.label ||
    prev.hearts !== curr.hearts ||
    prev.maxHearts !== curr.maxHearts ||
    prev.currentCheckpointIndex !== curr.currentCheckpointIndex ||
    prev.attempts !== curr.attempts ||
    prev.timedOutCount !== curr.timedOutCount ||
    prev.feedback.kind !== curr.feedback.kind ||
    prev.feedback.message !== curr.feedback.message ||
    prev.lastUnlockedCheckpoint?.checkpointIndex !==
      curr.lastUnlockedCheckpoint?.checkpointIndex ||
    prev.activePuzzle?.id !== curr.activePuzzle?.id ||
    prev.finishTimeSeconds !== curr.finishTimeSeconds
  ) {
    return true;
  }

  if (prev.checkpoints.length !== curr.checkpoints.length) {
    return true;
  }

  for (let i = 0; i < curr.checkpoints.length; i += 1) {
    if (prev.checkpoints[i].status !== curr.checkpoints[i].status) {
      return true;
    }
  }

  return false;
}

function hasDiscreteUiChange(prev: MatchUiSnapshot, curr: MatchUiSnapshot): boolean {
  return (
    prev.matchId !== curr.matchId ||
    prev.completedAt !== curr.completedAt ||
    prev.localPlayerId !== curr.localPlayerId ||
    prev.playerAppearances !== curr.playerAppearances ||
    prev.status !== curr.status ||
    prev.finishReason !== curr.finishReason ||
    prev.difficulty !== curr.difficulty ||
    prev.player2Mode !== curr.player2Mode ||
    prev.winnerId !== curr.winnerId ||
    prev.checkpointCount !== curr.checkpointCount ||
    Math.ceil(prev.countdownRemainingSeconds) !== Math.ceil(curr.countdownRemainingSeconds) ||
    hasPlayerDiscreteChange(prev.players.player1, curr.players.player1) ||
    hasPlayerDiscreteChange(prev.players.player2, curr.players.player2)
  );
}

function hasPlayerContinuousChange(prev: PlayerUiSnapshot, curr: PlayerUiSnapshot): boolean {
  return (
    prev.progress !== curr.progress ||
    prev.timeRemainingSeconds !== curr.timeRemainingSeconds ||
    prev.cooldownRemainingSeconds !== curr.cooldownRemainingSeconds
  );
}

function hasContinuousUiChange(prev: MatchUiSnapshot, curr: MatchUiSnapshot): boolean {
  return (
    hasPlayerContinuousChange(prev.players.player1, curr.players.player1) ||
    hasPlayerContinuousChange(prev.players.player2, curr.players.player2)
  );
}

function resolveKeyBinding(keyOrCode: string): KeyBinding | undefined {
  if (KEY_BINDINGS[keyOrCode]) {
    return KEY_BINDINGS[keyOrCode];
  }
  if (keyOrCode.length === 1) {
    return KEY_BINDINGS[keyOrCode.toLowerCase()];
  }
  return undefined;
}

export interface MatchStore {
  /** Read-only ref exposing sanitized 60 FPS render state for R3F useFrame loops. */
  readonly renderRef: { readonly current: MatchRenderSnapshot };
  /** Initializes a new match with optional configuration overrides. */
  initialize(options?: InitializeMatchOptions): MatchUiSnapshot;
  /** Resets the current match while preserving active configuration unless overridden. */
  reset(overrides?: InitializeMatchOptions): MatchUiSnapshot;
  /** Advances the pure simulation by `dt` seconds without triggering unnecessary UI re-renders. */
  step(
    dt: number,
    inputOverrides?: Partial<Record<PlayerId, PlayerInput>>,
    answerSubmissions?: TickAnswerSubmissions,
  ): void;
  /** Submits a checkpoint puzzle answer for a player through the engine. */
  submitAnswer(playerId: PlayerId, selectedOptionIndex: number): StoreSubmitAnswerResult;
  /** Evaluates simultaneous same-tick puzzle submissions cleanly before resolving draws. */
  submitTickAnswers(submissions: TickAnswerSubmissions): StoreTickAnswerResults;
  /** Switches Player 2 between Auto-Rival and Local 2-Player keyboard control. */
  setPlayer2Mode(mode: Player2Mode): MatchUiSnapshot;
  /** Updates which player lane the local client represents. */
  setLocalPlayerId(playerId: PlayerId): MatchUiSnapshot;
  /** Updates assigned player/opponent appearances without mutating shared default materials. */
  setPlayerAppearances(appearances: PlayerAppearanceMap): MatchUiSnapshot;
  /** Returns the memoized sanitized UI snapshot (safe for React useSyncExternalStore). */
  getUiSnapshot(): MatchUiSnapshot;
  /** Returns the memoized sanitized 3D render snapshot (zero answer-key exposure). */
  getRenderSnapshot(): MatchRenderSnapshot;
  /** Subscribes to meaningful UI-visible state changes. Returns an unsubscribe callback. */
  subscribe(listener: MatchStoreListener): () => void;
  /** Updates a key state (`WASD` / `Arrow*`) and returns true if the key is bound. */
  setKeyState(keyOrCode: string, pressed: boolean): boolean;
  /** Sets directional input directly for a player (useful for touch/gamepad/tests). */
  setPlayerInput(playerId: PlayerId, input: Partial<PlayerInput>): void;
  /** Clears all held keyboard/directional inputs. */
  clearInputs(): void;
  /** Returns a copy of the current directional inputs per player. */
  getInputs(): Readonly<Record<PlayerId, PlayerInput>>;
  /** Attaches keydown/keyup/blur listeners and returns a detach cleanup callback. */
  attachKeyboardListeners(target?: KeyboardEventTarget): () => void;
}

let fallbackMatchSequence = 0;

function createDefaultMatchId(): string {
  const randomUuid =
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : null;
  if (randomUuid) {
    return randomUuid;
  }

  fallbackMatchSequence += 1;
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 10);
  return `match-${fallbackMatchSequence}-${timePart}-${randPart}`;
}

function defaultGetTimestamp(): string {
  return new Date().toISOString();
}

export function createMatchStore(initialOptions: MatchStoreOptions = {}): MatchStore {
  const {
    uiUpdateIntervalSeconds: rawThrottle,
    createMatchId = createDefaultMatchId,
    getTimestamp = defaultGetTimestamp,
    localPlayerId: initialLocalPlayerId = 'player1',
    playerAppearances: initialPlayerAppearances,
    ...matchOptions
  } = initialOptions;
  const uiUpdateIntervalSeconds = Math.max(
    0,
    Number.isFinite(rawThrottle) ? rawThrottle! : DEFAULT_UI_UPDATE_INTERVAL_SECONDS,
  );

  function createMatchMetadata(
    nextState: MatchState,
    localPlayerId: PlayerId,
    playerAppearances: PlayerAppearanceMap,
    hasCountdown: boolean,
  ): ActiveMatchMetadata {
    return {
      matchId: createMatchId(),
      startedAt: getTimestamp(),
      completedAt: nextState.status === 'FINISHED' ? getTimestamp() : null,
      initialPlayer2Mode: nextState.player2Mode,
      initialDifficulty: nextState.difficulty,
      localPlayerId,
      playerAppearances: clonePlayerAppearances(playerAppearances),
      hasCountdown,
    };
  }

  function resolveOfflinePuzzlePool(
    mode: Player2Mode,
    explicitPool?: readonly PuzzleDefinition[],
  ): readonly PuzzleDefinition[] | undefined {
    if (explicitPool !== undefined) {
      return explicitPool;
    }
    if (mode === 'ONLINE_HUMAN') {
      return undefined;
    }
    return OFFLINE_AI_PUZZLES;
  }

  let activePuzzlePool: readonly PuzzleDefinition[] | undefined = resolveOfflinePuzzlePool(
    matchOptions.player2Mode ?? 'AUTO_RIVAL',
    matchOptions.puzzlePool,
  );
  let configuredCountdownSeconds = Math.max(0, initialOptions.countdownSeconds ?? 0);
  let countdownRemainingSeconds = configuredCountdownSeconds;
  let lastMatchPuzzleIds: readonly string[] = [];
  let state: MatchState = createInitialMatchState({
    ...matchOptions,
    puzzlePool: activePuzzlePool,
  });
  let matchMetadata: ActiveMatchMetadata = createMatchMetadata(
    state,
    initialLocalPlayerId,
    clonePlayerAppearances(initialPlayerAppearances),
    configuredCountdownSeconds > 0,
  );
  let cachedUiState: MatchState = state;
  let cachedUiMetadata: ActiveMatchMetadata = matchMetadata;
  let cachedUiCountdown: number = countdownRemainingSeconds;
  let cachedUiSnapshot: MatchUiSnapshot = buildUiSnapshot(
    state,
    matchMetadata,
    countdownRemainingSeconds,
  );
  let cachedRenderState: MatchState = state;
  let cachedRenderMetadata: ActiveMatchMetadata = matchMetadata;
  let cachedRenderSnapshot: MatchRenderSnapshot = buildRenderSnapshot(state, matchMetadata);
  let lastNotifiedSnapshot: MatchUiSnapshot = cachedUiSnapshot;
  let uiNotifyAccumulatorSeconds = 0;

  const listeners = new Set<MatchStoreListener>();
  const pressedKeys: Record<PlayerId, Record<Direction, Set<string>>> = {
    player1: {
      forward: new Set(),
      slide: new Set(),
      left: new Set(),
      right: new Set(),
      jump: new Set(),
    },
    player2: {
      forward: new Set(),
      slide: new Set(),
      left: new Set(),
      right: new Set(),
      jump: new Set(),
    },
  };

  let inputs: Record<PlayerId, PlayerInput> = {
    player1: { ...IDLE_INPUT },
    player2: { ...IDLE_INPUT },
  };

  function getUiSnapshot(): MatchUiSnapshot {
    if (
      cachedUiState !== state ||
      cachedUiMetadata !== matchMetadata ||
      cachedUiCountdown !== countdownRemainingSeconds
    ) {
      cachedUiState = state;
      cachedUiMetadata = matchMetadata;
      cachedUiCountdown = countdownRemainingSeconds;
      cachedUiSnapshot = buildUiSnapshot(state, matchMetadata, countdownRemainingSeconds);
    }
    return cachedUiSnapshot;
  }

  function getRenderSnapshot(): MatchRenderSnapshot {
    if (cachedRenderState !== state || cachedRenderMetadata !== matchMetadata) {
      cachedRenderState = state;
      cachedRenderMetadata = matchMetadata;
      cachedRenderSnapshot = buildRenderSnapshot(state, matchMetadata);
    }
    return cachedRenderSnapshot;
  }

  function notify(): void {
    const snapshot = getUiSnapshot();
    lastNotifiedSnapshot = snapshot;
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  }

  function clearInputs(): void {
    for (const playerId of ['player1', 'player2'] as const) {
      pressedKeys[playerId].forward.clear();
      pressedKeys[playerId].slide.clear();
      pressedKeys[playerId].left.clear();
      pressedKeys[playerId].right.clear();
      pressedKeys[playerId].jump.clear();
    }
    inputs = {
      player1: { ...IDLE_INPUT },
      player2: { ...IDLE_INPUT },
    };
  }

  function syncPlayerInputFromKeys(playerId: PlayerId): void {
    const keys = pressedKeys[playerId];
    inputs = {
      ...inputs,
      [playerId]: {
        forward: keys.forward.size > 0,
        slide: keys.slide.size > 0,
        left: keys.left.size > 0,
        right: keys.right.size > 0,
        jump: keys.jump.size > 0,
      },
    };
  }

  function resolveTargetPlayerForBinding(binding: KeyBinding): PlayerId | null {
    if (state.player2Mode === 'LOCAL_HUMAN') {
      return binding.slot === 'primary' ? 'player1' : 'player2';
    }
    if (binding.slot === 'primary') {
      return matchMetadata.localPlayerId;
    }
    // Single-seat modes disallow secondary arrow bindings so local controls never steer opponent
    return null;
  }

  function setKeyState(keyOrCode: string, pressed: boolean): boolean {
    const binding = resolveKeyBinding(keyOrCode);
    if (!binding) {
      return false;
    }

    const targetPlayerId = resolveTargetPlayerForBinding(binding);
    if (!targetPlayerId) {
      // On keyup ensure no stale secondary key stays pressed if mode/perspective just switched
      if (!pressed) {
        for (const playerId of ['player1', 'player2'] as const) {
          if (pressedKeys[playerId][binding.direction].delete(binding.token)) {
            syncPlayerInputFromKeys(playerId);
          }
        }
      }
      return false;
    }

    const keySet = pressedKeys[targetPlayerId][binding.direction];
    if (pressed) {
      keySet.add(binding.token);
    } else {
      keySet.delete(binding.token);
    }

    syncPlayerInputFromKeys(targetPlayerId);
    return true;
  }

  function setPlayerInput(playerId: PlayerId, partialInput: Partial<PlayerInput>): void {
    inputs = {
      ...inputs,
      [playerId]: {
        ...inputs[playerId],
        ...partialInput,
      },
    };
  }

  function getInputs(): Readonly<Record<PlayerId, PlayerInput>> {
    return {
      player1: { ...inputs.player1 },
      player2: { ...inputs.player2 },
    };
  }

  function finalizeMatchCompletion(prevStatus: MatchStatus): void {
    if (
      prevStatus !== 'FINISHED' &&
      state.status === 'FINISHED' &&
      matchMetadata.completedAt === null
    ) {
      matchMetadata = {
        ...matchMetadata,
        completedAt: getTimestamp(),
      };
    }
  }

  function initialize(options: InitializeMatchOptions = {}): MatchUiSnapshot {
    const {
      localPlayerId = 'player1',
      playerAppearances,
      countdownSeconds,
      ...matchCreateOptions
    } = options;
    const targetMode: Player2Mode = matchCreateOptions.player2Mode ?? 'AUTO_RIVAL';
    activePuzzlePool = resolveOfflinePuzzlePool(targetMode, matchCreateOptions.puzzlePool);
    configuredCountdownSeconds = Math.max(0, countdownSeconds ?? 0);
    countdownRemainingSeconds = configuredCountdownSeconds;
    const excludePuzzleIds =
      matchCreateOptions.excludePuzzleIds ??
      (matchCreateOptions.seed === undefined && lastMatchPuzzleIds.length > 0
        ? lastMatchPuzzleIds
        : undefined);
    state = createInitialMatchState({
      ...matchCreateOptions,
      puzzlePool: activePuzzlePool,
      excludePuzzleIds,
    });
    lastMatchPuzzleIds = state.puzzles.map((puzzle) => puzzle.id);
    matchMetadata = createMatchMetadata(
      state,
      localPlayerId,
      playerAppearances ?? {},
      configuredCountdownSeconds > 0,
    );
    clearInputs();
    uiNotifyAccumulatorSeconds = 0;
    notify();
    return getUiSnapshot();
  }

  function reset(overrides: InitializeMatchOptions = {}): MatchUiSnapshot {
    const {
      localPlayerId = matchMetadata.localPlayerId,
      playerAppearances = matchMetadata.playerAppearances,
      countdownSeconds,
      ...matchResetOptions
    } = overrides;
    const targetMode: Player2Mode = matchResetOptions.player2Mode ?? state.player2Mode;
    if (countdownSeconds !== undefined) {
      configuredCountdownSeconds = Math.max(0, countdownSeconds);
    }
    countdownRemainingSeconds = configuredCountdownSeconds;
    if (matchResetOptions.puzzlePool !== undefined) {
      activePuzzlePool = matchResetOptions.puzzlePool;
    } else if (targetMode === 'ONLINE_HUMAN') {
      activePuzzlePool = undefined;
    } else if (activePuzzlePool === undefined) {
      activePuzzlePool = OFFLINE_AI_PUZZLES;
    }
    state = resetMatch(state, {
      ...matchResetOptions,
      puzzlePool: activePuzzlePool,
    });
    lastMatchPuzzleIds = state.puzzles.map((puzzle) => puzzle.id);
    matchMetadata = createMatchMetadata(
      state,
      localPlayerId,
      playerAppearances,
      configuredCountdownSeconds > 0,
    );
    clearInputs();
    uiNotifyAccumulatorSeconds = 0;
    notify();
    return getUiSnapshot();
  }

  function step(
    dt: number,
    inputOverrides?: Partial<Record<PlayerId, PlayerInput>>,
    answerSubmissions?: TickAnswerSubmissions,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }

    let simDt = dt;
    if (countdownRemainingSeconds > 0) {
      const clamped = Math.min(dt, MAX_SIMULATION_DT);
      const prevBeat = Math.ceil(countdownRemainingSeconds);
      countdownRemainingSeconds = Math.max(
        0,
        Math.round((countdownRemainingSeconds - clamped) * 1000) / 1000,
      );
      const nextBeat = Math.ceil(countdownRemainingSeconds);

      if (countdownRemainingSeconds > 0) {
        if (nextBeat !== prevBeat) {
          notify();
        }
        return;
      }

      // Countdown just hit GO! Transition into live simulation immediately.
      notify();
      simDt = Math.max(0.001, clamped - (prevBeat > 0 ? 0 : 0));
    }

    const resolvedInputs: Partial<Record<PlayerId, PlayerInput>> = {
      player1: inputOverrides?.player1 ?? inputs.player1,
      player2: inputOverrides?.player2 ?? inputs.player2,
    };

    const nextState = stepSimulation(state, resolvedInputs, simDt, answerSubmissions);
    if (nextState === state) {
      return;
    }

    const prevStatus = state.status;
    state = nextState;
    finalizeMatchCompletion(prevStatus);
    const currentSnapshot = getUiSnapshot();

    if (hasDiscreteUiChange(lastNotifiedSnapshot, currentSnapshot)) {
      uiNotifyAccumulatorSeconds = 0;
      notify();
      return;
    }

    uiNotifyAccumulatorSeconds += Math.min(simDt, MAX_SIMULATION_DT);
    if (uiNotifyAccumulatorSeconds >= uiUpdateIntervalSeconds) {
      uiNotifyAccumulatorSeconds = 0;
      if (hasContinuousUiChange(lastNotifiedSnapshot, currentSnapshot)) {
        notify();
      }
    }
  }

  function submitAnswer(
    playerId: PlayerId,
    selectedOptionIndex: number,
  ): StoreSubmitAnswerResult {
    if (countdownRemainingSeconds > 0) {
      return {
        accepted: false,
        correct: false,
        unlockedCheckpointIndex: null,
        eliminated: false,
        reason: 'NOT_AT_CHECKPOINT',
        snapshot: getUiSnapshot(),
      };
    }
    const prevStatus = state.status;
    const result = submitPuzzleAnswer(state, playerId, selectedOptionIndex);
    if (result.state !== state) {
      state = result.state;
      finalizeMatchCompletion(prevStatus);
      uiNotifyAccumulatorSeconds = 0;
      notify();
    }

    return {
      accepted: result.accepted,
      correct: result.correct,
      unlockedCheckpointIndex: result.unlockedCheckpointIndex,
      eliminated: result.eliminated ?? false,
      reason: result.reason,
      snapshot: getUiSnapshot(),
    };
  }

  function submitTickAnswers(
    submissions: TickAnswerSubmissions,
  ): StoreTickAnswerResults {
    const prevStatus = state.status;
    const tickResult = engineSubmitTickAnswers(state, submissions);
    if (tickResult.state !== state) {
      state = tickResult.state;
      finalizeMatchCompletion(prevStatus);
      uiNotifyAccumulatorSeconds = 0;
      notify();
    }

    const snapshot = getUiSnapshot();
    const mappedResults: Partial<Record<PlayerId, StoreSubmitAnswerResult>> = {};
    for (const playerId of ['player1', 'player2'] as const) {
      const res = tickResult.results[playerId];
      if (res) {
        mappedResults[playerId] = {
          accepted: res.accepted,
          correct: res.correct,
          unlockedCheckpointIndex: res.unlockedCheckpointIndex,
          eliminated: res.eliminated ?? false,
          reason: res.reason,
          snapshot,
        };
      }
    }

    return {
      snapshot,
      results: mappedResults,
    };
  }

  function setPlayer2Mode(mode: Player2Mode): MatchUiSnapshot {
    const nextState = engineSetPlayer2Mode(state, mode);
    if (nextState !== state) {
      state = nextState;
      clearInputs();
      uiNotifyAccumulatorSeconds = 0;
      notify();
    }
    return getUiSnapshot();
  }

  function setLocalPlayerId(playerId: PlayerId): MatchUiSnapshot {
    if (matchMetadata.localPlayerId === playerId) {
      return getUiSnapshot();
    }
    matchMetadata = {
      ...matchMetadata,
      localPlayerId: playerId,
    };
    clearInputs();
    uiNotifyAccumulatorSeconds = 0;
    notify();
    return getUiSnapshot();
  }

  function setPlayerAppearances(appearances: PlayerAppearanceMap): MatchUiSnapshot {
    matchMetadata = {
      ...matchMetadata,
      playerAppearances: clonePlayerAppearances(appearances),
    };
    uiNotifyAccumulatorSeconds = 0;
    notify();
    return getUiSnapshot();
  }

  function subscribe(listener: MatchStoreListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function attachKeyboardListeners(target?: KeyboardEventTarget): () => void {
    const resolvedTarget: KeyboardEventTarget | undefined =
      target ?? (typeof window !== 'undefined' ? window : undefined);
    if (!resolvedTarget) {
      return () => {};
    }

    const onKeyDown = (event: KeyboardEventLike): void => {
      const keyId = event.code || event.key;
      const handled = setKeyState(keyId, true) || setKeyState(event.key, true);
      if (
        handled &&
        (PREVENT_DEFAULT_KEYS.has(event.key) || PREVENT_DEFAULT_KEYS.has(keyId))
      ) {
        event.preventDefault?.();
      }
    };

    const onKeyUp = (event: KeyboardEventLike): void => {
      const keyId = event.code || event.key;
      setKeyState(keyId, false);
      setKeyState(event.key, false);
    };

    const onBlur = (): void => {
      clearInputs();
    };

    resolvedTarget.addEventListener('keydown', onKeyDown);
    resolvedTarget.addEventListener('keyup', onKeyUp);
    resolvedTarget.addEventListener('blur', onBlur);

    return () => {
      resolvedTarget.removeEventListener('keydown', onKeyDown);
      resolvedTarget.removeEventListener('keyup', onKeyUp);
      resolvedTarget.removeEventListener('blur', onBlur);
      clearInputs();
    };
  }

  const renderRef = {
    get current(): MatchRenderSnapshot {
      return getRenderSnapshot();
    },
  };

  return {
    renderRef,
    initialize,
    reset,
    step,
    submitAnswer,
    submitTickAnswers,
    setPlayer2Mode,
    setLocalPlayerId,
    setPlayerAppearances,
    getUiSnapshot,
    getRenderSnapshot,
    subscribe,
    setKeyState,
    setPlayerInput,
    clearInputs,
    getInputs,
    attachKeyboardListeners,
  };
}

export const matchStore: MatchStore = createMatchStore();
