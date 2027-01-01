import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHECKPOINT_COUNT,
  createInitialMatchState,
  createTrackConfig,
  serializeOnlineMatchSnapshot,
  stepSimulation,
} from '@dsa-arena/shared';
import type {
  PlayerId,
  PlayerInput,
  PuzzleDefinition,
  SanitizedOnlineMatchSnapshot,
} from '@dsa-arena/shared';
import { createMatchStore, matchStore } from '../bridge/matchStore';
import {
  getActiveRaceMode,
  getActiveRaceRenderSnapshot,
  getActiveRaceUiSnapshot,
  setActiveRaceMode,
  stepActiveRaceFrame,
} from '../bridge/raceSessionSource';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import { RacePrepScreen } from '../lobby/RacePrepScreen';
import { createDefaultMatchConfig, selectGameMode } from '../lobby/matchConfig';
import type { CharacterAppearance } from '../profile';
import { progressionStore } from '../progression';
import { computeFollowCameraTargets } from '../scene/FollowCamera';
import { resolvePlayerAvatarAppearance } from '../scene/PlayerAvatar';
import { FloatingPuzzlePanel } from '../ui/FloatingPuzzlePanel';
import { RaceHUD } from '../ui/RaceHUD';
import { VictoryOverlay } from '../ui/VictoryOverlay';
import {
  INITIAL_ONLINE_MATCH_STATE,
  createOnlineMatchBridge,
} from './onlineMatchBridge';
import type { OnlineMatchSocketLike } from './onlineMatchBridge';
import {
  REMOTE_INTERPOLATION_BUFFER_MS,
  createOnlineRaceRuntime,
  onlineRaceRuntime,
} from './onlineRaceRuntime';
import {
  createEmptyOnlineProgressionState,
  onlineStore,
} from './onlineStore';
import type { OnlineStore } from './onlineStore';
import type {
  OnlineMatchParticipantInfo,
  OnlineRoomSnapshot,
  OnlineState,
} from './onlineTypes';

const TEST_PUZZLE_POOL: readonly PuzzleDefinition[] = OFFLINE_AI_PUZZLES;

function makeParticipants(): {
  readonly player1: OnlineMatchParticipantInfo;
  readonly player2: OnlineMatchParticipantInfo;
} {
  const p1Appearance: CharacterAppearance = {
    primaryColor: '#2563eb',
    accentColor: '#67e8f9',
    visorColor: '#38bdf8',
    accessory: 'fin',
  };
  const p2Appearance: CharacterAppearance = {
    primaryColor: '#f97316',
    accentColor: '#fde047',
    visorColor: '#facc15',
    accessory: 'jetpack',
  };
  return {
    player1: {
      userId: 'user-host',
      username: 'HostAce',
      friendCode: 'DSA-HOST01',
      level: 4,
      slot: 'player1',
      appearance: p1Appearance,
    },
    player2: {
      userId: 'user-guest',
      username: 'GuestBlaze',
      friendCode: 'DSA-GUES02',
      level: 3,
      slot: 'player2',
      appearance: p2Appearance,
    },
  };
}

function makeRoomSnapshot(status: 'OPEN' | 'READY' = 'READY'): OnlineRoomSnapshot {
  const participants = makeParticipants();
  return {
    roomId: 'room-1',
    roomCode: 'ARENA9',
    hostUserId: participants.player1.userId,
    difficulty: 'medium',
    status,
    capacity: 2,
    participants: [
      {
        userId: participants.player1.userId,
        username: participants.player1.username,
        friendCode: participants.player1.friendCode,
        level: participants.player1.level,
        appearance: participants.player1.appearance,
        slot: participants.player1.slot,
        isHost: true,
        isReady: true,
      },
      {
        userId: participants.player2.userId,
        username: participants.player2.username,
        friendCode: participants.player2.friendCode,
        level: participants.player2.level,
        appearance: participants.player2.appearance,
        slot: participants.player2.slot,
        isHost: false,
        isReady: status === 'READY',
      },
    ],
    slots: {
      player1: {
        userId: participants.player1.userId,
        username: participants.player1.username,
        friendCode: participants.player1.friendCode,
        level: participants.player1.level,
        appearance: participants.player1.appearance,
        slot: participants.player1.slot,
        isHost: true,
        isReady: true,
      },
      player2: {
        userId: participants.player2.userId,
        username: participants.player2.username,
        friendCode: participants.player2.friendCode,
        level: participants.player2.level,
        appearance: participants.player2.appearance,
        slot: participants.player2.slot,
        isHost: false,
        isReady: status === 'READY',
      },
    },
  };
}

