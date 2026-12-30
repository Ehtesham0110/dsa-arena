import {
  DEFAULT_CHECKPOINT_COUNT,
  IDLE_INPUT,
  createTrackConfig,
  evaluateCourseFrame,
} from '@dsa-arena/shared';
import type {
  CourseProfile,
  Difficulty,
  MatchFinishReason,
  MatchStatus,
  PlayerCheckpointState,
  PlayerId,
  PlayerInput,
  SanitizedOnlineMatchSnapshot,
  SanitizedOnlinePlayerState,
  TrackConfig,
  Vec3,
} from '@dsa-arena/shared';
import {
  getOpponentPlayerId,
} from '../bridge/matchStore';
import type {
  KeyboardEventLike,
  KeyboardEventTarget,
  MatchCheckpointPuzzleMeta,
  MatchRenderSnapshot,
  MatchUiSnapshot,
  PlayerAppearanceMap,
  PlayerRenderSnapshot,
  PlayerUiSnapshot,
  UnlockedCheckpointBanner,
} from '../bridge/matchStore';
import { onlineStore } from './onlineStore';
import type { OnlineStore } from './onlineStore';
import type {
  OnlineClientMatchPhase,
  OnlineConnectionStatus,
  OnlineMatchClientError,
  OnlineMatchParticipantInfo,
  OnlineState,
} from './onlineTypes';

export const REMOTE_INTERPOLATION_BUFFER_MS = 60;
export const LOCAL_INTERPOLATION_BUFFER_MS = 35;
export const ONLINE_INPUT_SEND_INTERVAL_MS = 33;
const MAX_SNAPSHOT_BUFFER_SIZE = 32;
const TELEPORT_SNAP_DISTANCE_Z = 6;

interface BufferedSnapshotEntry {
  readonly tick: number;
  readonly receivedAtMs: number;
  readonly serverTimeMs: number;
  readonly snapshot: SanitizedOnlineMatchSnapshot;
}

export interface OnlineRaceMeta {
  readonly phase: OnlineClientMatchPhase;
  readonly matchId: string | null;
  readonly roomId: string | null;
  readonly countdownMs: number;
  readonly countdownRemainingMs: number;
  readonly connectionStatus: OnlineConnectionStatus;
  readonly pendingAnswerCheckpointIndex: number | null;
  readonly errorMessage: string | null;
  readonly matchError: OnlineMatchClientError | null;
  readonly isFinished: boolean;
  readonly winnerId: PlayerId | null;
  readonly finishReason: MatchFinishReason | null;
}

export interface OnlineRaceRuntime {
  readonly renderRef: { current: MatchRenderSnapshot };
  getUiSnapshot(): MatchUiSnapshot;
  getRenderSnapshot(): MatchRenderSnapshot;
  getOnlineMeta(): OnlineRaceMeta;
  subscribe(listener: (snapshot: MatchUiSnapshot) => void): () => void;
  stepFrame(nowMs?: number): MatchRenderSnapshot;
  syncFromOnlineState(state: OnlineState, nowMs?: number): void;
  attachKeyboardListeners(
    target?: KeyboardEventTarget | null,
    nowMsProvider?: () => number,
  ): () => void;
  submitAnswer(optionIndex: number): Promise<boolean>;
  resetRuntime(): void;
}

const PRIMARY_KEY_TO_DIRECTION: Readonly<Record<string, keyof PlayerInput>> = {
  KeyW: 'forward',
  w: 'forward',
  W: 'forward',
  KeyS: 'slide',
  s: 'slide',
  S: 'slide',
  KeyA: 'left',
  a: 'left',
  A: 'left',
  KeyD: 'right',
  d: 'right',
  D: 'right',
  Space: 'jump',
  ' ': 'jump',
};

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function getDefaultClockMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function buildAppearanceMap(
  players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  } | null,
): PlayerAppearanceMap {
  if (!players) {
    return {};
  }
  return {
    player1: players.player1.appearance,
    player2: players.player2.appearance,
  };
}

function createPlaceholderTrack(): TrackConfig {
  return createTrackConfig({
    checkpointCount: DEFAULT_CHECKPOINT_COUNT,
    seed: 1,
    courseProfile: 'full',
    difficulty: 'medium',
  });
}

function toPlayerCheckpointState(
  cp: SanitizedOnlinePlayerState['checkpoints'][number],
): PlayerCheckpointState {
  return {
    checkpointIndex: cp.checkpointIndex,
    status: cp.status,
    timeRemainingSeconds: cp.timeRemainingSeconds,
    cooldownRemainingSeconds: cp.cooldownRemainingSeconds,
    attempts: cp.attempts,
    timedOutCount: cp.timedOutCount,
    lastSelectedOptionIndex: cp.lastSelectedOptionIndex,
    feedback: cp.feedback,
  };
}

function computeTrackProgress(track: TrackConfig, positionZ: number): number {
  const totalSpan = track.startZ - track.finishZ;
  if (totalSpan <= 0) return 0;
  return Math.min(1, Math.max(0, (track.startZ - positionZ) / totalSpan));
}

function buildUnlockedBanner(
  player: SanitizedOnlinePlayerState,
  disclosures: SanitizedOnlineMatchSnapshot['disclosures'],
): UnlockedCheckpointBanner | null {
  let latestIndex = -1;
  for (let i = 0; i < player.checkpoints.length; i += 1) {
    if (player.checkpoints[i]?.status === 'UNLOCKED') {
      latestIndex = i;
    }
  }
  if (latestIndex < 0) return null;
  const cp = player.checkpoints[latestIndex];
  const disclosure = disclosures?.find((item) => item.checkpointIndex === latestIndex);
  return {
    checkpointIndex: latestIndex,
    message:
      cp.feedback.kind === 'UNLOCKED' && cp.feedback.message
        ? cp.feedback.message
        : `Gate ${latestIndex + 1} unlocked.`,
    explanation: cp.feedback.explanation ?? disclosure?.explanation,
  };
}

function toPlayerUiSnapshot(
  player: SanitizedOnlinePlayerState,
  track: TrackConfig,
  labelOverride: string | undefined,
  isLocalPlayer: boolean,
  disclosures: SanitizedOnlineMatchSnapshot['disclosures'],
): PlayerUiSnapshot {
  const checkpoints = player.checkpoints.map(toPlayerCheckpointState);
  const activeCheckpoint = checkpoints[player.currentCheckpointIndex] ?? null;

  return {
    id: player.id,
    label: labelOverride ?? player.label,
    position: player.position,
    velocityZ: player.velocityZ,
    status: player.status,
    progress: computeTrackProgress(track, player.position.z),
    hearts: player.hearts,
    maxHearts: player.maxHearts,
    slideRemainingSeconds: player.slideRemainingSeconds,
    currentCheckpointIndex: player.currentCheckpointIndex,
    timeRemainingSeconds: activeCheckpoint?.timeRemainingSeconds ?? 0,
    cooldownRemainingSeconds: activeCheckpoint?.cooldownRemainingSeconds ?? 0,
    attempts: activeCheckpoint?.attempts ?? 0,
    timedOutCount: activeCheckpoint?.timedOutCount ?? 0,
    feedback: activeCheckpoint?.feedback ?? { kind: 'NONE', message: '' },
    lastUnlockedCheckpoint: buildUnlockedBanner(player, disclosures),
    activeCheckpoint,
    checkpoints,
    // Strictly preserve viewer isolation: opponent active puzzle must stay null.
    activePuzzle: isLocalPlayer ? player.activePuzzle : null,
    finishTimeSeconds: player.finishTimeSeconds,
  };
}

function shouldSnapBetweenStates(
  a: SanitizedOnlinePlayerState,
  b: SanitizedOnlinePlayerState,
): boolean {
  if (Math.abs(b.position.z - a.position.z) > TELEPORT_SNAP_DISTANCE_Z) {
    return true;
  }
  if (a.fallPhase !== 'NONE' && b.fallPhase === 'NONE') {
    return true;
  }
  if (b.lastRespawnedAtSeconds !== a.lastRespawnedAtSeconds) {
    return true;
  }
  return false;
}