function makeMockOnlineStore(initialState: OnlineState): {
  store: OnlineStore;
  emit: (nextState: OnlineState) => void;
  sendInputSpy: ReturnType<typeof vi.fn>;
  submitAnswerSpy: ReturnType<typeof vi.fn>;
  startMatchSpy: ReturnType<typeof vi.fn>;
  requestRematchSpy: ReturnType<typeof vi.fn>;
  respondRematchSpy: ReturnType<typeof vi.fn>;
} {
  let state = initialState;
  const listeners = new Set<(s: OnlineState) => void>();
  const sendInputSpy = vi.fn(async () => true);
  const submitAnswerSpy = vi.fn(async () => ({
    ok: true as const,
    queued: true as const,
    checkpointIndex: 0,
  }));
  const startMatchSpy = vi.fn(async () => ({
    ok: true as const,
    match: {
      matchId: 'match-1',
      roomId: 'room-1',
      phase: 'COUNTDOWN' as const,
      countdownMs: 3000,
      startAtServerMs: 5000,
      trackSeed: 4242,
    },
  }));
  const requestRematchSpy = vi.fn(async () => ({
    ok: false as const,
    error: { code: 'NOT_CONNECTED', message: 'Not connected' },
  }));
  const respondRematchSpy = vi.fn(async () => ({
    ok: false as const,
    error: { code: 'NOT_CONNECTED', message: 'Not connected' },
  }));

  const store: OnlineStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    bootstrapSession: async () => undefined,
    refreshProgression: async () => undefined,
    refreshFriends: async () => undefined,
    syncProfile: async () => undefined,
    sendFriendRequest: async () => ({ ok: true, message: '' }),
    respondFriendRequest: async () => ({ ok: true, message: '' }),
    createRoom: async () => null,
    joinRoomByCode: async () => null,
    inviteFriendToRoom: async () => true,
    respondRoomInvite: async () => null,
    setReady: async () => undefined,
    setRoomDifficulty: async () => undefined,
    leaveRoom: async () => undefined,
    startMatch: startMatchSpy,
    requestRematch: requestRematchSpy,
    respondRematch: respondRematchSpy,
    sendMatchInput: sendInputSpy,
    submitMatchAnswer: submitAnswerSpy,
    clearActiveMatch: () => undefined,
    clearFeedback: () => undefined,
    disconnect: () => undefined,
  };

  return {
    store,
    emit(nextState: OnlineState) {
      state = nextState;
      for (const listener of listeners) {
        listener(state);
      }
    },
    sendInputSpy,
    submitAnswerSpy,
    startMatchSpy,
    requestRematchSpy,
    respondRematchSpy,
  };
}

function buildOnlineState(options: {
  readonly localPlayerId?: PlayerId;
  readonly phase?: 'IDLE' | 'COUNTDOWN' | 'RACING' | 'FINISHED';
  readonly countdownRemainingMs?: number;
  readonly pendingAnswerCheckpointIndex?: number | null;
  readonly snapshot: SanitizedOnlineMatchSnapshot;
  readonly errorMessage?: string | null;
}): OnlineState {
  const participants = makeParticipants();
  const localPlayerId = options.localPlayerId ?? 'player1';
  const phase = options.phase ?? 'RACING';
  const snap = options.snapshot;

  return {
    status: 'CONNECTED',
    user: {
      userId: participants[localPlayerId].userId,
      username: participants[localPlayerId].username,
      friendCode: participants[localPlayerId].friendCode,
      level: participants[localPlayerId].level,
      totalXp: 0,
      appearance: participants[localPlayerId].appearance,
    },
    progression: createEmptyOnlineProgressionState(),
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    roomInvitations: [],
    activeRoom: makeRoomSnapshot('READY'),
    activeMatch: {
      ...INITIAL_ONLINE_MATCH_STATE,
      phase,
      matchId: snap.matchId,
      roomId: 'room-1',
      difficulty: snap.difficulty,
      courseProfile: snap.courseProfile,
      trackSeed: snap.trackSeed,
      countdownMs: 3000,
      countdownRemainingMs: options.countdownRemainingMs ?? 0,
      serverTimeMs: 10_000,
      startAtServerMs: 7_000,
      localPlayerId,
      players: participants,
      latestSnapshot: snap,
      finishedResult:
        phase === 'FINISHED'
          ? {
              matchId: snap.matchId,
              roomId: 'room-1',
              serverTimeMs: 15_000,
              elapsedSeconds: snap.elapsedSeconds,
              finishReason: snap.finishReason,
              winnerId: snap.winnerId,
              localPlayerId,
              players: participants,
              snapshot: snap,
            }
          : null,
      rematch: null,
      pendingAnswerCheckpointIndex: options.pendingAnswerCheckpointIndex ?? null,
      error: options.errorMessage
        ? { code: 'TEST_ERR', message: options.errorMessage }
        : null,
    },
    error: null,
    notice: null,
  };
}