function interpolatePlayerRenderState(
  buffer: readonly BufferedSnapshotEntry[],
  playerId: PlayerId,
  track: TrackConfig,
  renderTimeMs: number,
): PlayerRenderSnapshot {
  const latest = buffer[buffer.length - 1];
  if (!latest) {
    throw new Error('Cannot interpolate player without buffered snapshots');
  }

  let sampleA = latest;
  let sampleB = latest;

  if (buffer.length > 1) {
    const first = buffer[0];
    if (renderTimeMs <= first.receivedAtMs) {
      sampleA = first;
      sampleB = first;
    } else if (renderTimeMs >= latest.receivedAtMs) {
      sampleA = latest;
      sampleB = latest;
    } else {
      for (let i = 0; i < buffer.length - 1; i += 1) {
        const curr = buffer[i];
        const next = buffer[i + 1];
        if (renderTimeMs >= curr.receivedAtMs && renderTimeMs <= next.receivedAtMs) {
          sampleA = curr;
          sampleB = next;
          break;
        }
      }
    }
  }

  const playerA = sampleA.snapshot.players[playerId];
  const playerB = sampleB.snapshot.players[playerId];

  const spanMs = sampleB.receivedAtMs - sampleA.receivedAtMs;
  const rawAlpha = spanMs > 0 ? (renderTimeMs - sampleA.receivedAtMs) / spanMs : 1;
  const alpha = Math.max(0, Math.min(1, rawAlpha));

  const snapToB = sampleA === sampleB || shouldSnapBetweenStates(playerA, playerB);
  const chosen = snapToB ? playerB : alpha >= 0.5 ? playerB : playerA;

  let interpPos: Vec3;
  let interpWorldPos: Vec3;
  let interpHeading: number;
  let velocityY: number;
  let velocityZ: number;

  if (snapToB) {
    interpPos = playerB.position;
    interpWorldPos = playerB.worldPosition;
    interpHeading = playerB.headingRadians;
    velocityY = playerB.velocityY;
    velocityZ = playerB.velocityZ;
  } else {
    const x = lerp(playerA.position.x, playerB.position.x, alpha);
    const y = lerp(playerA.position.y, playerB.position.y, alpha);
    const z = lerp(playerA.position.z, playerB.position.z, alpha);
    interpPos = { x, y, z };
    const frame = evaluateCourseFrame(track, z, x, y);
    interpWorldPos = frame.worldPosition;
    interpHeading = frame.headingRadians;
    velocityY = lerp(playerA.velocityY, playerB.velocityY, alpha);
    velocityZ = lerp(playerA.velocityZ, playerB.velocityZ, alpha);
  }

  return {
    id: playerId,
    position: interpPos,
    worldPosition: interpWorldPos,
    headingRadians: interpHeading,
    velocityY,
    velocityZ,
    isGrounded: chosen.isGrounded,
    fallPhase: chosen.fallPhase,
    fallRespawnRemainingSeconds: chosen.fallRespawnRemainingSeconds,
    fallStartedAtSeconds: chosen.fallStartedAtSeconds,
    lastRespawnedAtSeconds: chosen.lastRespawnedAtSeconds,
    slideRemainingSeconds: chosen.slideRemainingSeconds,
    hearts: chosen.hearts,
    maxHearts: chosen.maxHearts,
    staggerRemainingSeconds: chosen.staggerRemainingSeconds,
    invulnerableRemainingSeconds: chosen.invulnerableRemainingSeconds,
    lastLandedAtSeconds: chosen.lastLandedAtSeconds,
    lastHitAtSeconds: chosen.lastHitAtSeconds,
    status: chosen.status,
    currentCheckpointIndex: chosen.currentCheckpointIndex,
    checkpointStatuses: chosen.checkpoints.map((cp) => cp.status),
  };
}