describe('M4.7.4B Live Online 3D Race Integration', () => {
  afterEach(() => {
    setActiveRaceMode('OFFLINE');
    onlineRaceRuntime.resetRuntime();
    onlineStore.clearActiveMatch();
    vi.restoreAllMocks();
  });

  it('shows host-only START ONLINE RACE when room is READY and guest waiting prompt for non-host', () => {
    const friendsCfg = selectGameMode(createDefaultMatchConfig(), 'FRIENDS_RACE', {
      allowFriendsRace: true,
    });
    const room = makeRoomSnapshot('READY');
    const participants = makeParticipants();

    const baseState = onlineStore.getState();
    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseState,
      status: 'CONNECTED',
      user: {
        userId: participants.player1.userId,
        username: participants.player1.username,
        friendCode: participants.player1.friendCode,
        level: participants.player1.level,
        totalXp: 0,
        appearance: participants.player1.appearance,
      },
      activeRoom: room,
    });

    const hostHtml = renderToStaticMarkup(
      <RacePrepScreen
        config={friendsCfg}
        playerName={participants.player1.username}
        onConfirmRace={() => undefined}
        onBackToModeSelect={() => undefined}
        onBackToLobby={() => undefined}
      />,
    );
    expect(hostHtml).toContain('START ONLINE RACE');
    expect(hostHtml).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="prep-confirm-race-btn"/);

    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseState,
      status: 'CONNECTED',
      user: {
        userId: participants.player2.userId,
        username: participants.player2.username,
        friendCode: participants.player2.friendCode,
        level: participants.player2.level,
        totalXp: 0,
        appearance: participants.player2.appearance,
      },
      activeRoom: room,
    });

    const guestHtml = renderToStaticMarkup(
      <RacePrepScreen
        config={friendsCfg}
        playerName={participants.player2.username}
        onConfirmRace={() => undefined}
        onBackToModeSelect={() => undefined}
        onBackToLobby={() => undefined}
      />,
    );
    expect(guestHtml).toContain('WAITING FOR HOST TO START');
    expect(guestHtml).toContain('disabled=""');
  });

  it('reconstructs deterministic track geometry, interpolates remote snapshots cleanly at 60ms, and drops stale ticks', () => {
    let nowMs = 1000;
    const engine0 = createInitialMatchState({
      seed: 9191,
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      courseProfile: 'full',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    const engine1 = stepSimulation(
      engine0,
      {
        player1: { forward: true, slide: false, left: false, right: false },
        player2: { forward: true, slide: false, left: false, right: true },
      },
      0.2,
    );
    const engine2 = stepSimulation(
      engine1,
      {
        player1: { forward: true, slide: false, left: false, right: false },
        player2: { forward: true, slide: false, left: false, right: true },
      },
      0.2,
    );

    const snap1 = serializeOnlineMatchSnapshot(engine1, {
      matchId: 'match-interp',
      tick: 10,
      phase: 'RACING',
      viewerPlayerId: 'player1',
    });
    const snap2 = serializeOnlineMatchSnapshot(engine2, {
      matchId: 'match-interp',
      tick: 14,
      phase: 'RACING',
      viewerPlayerId: 'player1',
    });

    const mock = makeMockOnlineStore(
      buildOnlineState({
        localPlayerId: 'player1',
        snapshot: snap1,
      }),
    );
    const runtime = createOnlineRaceRuntime(mock.store, () => nowMs);

    const expectedTrack = createTrackConfig({
      checkpointCount: DEFAULT_CHECKPOINT_COUNT,
      seed: 9191,
      courseProfile: 'full',
      difficulty: 'medium',
    });
    expect(runtime.getRenderSnapshot().track.startZ).toBe(expectedTrack.startZ);
    expect(runtime.getRenderSnapshot().track.finishZ).toBe(expectedTrack.finishZ);
    expect(runtime.getRenderSnapshot().track.obstacles.length).toBe(
      expectedTrack.obstacles.length,
    );

    // Emit second snapshot 100ms later
    nowMs = 1100;
    mock.emit(
      buildOnlineState({
        localPlayerId: 'player1',
        snapshot: snap2,
      }),
    );

    // Evaluate at nowMs = 1110 -> remote renderTime = 1110 - 60 = 1050 (midpoint between 1000 & 1100)
    const midRender = runtime.stepFrame(1000 + REMOTE_INTERPOLATION_BUFFER_MS + 50);
    const zA = snap1.players.player2.position.z;
    const zB = snap2.players.player2.position.z;
    expect(midRender.players.player2.position.z).toBeCloseTo((zA + zB) * 0.5, 4);

    // Stale tick (tick 12 < 14) must be ignored cleanly
    const staleSnap = { ...snap1, tick: 12 };
    nowMs = 1150;
    mock.emit(
      buildOnlineState({
        localPlayerId: 'player1',
        snapshot: staleSnap,
      }),
    );
    expect(runtime.stepFrame(1300).players.player2.position.z).toBeCloseTo(zB, 4);
  });

  it('keeps local camera independent per assigned slot and resolves distinct player appearances without leakage', () => {
    const engine0 = createInitialMatchState({
      seed: 777,
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      courseProfile: 'compact',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    const engine1 = stepSimulation(
      engine0,
      {
        player1: { forward: true, slide: false, left: false, right: false },
        player2: { forward: false, slide: false, left: false, right: false },
      },
      1.0,
    );

    const p2Snap = serializeOnlineMatchSnapshot(engine1, {
      matchId: 'match-cam',
      tick: 20,
      phase: 'RACING',
      viewerPlayerId: 'player2',
    });

    const mock = makeMockOnlineStore(
      buildOnlineState({
        localPlayerId: 'player2',
        snapshot: p2Snap,
      }),
    );
    const runtime = createOnlineRaceRuntime(mock.store, () => 2000);
    const render = runtime.getRenderSnapshot();

    expect(render.localPlayerId).toBe('player2');
    const cameraTargets = computeFollowCameraTargets(render);
    expect(cameraTargets.localPlayerId).toBe('player2');
    expect(cameraTargets.opponentId).toBe('player1');
    // Camera follows P2's position, not P1's forward sprint position
    expect(cameraTargets.cameraPosition.z).toBeGreaterThan(
      render.players.player2.position.z,
    );

    // Appearances remain isolated per slot
    const participants = makeParticipants();
    const p1Resolved = resolvePlayerAvatarAppearance(
      'player1',
      'player2',
      participants.player2.appearance,
      render.playerAppearances,
    );
    const p2Resolved = resolvePlayerAvatarAppearance(
      'player2',
      'player2',
      participants.player2.appearance,
      render.playerAppearances,
    );
    expect(p1Resolved?.primaryColor).toBe('#2563eb');
    expect(p2Resolved?.primaryColor).toBe('#f97316');
  });

  it('routes WASD+Space only during RACING, ignores arrows, and scopes puzzle submissions strictly to local player', async () => {
    let engine = createInitialMatchState({
      seed: 123,
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      courseProfile: 'compact',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    // Advance player1 to checkpoint 1 so AT_CHECKPOINT with activePuzzle
    for (let i = 0; i < 150; i += 1) {
      engine = stepSimulation(
        engine,
        {
          player1: { forward: true, slide: false, left: false, right: false, jump: true },
          player2: { forward: false, slide: false, left: false, right: false },
        },
        0.1,
      );
      if (engine.players.player1.status === 'AT_CHECKPOINT') break;
    }
    expect(engine.players.player1.status).toBe('AT_CHECKPOINT');

    const countdownSnap = serializeOnlineMatchSnapshot(engine, {
      matchId: 'match-input',
      tick: 30,
      phase: 'COUNTDOWN',
      viewerPlayerId: 'player1',
    });
    const mock = makeMockOnlineStore(
      buildOnlineState({
        localPlayerId: 'player1',
        phase: 'COUNTDOWN',
        countdownRemainingMs: 2200,
        snapshot: countdownSnap,
      }),
    );

    const runtime = createOnlineRaceRuntime(mock.store, () => 3000);
    const listeners = new Map<string, Set<(e: any) => void>>();
    const fakeTarget = {
      addEventListener(type: string, fn: (e: any) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: any) => void) {
        listeners.get(type)?.delete(fn);
      },
    };
    const fire = (type: string, ev: any) => {
      for (const fn of listeners.get(type) ?? []) {
        fn(ev);
      }
    };

    const detach = runtime.attachKeyboardListeners(fakeTarget, () => 3000);

    // Input must NOT dispatch during COUNTDOWN
    fire('keydown', { key: 'w', code: 'KeyW', repeat: false });
    expect(mock.sendInputSpy).not.toHaveBeenCalled();

    // Switch to RACING
    const racingSnap = serializeOnlineMatchSnapshot(engine, {
      matchId: 'match-input',
      tick: 31,
      phase: 'RACING',
      viewerPlayerId: 'player1',
    });
    mock.emit(
      buildOnlineState({
        localPlayerId: 'player1',
        phase: 'RACING',
        snapshot: racingSnap,
      }),
    );

    // Arrow keys must NOT drive local player in Online mode
    fire('keydown', { key: 'ArrowUp', code: 'ArrowUp', repeat: false });
    expect(mock.sendInputSpy).not.toHaveBeenCalled();

    // WASD + Space dispatches to server
    fire('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault: vi.fn() });
    expect(mock.sendInputSpy).toHaveBeenCalled();
    const sentInput = mock.sendInputSpy.mock.calls[0]?.[0] as PlayerInput;
    expect(sentInput.forward).toBe(true);
    expect(sentInput.jump).toBe(true);

    // Viewer scoping: local P1 sees activePuzzle, opponent P2 stays null
    const ui = runtime.getUiSnapshot();
    expect(ui.players.player1.activePuzzle).not.toBeNull();
    expect(ui.players.player2.activePuzzle).toBeNull();

    // Answer submits scoped to P1 checkpoint index
    await runtime.submitAnswer(2);
    expect(mock.submitAnswerSpy).toHaveBeenCalledWith(2, 0);

    detach();
  });

  it('renders server-owned HUD, puzzle panel, and victory screen without offline progression mutation or Play Again', () => {
    const engine = createInitialMatchState({
      seed: 555,
      adaptiveDifficulty: { explicitDifficulty: 'hard' },
      courseProfile: 'compact',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    const finishedEngine = {
      ...engine,
      status: 'FINISHED' as const,
      finishReason: 'RACE_FINISH' as const,
      winnerId: 'player2' as const,
      elapsedSeconds: 42.5,
      players: {
        ...engine.players,
        player2: {
          ...engine.players.player2,
          status: 'FINISHED' as const,
          finishTimeSeconds: 42.5,
        },
      },
    };
    const finishedSnap = serializeOnlineMatchSnapshot(finishedEngine, {
      matchId: 'match-ui-finish',
      tick: 90,
      phase: 'FINISHED',
      viewerPlayerId: 'player2',
      includePostMatchDisclosures: true,
    });

    const onlineUiState = buildOnlineState({
      localPlayerId: 'player2',
      phase: 'FINISHED',
      snapshot: finishedSnap,
    });
    vi.spyOn(onlineStore, 'getState').mockReturnValue(onlineUiState);
    onlineRaceRuntime.syncFromOnlineState(onlineUiState, 5000);
    setActiveRaceMode('ONLINE');

    const beforeXp = progressionStore.getSnapshot().state.totalXp;
    const hudHtml = renderToStaticMarkup(<RaceHUD onReturnToLobby={() => undefined} />);
    expect(hudHtml).toContain('Online 1v1');
    expect(hudHtml).not.toContain('data-testid="hud-reset-btn"');

    const victoryHtml = renderToStaticMarkup(
      <VictoryOverlay onReturnToLobby={() => undefined} />,
    );
    expect(victoryHtml).toContain('GuestBlaze Wins!');
    expect(victoryHtml).toContain('data-testid="victory-outcome"');
    expect(victoryHtml).toContain('WIN');
    expect(victoryHtml).not.toContain('data-testid="victory-xp-breakdown"');
    expect(victoryHtml).not.toContain('Play Again');
    expect(victoryHtml).toContain('REMATCH');
    expect(victoryHtml).toContain('data-testid="victory-lobby-btn"');
    expect(progressionStore.getSnapshot().state.totalXp).toBe(beforeXp);

    // Offline AI Mode stays isolated when active mode returns to OFFLINE
    matchStore.initialize({
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: TEST_PUZZLE_POOL,
    });
    setActiveRaceMode('OFFLINE');
    expect(getActiveRaceMode()).toBe('OFFLINE');
    expect(getActiveRaceUiSnapshot().player2Mode).toBe('AUTO_RIVAL');
    expect(getActiveRaceRenderSnapshot().player2Mode).toBe('AUTO_RIVAL');
    stepActiveRaceFrame(0.05);
    expect(getActiveRaceRenderSnapshot().elapsedSeconds).toBeGreaterThan(0);

    // Keep FloatingPuzzlePanel covered when online activePuzzle is gated during COUNTDOWN
    setActiveRaceMode('ONLINE');
    const countdownSnap = serializeOnlineMatchSnapshot(engine, {
      matchId: 'match-ui-puzzle',
      tick: 2,
      phase: 'COUNTDOWN',
      viewerPlayerId: 'player1',
    });
    const countdownOnline = buildOnlineState({
      localPlayerId: 'player1',
      phase: 'COUNTDOWN',
      countdownRemainingMs: 2500,
      snapshot: countdownSnap,
    });
    vi.spyOn(onlineStore, 'getState').mockReturnValue(countdownOnline);
    onlineRaceRuntime.syncFromOnlineState(countdownOnline, 5000);
    const countdownHudHtml = renderToStaticMarkup(<RaceHUD onReturnToLobby={() => undefined} />);
    expect(countdownHudHtml).toContain('data-testid="race-countdown-overlay"');
    expect(countdownHudHtml).toContain('>3<');
    expect(countdownHudHtml).toContain('STARTING IN 3...');
    const puzzleHtml = renderToStaticMarkup(<FloatingPuzzlePanel />);
    expect(puzzleHtml).not.toContain('data-testid="puzzle-panel-player1"');
    expect(puzzleHtml).not.toContain('data-testid="puzzle-panel-player2"');
  });

  it('handles transient disconnect countdown, opponent grace indicator, recovery, and disconnect forfeit UI', () => {
    const engine = createInitialMatchState({
      seed: 808,
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      courseProfile: 'compact',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    const racingSnap = serializeOnlineMatchSnapshot(engine, {
      matchId: 'match-reconn-ui',
      tick: 12,
      phase: 'RACING',
      viewerPlayerId: 'player1',
    });

    // 1. Bridge preserves match state on transient disconnect and counts down 30s grace window
    const bridge = createOnlineMatchBridge();
    let attachedHandlers: Map<string, Set<(p: any) => void>> = new Map();
    const fakeSock: OnlineMatchSocketLike = {
      connected: true,
      emit: () => undefined,
      on(ev, fn) {
        if (!attachedHandlers.has(ev)) attachedHandlers.set(ev, new Set());
        attachedHandlers.get(ev)!.add(fn);
      },
      off(ev, fn) {
        attachedHandlers.get(ev)?.delete(fn);
      },
    };
    bridge.attachSocket(fakeSock);

    for (const fn of attachedHandlers.get('match:init') ?? []) {
      fn({
        matchId: 'match-reconn-ui',
        roomId: 'room-1',
        difficulty: 'medium',
        courseProfile: 'compact',
        trackSeed: 808,
        countdownMs: 0,
        serverTimeMs: 1000,
        startAtServerMs: 1000,
        localPlayerId: 'player1',
        players: makeParticipants(),
        snapshot: racingSnap,
      });
    }

    bridge.handleTransientDisconnect(10_000, 30_000);
    expect(bridge.getState().phase).toBe('RACING');
    expect(bridge.getState().reconnecting).toBe(true);
    expect(bridge.updateReconnectCountdown(25_000)).toBe(false);
    expect(bridge.getState().localGraceRemainingMs).toBe(15_000);

    // 2. RaceHUD renders RECONNECTING countdown banner when local player is reconnecting
    const reconnectingState = buildOnlineState({
      localPlayerId: 'player1',
      phase: 'RACING',
      snapshot: racingSnap,
    });
    const hudReconnState: OnlineState = {
      ...reconnectingState,
      status: 'DISCONNECTED',
      activeMatch: {
        ...reconnectingState.activeMatch,
        reconnecting: true,
        localReconnectDeadlineMs: 40_000,
        localGraceRemainingMs: 15_000,
      },
    };
    vi.spyOn(onlineStore, 'getState').mockReturnValue(hudReconnState);
    onlineRaceRuntime.syncFromOnlineState(hudReconnState, 5000);
    setActiveRaceMode('ONLINE');

    const reconnHudHtml = renderToStaticMarkup(<RaceHUD onReturnToLobby={() => undefined} />);
    expect(reconnHudHtml).toContain('data-testid="hud-reconnecting-badge"');
    expect(reconnHudHtml).toContain('RECONNECTING... (15s)');

    // 3. RaceHUD renders Opponent Disconnected grace countdown when opponent drops
    const oppDiscState: OnlineState = {
      ...reconnectingState,
      activeMatch: {
        ...reconnectingState.activeMatch,
        connections: {
          player1: {
            connected: true,
            disconnectedAtMs: null,
            reconnectDeadlineMs: null,
            graceRemainingMs: 0,
          },
          player2: {
            connected: false,
            disconnectedAtMs: 2000,
            reconnectDeadlineMs: 32_000,
            graceRemainingMs: 18_200,
          },
        },
      },
    };
    vi.spyOn(onlineStore, 'getState').mockReturnValue(oppDiscState);
    onlineRaceRuntime.syncFromOnlineState(oppDiscState, 5100);
    const oppHudHtml = renderToStaticMarkup(<RaceHUD onReturnToLobby={() => undefined} />);
    expect(oppHudHtml).toContain('data-testid="hud-opponent-disconnected"');
    expect(oppHudHtml).toContain('19s GRACE');

    // 4. Expired grace countdown transitions to RECONNECT_EXPIRED cleanly
    expect(bridge.updateReconnectCountdown(40_500)).toBe(true);
    expect(bridge.getState().phase).toBe('IDLE');
    expect(bridge.getState().error?.code).toBe('RECONNECT_EXPIRED');

    // 5. VictoryOverlay renders DISCONNECT_FORFEIT win cleanly
    const forfeitEngine = {
      ...engine,
      status: 'FINISHED' as const,
      finishReason: 'DISCONNECT_FORFEIT' as const,
      winnerId: 'player1' as const,
    };
    const forfeitSnap = serializeOnlineMatchSnapshot(forfeitEngine, {
      matchId: 'match-forfeit-ui',
      tick: 50,
      phase: 'FINISHED',
      viewerPlayerId: 'player1',
      includePostMatchDisclosures: true,
    });
    const forfeitOnline = buildOnlineState({
      localPlayerId: 'player1',
      phase: 'FINISHED',
      snapshot: forfeitSnap,
    });
    vi.spyOn(onlineStore, 'getState').mockReturnValue(forfeitOnline);
    onlineRaceRuntime.syncFromOnlineState(forfeitOnline, 6000);
    const forfeitHtml = renderToStaticMarkup(
      <VictoryOverlay onReturnToLobby={() => undefined} />,
    );
    expect(forfeitHtml).toContain('HostAce Wins by Forfeit!');
    expect(forfeitHtml).toContain('DISCONNECT FORFEIT');
    expect(forfeitHtml).not.toContain('data-testid="victory-rematch-btn"');
  });

  it('renders online rematch voting, decline, expiration, stale-event isolation, and reset cleanly', () => {
    const engine = createInitialMatchState({
      seed: 909,
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      courseProfile: 'compact',
      player2Mode: 'ONLINE_HUMAN',
      puzzlePool: TEST_PUZZLE_POOL,
    });
    const finishedEngine = {
      ...engine,
      status: 'FINISHED' as const,
      finishReason: 'RACE_FINISH' as const,
      winnerId: 'player1' as const,
      elapsedSeconds: 31.2,
    };
    const finSnap = serializeOnlineMatchSnapshot(finishedEngine, {
      matchId: 'match-rem-ui',
      tick: 70,
      phase: 'FINISHED',
      viewerPlayerId: 'player1',
      includePostMatchDisclosures: true,
    });

    // 1. Bridge handles match:rematch_state, ignores stale matchId, and clears rematch on new match:init
    const bridge = createOnlineMatchBridge();
    const handlers = new Map<string, Set<(p: any) => void>>();
    const fakeSock: OnlineMatchSocketLike = {
      connected: true,
      emit: () => undefined,
      on(ev, fn) {
        if (!handlers.has(ev)) handlers.set(ev, new Set());
        handlers.get(ev)!.add(fn);
      },
      off(ev, fn) {
        handlers.get(ev)?.delete(fn);
      },
    };
    bridge.attachSocket(fakeSock);
    for (const fn of handlers.get('match:init') ?? []) {
      fn({
        matchId: 'match-rem-ui',
        roomId: 'room-1',
        difficulty: 'medium',
        courseProfile: 'compact',
        trackSeed: 909,
        countdownMs: 0,
        serverTimeMs: 1000,
        startAtServerMs: 1000,
        localPlayerId: 'player1',
        players: makeParticipants(),
        snapshot: finSnap,
      });
    }
    for (const fn of handlers.get('match:finished') ?? []) {
      fn({
        matchId: 'match-rem-ui',
        roomId: 'room-1',
        serverTimeMs: 2000,
        elapsedSeconds: 31.2,
        finishReason: 'RACE_FINISH',
        winnerId: 'player1',
        localPlayerId: 'player1',
        players: makeParticipants(),
        snapshot: finSnap,
      });
    }

    // Stale rematch payload from old match ID must be ignored
    for (const fn of handlers.get('match:rematch_state') ?? []) {
      fn({
        matchId: 'match-stale-old',
        roomId: 'room-1',
        status: 'REQUESTED',
        requestedBy: 'player2',
        declinedBy: null,
        votes: { player1: 'PENDING', player2: 'ACCEPTED' },
        expiresAtMs: 32_000,
        remainingMs: 30_000,
        serverTimeMs: 2000,
      });
    }
    expect(bridge.getState().rematch).toBeNull();

    // Valid rematch payload updates bridge state
    for (const fn of handlers.get('match:rematch_state') ?? []) {
      fn({
        matchId: 'match-rem-ui',
        roomId: 'room-1',
        status: 'REQUESTED',
        requestedBy: 'player2',
        declinedBy: null,
        votes: { player1: 'PENDING', player2: 'ACCEPTED' },
        expiresAtMs: 32_000,
        remainingMs: 30_000,
        serverTimeMs: 2000,
      });
    }
    expect(bridge.getState().rematch?.requestedBy).toBe('player2');

    // New match:init clears rematch state cleanly
    const freshStartSnap = serializeOnlineMatchSnapshot(engine, {
      matchId: 'match-rem-fresh',
      tick: 0,
      phase: 'COUNTDOWN',
      viewerPlayerId: 'player1',
    });
    for (const fn of handlers.get('match:init') ?? []) {
      fn({
        matchId: 'match-rem-fresh',
        roomId: 'room-1',
        difficulty: 'medium',
        courseProfile: 'compact',
        trackSeed: 910,
        countdownMs: 3000,
        serverTimeMs: 5000,
        startAtServerMs: 8000,
        localPlayerId: 'player1',
        players: makeParticipants(),
        snapshot: freshStartSnap,
      });
    }
    expect(bridge.getState().rematch).toBeNull();
    expect(bridge.getState().phase).toBe('COUNTDOWN');

    // 2. VictoryOverlay renders incoming rematch prompt (Accept & Decline), waiting, declined & expired states
    const baseFinished = buildOnlineState({
      localPlayerId: 'player1',
      phase: 'FINISHED',
      snapshot: finSnap,
    });
    setActiveRaceMode('ONLINE');
    onlineRaceRuntime.syncFromOnlineState(baseFinished, 7000);

    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseFinished,
      activeMatch: {
        ...baseFinished.activeMatch,
        rematch: {
          matchId: 'match-rem-ui',
          roomId: 'room-1',
          status: 'REQUESTED',
          requestedBy: 'player1',
          declinedBy: null,
          votes: { player1: 'ACCEPTED', player2: 'PENDING' },
          expiresAtMs: 35_000,
          remainingMs: 28_000,
          serverTimeMs: 7000,
        },
      },
    });
    const waitingHtml = renderToStaticMarkup(<VictoryOverlay onReturnToLobby={() => undefined} />);
    expect(waitingHtml).toContain('REMATCH REQUESTED · WAITING FOR OPPONENT...');
    expect(waitingHtml).toContain('WAITING FOR OPPONENT...');

    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseFinished,
      activeMatch: {
        ...baseFinished.activeMatch,
        rematch: {
          matchId: 'match-rem-ui',
          roomId: 'room-1',
          status: 'REQUESTED',
          requestedBy: 'player2',
          declinedBy: null,
          votes: { player1: 'PENDING', player2: 'ACCEPTED' },
          expiresAtMs: 35_000,
          remainingMs: 28_000,
          serverTimeMs: 7000,
        },
      },
    });
    const incomingHtml = renderToStaticMarkup(<VictoryOverlay onReturnToLobby={() => undefined} />);
    expect(incomingHtml).toContain('data-testid="victory-rematch-accept-btn"');
    expect(incomingHtml).toContain('data-testid="victory-rematch-decline-btn"');

    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseFinished,
      activeMatch: {
        ...baseFinished.activeMatch,
        rematch: {
          matchId: 'match-rem-ui',
          roomId: 'room-1',
          status: 'DECLINED',
          requestedBy: 'player1',
          declinedBy: 'player2',
          votes: { player1: 'ACCEPTED', player2: 'DECLINED' },
          expiresAtMs: null,
          remainingMs: 0,
          serverTimeMs: 9000,
          reason: 'PLAYER_DECLINED',
        },
      },
    });
    const declinedHtml = renderToStaticMarkup(<VictoryOverlay onReturnToLobby={() => undefined} />);
    expect(declinedHtml).toContain('REMATCH DECLINED BY OPPONENT');
    expect(declinedHtml).toContain('HostAce Wins!');

    vi.spyOn(onlineStore, 'getState').mockReturnValue({
      ...baseFinished,
      activeMatch: {
        ...baseFinished.activeMatch,
        rematch: {
          matchId: 'match-rem-ui',
          roomId: 'room-1',
          status: 'EXPIRED',
          requestedBy: 'player1',
          declinedBy: null,
          votes: { player1: 'ACCEPTED', player2: 'PENDING' },
          expiresAtMs: null,
          remainingMs: 0,
          serverTimeMs: 40_000,
          reason: 'REMATCH_TIMED_OUT',
        },
      },
    });
    const expiredHtml = renderToStaticMarkup(<VictoryOverlay onReturnToLobby={() => undefined} />);
    expect(expiredHtml).toContain('REMATCH EXPIRED (TIMED OUT)');
  });

  it('runs 3-2-1-GO synchronized AI Mode countdown before advancing simulation physics', () => {
    const timedAi = createMatchStore({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: TEST_PUZZLE_POOL,
      countdownSeconds: 3,
      seed: 101,
    });

    expect(timedAi.getUiSnapshot().countdownRemainingSeconds).toBe(3);
    // Simulation stays paused at Z=0 during 3..2..1 countdown ticks
    for (let i = 0; i < 20; i += 1) {
      timedAi.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false },
      });
    }
    expect(Math.ceil(timedAi.getUiSnapshot().countdownRemainingSeconds)).toBe(2);
    expect(timedAi.getRenderSnapshot().elapsedSeconds).toBe(0);
    expect(timedAi.getRenderSnapshot().players.player1.position.z).toBe(0);

    // Finish remaining countdown to hit GO!
    for (let i = 0; i < 45; i += 1) {
      timedAi.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false },
      });
    }
    expect(timedAi.getUiSnapshot().countdownRemainingSeconds).toBe(0);
    expect(timedAi.getRenderSnapshot().elapsedSeconds).toBeGreaterThan(0);
    expect(timedAi.getRenderSnapshot().players.player1.position.z).toBeLessThan(0);
  });
});