function buildCheckpointPuzzleMeta(
  snapshot: SanitizedOnlineMatchSnapshot,
  localPlayerId: PlayerId,
): readonly MatchCheckpointPuzzleMeta[] {
  const localPlayer = snapshot.players[localPlayerId];
  const disclosures = snapshot.disclosures ?? [];
  const meta: MatchCheckpointPuzzleMeta[] = [];

  for (let i = 0; i < snapshot.checkpointCount; i += 1) {
    const disclosure = disclosures.find((item) => item.checkpointIndex === i);
    if (disclosure) {
      meta.push({
        checkpointIndex: i,
        id: disclosure.id,
        category: disclosure.category,
        topic: disclosure.topic,
        difficulty: disclosure.difficulty,
        question: disclosure.question,
        explanation: disclosure.explanation,
      });
      continue;
    }

    if (i === localPlayer.currentCheckpointIndex && localPlayer.activePuzzle) {
      meta.push({
        checkpointIndex: i,
        id: localPlayer.activePuzzle.id,
        category: localPlayer.activePuzzle.category,
        topic: localPlayer.activePuzzle.topic,
        difficulty: localPlayer.activePuzzle.difficulty,
        question: localPlayer.activePuzzle.question,
      });
      continue;
    }

    meta.push({
      checkpointIndex: i,
      id: `online-gate-${i}`,
      category: 'ALGORITHM_TRACING',
      topic: 'DSA Gate',
      difficulty: snapshot.difficulty,
      question: `Gate ${i + 1}`,
    });
  }

  return meta;
}

function createEmptyUiSnapshot(track: TrackConfig): MatchUiSnapshot {
  const emptyCheckpoints: PlayerCheckpointState[] = Array.from(
    { length: DEFAULT_CHECKPOINT_COUNT },
    (_, idx) => ({
      checkpointIndex: idx,
      status: 'LOCKED',
      timeRemainingSeconds: 30,
      cooldownRemainingSeconds: 0,
      attempts: 0,
      timedOutCount: 0,
      lastSelectedOptionIndex: null,
      feedback: { kind: 'NONE', message: '' },
    }),
  );

  const makePlayer = (id: PlayerId, label: string, x: number): PlayerUiSnapshot => ({
    id,
    label,
    position: { x, y: 0, z: track.startZ },
    velocityZ: 0,
    status: 'RACING',
    progress: 0,
    hearts: 3,
    maxHearts: 3,
    slideRemainingSeconds: 0,
    currentCheckpointIndex: 0,
    timeRemainingSeconds: 30,
    cooldownRemainingSeconds: 0,
    attempts: 0,
    timedOutCount: 0,
    feedback: { kind: 'NONE', message: '' },
    lastUnlockedCheckpoint: null,
    activeCheckpoint: emptyCheckpoints[0] ?? null,
    checkpoints: emptyCheckpoints,
    activePuzzle: null,
    finishTimeSeconds: null,
  });

  return {
    matchId: 'online-idle',
    startedAt: '',
    completedAt: null,
    initialPlayer2Mode: 'ONLINE_HUMAN',
    initialDifficulty: 'medium',
    localPlayerId: 'player1',
    playerAppearances: buildAppearanceMap(null),
    status: 'RACING',
    finishReason: null,
    seed: 1,
    elapsedSeconds: 0,
    countdownRemainingSeconds: 0,
    hasCountdown: false,
    difficulty: 'medium',
    player2Mode: 'ONLINE_HUMAN',
    winnerId: null,
    checkpointCount: DEFAULT_CHECKPOINT_COUNT,
    checkpointPuzzles: [],
    track,
    players: {
      player1: makePlayer('player1', 'Player 1', track.laneCenters.player1),
      player2: makePlayer('player2', 'Player 2', track.laneCenters.player2),
    },
  };
}

function createEmptyRenderSnapshot(track: TrackConfig): MatchRenderSnapshot {
  const makePlayer = (id: PlayerId, x: number): PlayerRenderSnapshot => {
    const frame = evaluateCourseFrame(track, track.startZ, x, 0);
    return {
      id,
      position: { x, y: 0, z: track.startZ },
      worldPosition: frame.worldPosition,
      headingRadians: frame.headingRadians,
      velocityY: 0,
      velocityZ: 0,
      isGrounded: true,
      fallPhase: 'NONE',
      fallRespawnRemainingSeconds: 0,
      fallStartedAtSeconds: null,
      lastRespawnedAtSeconds: null,
      slideRemainingSeconds: 0,
      hearts: 3,
      maxHearts: 3,
      staggerRemainingSeconds: 0,
      invulnerableRemainingSeconds: 0,
      lastLandedAtSeconds: null,
      lastHitAtSeconds: null,
      status: 'RACING',
      currentCheckpointIndex: 0,
      checkpointStatuses: Array.from({ length: DEFAULT_CHECKPOINT_COUNT }, () => 'LOCKED'),
    };
  };

  return {
    status: 'RACING',
    finishReason: null,
    elapsedSeconds: 0,
    localPlayerId: 'player1',
    playerAppearances: buildAppearanceMap(null),
    player2Mode: 'ONLINE_HUMAN',
    winnerId: null,
    track,
    players: {
      player1: makePlayer('player1', track.laneCenters.player1),
      player2: makePlayer('player2', track.laneCenters.player2),
    },
  };
}

export function createOnlineRaceRuntime(
  store: OnlineStore = onlineStore,
  clockMs: () => number = getDefaultClockMs,
): OnlineRaceRuntime {
  let cachedTrackKey: string | null = null;
  let cachedTrack: TrackConfig = createPlaceholderTrack();
  let activeMatchId: string | null = null;
  let lastAcceptedTick = -1;
  let snapshotBuffer: BufferedSnapshotEntry[] = [];
  let cachedParticipants: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  } | null = null;
  let cachedAppearances: PlayerAppearanceMap = buildAppearanceMap(null);
  let latestMeta: OnlineRaceMeta = {
    phase: 'IDLE',
    matchId: null,
    roomId: null,
    countdownMs: 0,
    countdownRemainingMs: 0,
    connectionStatus: store.getState().status,
    pendingAnswerCheckpointIndex: null,
    errorMessage: store.getState().error,
    matchError: store.getState().activeMatch.error,
    isFinished: false,
    winnerId: null,
    finishReason: null,
  };

  let uiSnapshot: MatchUiSnapshot = createEmptyUiSnapshot(cachedTrack);
  const renderRef: { current: MatchRenderSnapshot } = {
    current: createEmptyRenderSnapshot(cachedTrack),
  };

  const listeners = new Set<(snapshot: MatchUiSnapshot) => void>();

  function emitUi(): void {
    for (const listener of listeners) {
      listener(uiSnapshot);
    }
  }

  function resolveTrackForSnapshot(snapshot: SanitizedOnlineMatchSnapshot): TrackConfig {
    const key = `${snapshot.trackSeed}:${snapshot.difficulty}:${snapshot.courseProfile}:${snapshot.checkpointCount}`;
    if (cachedTrackKey !== key) {
      cachedTrack = createTrackConfig({
        checkpointCount: snapshot.checkpointCount,
        seed: snapshot.trackSeed,
        courseProfile: snapshot.courseProfile as CourseProfile,
        difficulty: snapshot.difficulty as Difficulty,
      });
      cachedTrackKey = key;
    }
    return cachedTrack;
  }

  function rebuildUiSnapshot(
    snapshot: SanitizedOnlineMatchSnapshot,
    track: TrackConfig,
    localPlayerId: PlayerId,
    participants: {
      readonly player1: OnlineMatchParticipantInfo;
      readonly player2: OnlineMatchParticipantInfo;
    } | null,
    appearances: PlayerAppearanceMap,
    isFinished: boolean,
    countdownRemainingSeconds: number,
    hasCountdown: boolean,
  ): MatchUiSnapshot {
    const serverStatus: MatchStatus =
      snapshot.status === 'FINISHED' || isFinished ? 'FINISHED' : 'RACING';

    return {
      matchId: snapshot.matchId,
      startedAt: '',
      completedAt: serverStatus === 'FINISHED' ? new Date().toISOString() : null,
      initialPlayer2Mode: 'ONLINE_HUMAN',
      initialDifficulty: snapshot.difficulty,
      localPlayerId,
      playerAppearances: appearances,
      status: serverStatus,
      finishReason: snapshot.finishReason,
      seed: snapshot.trackSeed,
      elapsedSeconds: snapshot.elapsedSeconds,
      countdownRemainingSeconds,
      hasCountdown,
      difficulty: snapshot.difficulty,
      player2Mode: 'ONLINE_HUMAN',
      winnerId: snapshot.winnerId,
      checkpointCount: snapshot.checkpointCount,
      checkpointPuzzles: buildCheckpointPuzzleMeta(snapshot, localPlayerId),
      track,
      players: {
        player1: toPlayerUiSnapshot(
          snapshot.players.player1,
          track,
          participants?.player1.username,
          localPlayerId === 'player1',
          snapshot.disclosures,
        ),
        player2: toPlayerUiSnapshot(
          snapshot.players.player2,
          track,
          participants?.player2.username,
          localPlayerId === 'player2',
          snapshot.disclosures,
        ),
      },
    };
  }

  function refreshRenderFromBuffer(nowMs: number): MatchRenderSnapshot {
    const latest = snapshotBuffer[snapshotBuffer.length - 1];
    if (!latest) {
      return renderRef.current;
    }

    const snap = latest.snapshot;
    const localPlayerId = uiSnapshot.localPlayerId;
    const opponentPlayerId = getOpponentPlayerId(localPlayerId);

    const localRender = interpolatePlayerRenderState(
      snapshotBuffer,
      localPlayerId,
      cachedTrack,
      nowMs - LOCAL_INTERPOLATION_BUFFER_MS,
    );
    const remoteRender = interpolatePlayerRenderState(
      snapshotBuffer,
      opponentPlayerId,
      cachedTrack,
      nowMs - REMOTE_INTERPOLATION_BUFFER_MS,
    );

    const players: Readonly<Record<PlayerId, PlayerRenderSnapshot>> =
      localPlayerId === 'player1'
        ? { player1: localRender, player2: remoteRender }
        : { player1: remoteRender, player2: localRender };

    renderRef.current = {
      status: snap.status,
      finishReason: snap.finishReason,
      elapsedSeconds: snap.elapsedSeconds,
      localPlayerId,
      playerAppearances: cachedAppearances,
      player2Mode: 'ONLINE_HUMAN',
      winnerId: snap.winnerId,
      track: cachedTrack,
      players,
    };

    return renderRef.current;
  }

  function syncFromOnlineState(onlineState: OnlineState, nowMs: number = clockMs()): void {
    const active = onlineState.activeMatch;
    const snap = active.finishedResult?.snapshot ?? active.latestSnapshot;

    latestMeta = {
      phase: active.phase,
      matchId: active.matchId,
      roomId: active.roomId,
      countdownMs: active.countdownMs,
      countdownRemainingMs: active.countdownRemainingMs,
      connectionStatus: onlineState.status,
      pendingAnswerCheckpointIndex: active.pendingAnswerCheckpointIndex,
      errorMessage: onlineState.error,
      matchError: active.error,
      isFinished: active.phase === 'FINISHED' || active.finishedResult !== null,
      winnerId:
        active.finishedResult?.winnerId ??
        snap?.winnerId ??
        null,
      finishReason:
        active.finishedResult?.finishReason ??
        snap?.finishReason ??
        null,
    };

    if (active.phase === 'IDLE' || !active.matchId || !snap) {
      if (active.reconnecting && activeMatchId !== null) {
        emitUi();
        return;
      }
      if (activeMatchId !== null) {
        activeMatchId = null;
        lastAcceptedTick = -1;
        snapshotBuffer = [];
        cachedParticipants = null;
        cachedAppearances = buildAppearanceMap(null);
        cachedTrack = createPlaceholderTrack();
        cachedTrackKey = null;
        uiSnapshot = createEmptyUiSnapshot(cachedTrack);
        renderRef.current = createEmptyRenderSnapshot(cachedTrack);
        emitUi();
      } else {
        emitUi();
      }
      return;
    }

    const matchChanged = active.matchId !== activeMatchId;
    if (matchChanged) {
      activeMatchId = active.matchId;
      lastAcceptedTick = -1;
      snapshotBuffer = [];
    }

    const track = resolveTrackForSnapshot(snap);
    const localPlayerId: PlayerId = active.localPlayerId ?? 'player1';
    cachedParticipants = active.players;
    cachedAppearances = buildAppearanceMap(active.players);

    // Reject out-of-order ticks so remote player never snaps backwards;
    // allow refreshing buffer when restoring same tick cleanly.
    if (snap.tick > lastAcceptedTick || snapshotBuffer.length === 0) {
      lastAcceptedTick = Math.max(lastAcceptedTick, snap.tick);
      snapshotBuffer = [
        ...snapshotBuffer.slice(-(MAX_SNAPSHOT_BUFFER_SIZE - 1)),
        {
          tick: snap.tick,
          receivedAtMs: nowMs,
          serverTimeMs: active.serverTimeMs ?? nowMs,
          snapshot: snap,
        },
      ];
    } else if (active.finishedResult && snapshotBuffer.length > 0) {
      // If finish payload shares the same tick, replace final snapshot cleanly for disclosures.
      const last = snapshotBuffer[snapshotBuffer.length - 1];
      if (last.tick === snap.tick) {
        snapshotBuffer = [
          ...snapshotBuffer.slice(0, -1),
          {
            ...last,
            snapshot: snap,
          },
        ];
      }
    }

    uiSnapshot = rebuildUiSnapshot(
      snapshotBuffer[snapshotBuffer.length - 1]?.snapshot ?? snap,
      track,
      localPlayerId,
      cachedParticipants,
      cachedAppearances,
      active.phase === 'FINISHED' || active.finishedResult !== null,
      active.phase === 'COUNTDOWN' ? Math.max(0, active.countdownRemainingMs / 1000) : 0,
      active.countdownMs > 0,
    );

    refreshRenderFromBuffer(nowMs);
    emitUi();
  }

  // Subscribe immediately so store updates always populate buffered snapshots.
  syncFromOnlineState(store.getState(), clockMs());
  store.subscribe((nextState) => {
    syncFromOnlineState(nextState, clockMs());
  });

  function stepFrame(nowMs: number = clockMs()): MatchRenderSnapshot {
    if (snapshotBuffer.length === 0) {
      return renderRef.current;
    }
    return refreshRenderFromBuffer(nowMs);
  }

  function attachKeyboardListeners(
    target?: KeyboardEventTarget | null,
    nowMsProvider: () => number = clockMs,
  ): () => void {
    const resolvedTarget: KeyboardEventTarget | null =
      target !== undefined
        ? target
        : typeof window !== 'undefined'
          ? window
          : null;

    if (!resolvedTarget) {
      return () => undefined;
    }

    const pressed = new Set<string>();
    let lastSent: PlayerInput = { ...IDLE_INPUT };
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const computeInput = (): PlayerInput => {
      let forward = false;
      let slide = false;
      let left = false;
      let right = false;
      let jump = false;

      for (const token of pressed) {
        const dir = PRIMARY_KEY_TO_DIRECTION[token];
        if (!dir) continue;
        if (dir === 'forward') forward = true;
        if (dir === 'slide') slide = true;
        if (dir === 'left') left = true;
        if (dir === 'right') right = true;
        if (dir === 'jump') jump = true;
      }

      return { forward, slide, left, right, jump };
    };

    const inputsEqual = (a: PlayerInput, b: PlayerInput): boolean =>
      a.forward === b.forward &&
      a.slide === b.slide &&
      a.left === b.left &&
      a.right === b.right &&
      Boolean(a.jump) === Boolean(b.jump);

    const flushInput = (force = false): void => {
      const online = store.getState();
      if (
        online.activeMatch.phase !== 'RACING' ||
        online.activeMatch.reconnecting ||
        online.status !== 'CONNECTED'
      ) {
        if (!inputsEqual(lastSent, IDLE_INPUT)) {
          lastSent = { ...IDLE_INPUT };
        }
        return;
      }
      const next = computeInput();
      if (force || !inputsEqual(next, lastSent)) {
        lastSent = next;
        void store.sendMatchInput(next);
      }
    };

    const onKeyDown = (event: KeyboardEventLike) => {
      const token =
        event.code && PRIMARY_KEY_TO_DIRECTION[event.code]
          ? event.code
          : PRIMARY_KEY_TO_DIRECTION[event.key]
            ? event.key
            : null;
      if (!token) return;
      if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault?.();
      }
      if (event.repeat) return;
      pressed.add(token);
      flushInput(true);
    };

    const onKeyUp = (event: KeyboardEventLike) => {
      const direction =
        (event.code && PRIMARY_KEY_TO_DIRECTION[event.code]) ||
        PRIMARY_KEY_TO_DIRECTION[event.key];
      if (!direction) return;
      for (const [key, dir] of Object.entries(PRIMARY_KEY_TO_DIRECTION)) {
        if (dir === direction) {
          pressed.delete(key);
        }
      }
      flushInput(true);
    };

    const onBlur = () => {
      if (pressed.size === 0) return;
      pressed.clear();
      if (store.getState().activeMatch.phase === 'RACING') {
        lastSent = { ...IDLE_INPUT };
        void store.sendMatchInput(IDLE_INPUT);
      }
    };

    resolvedTarget.addEventListener('keydown', onKeyDown);
    resolvedTarget.addEventListener('keyup', onKeyUp);
    resolvedTarget.addEventListener('blur', onBlur);

    let lastHeartbeatAtMs = nowMsProvider();
    intervalId = setInterval(() => {
      const online = store.getState();
      if (online.activeMatch.phase !== 'RACING') return;
      const current = computeInput();
      const hasActiveInput =
        current.forward || current.slide || current.left || current.right || Boolean(current.jump);
      const now = nowMsProvider();
      if (hasActiveInput && now - lastHeartbeatAtMs >= ONLINE_INPUT_SEND_INTERVAL_MS) {
        lastHeartbeatAtMs = now;
        lastSent = current;
        void store.sendMatchInput(current);
      }
    }, ONLINE_INPUT_SEND_INTERVAL_MS);

    return () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
      resolvedTarget.removeEventListener('keydown', onKeyDown);
      resolvedTarget.removeEventListener('keyup', onKeyUp);
      resolvedTarget.removeEventListener('blur', onBlur);
      if (store.getState().activeMatch.phase === 'RACING') {
        void store.sendMatchInput(IDLE_INPUT);
      }
      pressed.clear();
    };
  }

  async function submitAnswer(optionIndex: number): Promise<boolean> {
    const online = store.getState();
    const active = online.activeMatch;
    if (
      active.phase !== 'RACING' ||
      active.reconnecting ||
      online.status !== 'CONNECTED' ||
      !active.latestSnapshot ||
      !active.localPlayerId
    ) {
      return false;
    }
    const localPlayer = active.latestSnapshot.players[active.localPlayerId];
    if (!localPlayer || localPlayer.status !== 'AT_CHECKPOINT') {
      return false;
    }
    const checkpointIndex = localPlayer.currentCheckpointIndex;
    if (active.pendingAnswerCheckpointIndex === checkpointIndex) {
      return false;
    }
    const res = await store.submitMatchAnswer(optionIndex, checkpointIndex);
    return res.ok;
  }

  function resetRuntime(): void {
    activeMatchId = null;
    lastAcceptedTick = -1;
    snapshotBuffer = [];
    cachedParticipants = null;
    cachedAppearances = buildAppearanceMap(null);
    cachedTrack = createPlaceholderTrack();
    cachedTrackKey = null;
    uiSnapshot = createEmptyUiSnapshot(cachedTrack);
    renderRef.current = createEmptyRenderSnapshot(cachedTrack);
    emitUi();
  }

  return {
    renderRef,
    getUiSnapshot: () => uiSnapshot,
    getRenderSnapshot: () => renderRef.current,
    getOnlineMeta: () => latestMeta,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stepFrame,
    syncFromOnlineState,
    attachKeyboardListeners,
    submitAnswer,
    resetRuntime,
  };
}

export const onlineRaceRuntime: OnlineRaceRuntime = createOnlineRaceRuntime();
