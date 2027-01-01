import crypto from 'node:crypto';
import {
  IDLE_INPUT,
  applyPlayerAnswerSubmission,
  containsPrivateMatchSecrets,
  generateFreshSeed,
  stepSimulation,
} from '@dsa-arena/shared';
import type {
  CourseProfile,
  Difficulty,
  MatchFinishReason,
  MatchQuestionOutcome,
  MatchState,
  OnlinePlayerConnectionState,
  PlayerId,
  PlayerInput,
  SanitizedOnlineMatchSnapshot,
  TickAnswerSubmissions,
} from '@dsa-arena/shared';
import type { AppearanceSubdoc } from '../models/User';
import {
  createServerOnlineMatch,
  serializeSafeViewerSnapshot,
} from '../puzzles/onlinePuzzleService';
import type { RoomParticipant, RoomSnapshot } from '../rooms/RoomManager';
import { AppError } from '../security/errors';
import type {
  AuthoritativeOnlineMatchInput,
  AuthoritativeParticipantSummary,
  ParticipantMatchProgressionResult,
  RecordOnlineMatchResult,
} from '../services/progressionService';

export const ONLINE_SIMULATION_HZ = 30;
export const ONLINE_SIMULATION_DT_SECONDS = 1 / ONLINE_SIMULATION_HZ;
export const ONLINE_SIMULATION_TICK_MS = 1000 / ONLINE_SIMULATION_HZ;
export const ONLINE_SNAPSHOT_HZ = 20;
export const ONLINE_SNAPSHOT_INTERVAL_MS = 1000 / ONLINE_SNAPSHOT_HZ;
export const DEFAULT_MATCH_COUNTDOWN_MS = 3000;
export const DEFAULT_RECONNECT_GRACE_MS = 30_000;
export const DEFAULT_REMATCH_TIMEOUT_MS = 30_000;
export const ONLINE_COURSE_PROFILE: CourseProfile = 'full';

const MAX_INPUTS_PER_SECOND = 90;
const MAX_ANSWER_ATTEMPTS_PER_WINDOW = 15;
const ANSWER_RATE_WINDOW_MS = 5000;
const MAX_CATCHUP_TICKS_PER_PUMP = 10;
const LOOP_POLL_INTERVAL_MS = 15;
const MAX_RECENT_FINISHED_IDS = 256;
const MAX_ROOM_RECENT_PUZZLE_IDS = 25;

export type MatchLifecyclePhase = 'COUNTDOWN' | 'RUNNING' | 'FINISHED';

export interface OnlineMatchParticipantInfo {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly slot: PlayerId;
  readonly appearance: AppearanceSubdoc;
}

export interface MatchInitPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly difficulty: Difficulty;
  readonly courseProfile: CourseProfile;
  readonly trackSeed: number;
  readonly countdownMs: number;
  readonly countdownRemainingMs?: number;
  readonly serverTimeMs: number;
  readonly startAtServerMs: number;
  readonly localPlayerId: PlayerId;
  readonly lastInputSeq?: number;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  };
  readonly snapshot: SanitizedOnlineMatchSnapshot;
}

export interface MatchStatePayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly countdownRemainingMs: number;
  readonly localPlayerId: PlayerId;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly snapshot: SanitizedOnlineMatchSnapshot;
}

export interface MatchFinishedPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly elapsedSeconds: number;
  readonly finishReason: MatchFinishReason | null;
  readonly winnerId: PlayerId | null;
  readonly localPlayerId: PlayerId;
  readonly connections?: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
  readonly players: {
    readonly player1: OnlineMatchParticipantInfo;
    readonly player2: OnlineMatchParticipantInfo;
  };
  readonly snapshot: SanitizedOnlineMatchSnapshot;
  readonly progression?: ParticipantMatchProgressionResult | null;
}

export interface MatchConnectionStatusPayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly serverTimeMs: number;
  readonly graceMs: number;
  readonly connections: Readonly<Record<PlayerId, OnlinePlayerConnectionState>>;
}

export interface ReconnectMatchResult {
  readonly match: MatchInitPayload;
  readonly restored: true;
}

export type OnlineRematchStatus =
  | 'REQUESTED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'CANCELLED';

export type OnlineRematchVote = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface MatchRematchStatePayload {
  readonly matchId: string;
  readonly roomId: string;
  readonly status: OnlineRematchStatus;
  readonly requestedBy: PlayerId;
  readonly declinedBy: PlayerId | null;
  readonly votes: Readonly<Record<PlayerId, OnlineRematchVote>>;
  readonly expiresAtMs: number | null;
  readonly remainingMs: number;
  readonly serverTimeMs: number;
  readonly reason?: string;
  readonly newMatchId?: string | null;
}

export interface RematchActionResult {
  readonly rematch: MatchRematchStatePayload;
  readonly startedMatch: StartMatchResult | null;
}

export interface MatchForfeitInfo {
  readonly matchId: string;
  readonly roomId: string;
  readonly winnerId: PlayerId | null;
  readonly userIds: readonly [string, string];
}

export interface MatchRuntimeEmitter {
  emitMatchInit(userId: string, payload: MatchInitPayload, socketId?: string | null): void;
  emitMatchState(userId: string, payload: MatchStatePayload, socketId?: string | null): void;
  emitMatchFinished(userId: string, payload: MatchFinishedPayload, socketId?: string | null): void;
  emitConnectionStatus?(
    userId: string,
    payload: MatchConnectionStatusPayload,
    socketId?: string | null,
  ): void;
  emitRematchState?(
    userId: string,
    payload: MatchRematchStatePayload,
    socketId?: string | null,
  ): void;
}

export interface OnlineMatchManagerOptions {
  readonly now?: () => number;
  readonly countdownMs?: number;
  readonly reconnectGraceMs?: number;
  readonly rematchTimeoutMs?: number;
  readonly autoScheduleLoops?: boolean;
  readonly trackSeedFactory?: () => number;
  readonly puzzleSeedFactory?: () => number;
  readonly onMatchForfeit?: (info: MatchForfeitInfo) => void;
  readonly onMatchPersist?: (
    input: AuthoritativeOnlineMatchInput,
  ) => Promise<RecordOnlineMatchResult | null>;
  readonly onProgressionUpdated?: (result: RecordOnlineMatchResult) => void;
  readonly onPersistenceError?: (
    err: unknown,
    input: AuthoritativeOnlineMatchInput,
  ) => void;
}

interface SlotRuntimeState {
  readonly identity: OnlineMatchParticipantInfo;
  controllingSocketId: string | null;
  connected: boolean;
  disconnectedAtMs: number | null;
  reconnectDeadlineMs: number | null;
  lastInputSeq: number;
  latestInput: PlayerInput;
  inputTimestampsMs: number[];
  answerTimestampsMs: number[];
}

interface ActiveOnlineMatch {
  readonly matchId: string;
  readonly roomId: string;
  readonly createdAtMs: number;
  readonly countdownMs: number;
  readonly racingStartMs: number;
  readonly puzzleSeed: number;
  phase: MatchLifecyclePhase;
  tick: number;
  nextTickAtMs: number;
  nextSnapshotAtMs: number;
  state: MatchState;
  readonly slots: Record<PlayerId, SlotRuntimeState>;
  pendingAnswers: TickAnswerSubmissions;
  loopTimer: ReturnType<typeof setInterval> | null;
}

interface CompletedRoomMatchMeta {
  readonly roomId: string;
  readonly previousMatchId: string;
  readonly previousTrackSeed: number;
  readonly previousPuzzleSeed: number;
  readonly previousPuzzleIds: readonly string[];
  readonly participants: Readonly<Record<PlayerId, OnlineMatchParticipantInfo>>;
}

interface ActiveRematchSession {
  readonly roomId: string;
  readonly matchId: string;
  readonly requestedBy: PlayerId;
  status: OnlineRematchStatus;
  declinedBy: PlayerId | null;
  reason?: string;
  newMatchId: string | null;
  readonly votes: Record<PlayerId, OnlineRematchVote>;
  readonly participants: Readonly<Record<PlayerId, OnlineMatchParticipantInfo>>;
  readonly expiresAtMs: number;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
}

export interface StartMatchResult {
  readonly matchId: string;
  readonly roomId: string;
  readonly phase: MatchLifecyclePhase;
  readonly countdownMs: number;
  readonly startAtServerMs: number;
  readonly trackSeed: number;
}

export interface SubmitAnswerAckResult {
  readonly queued: true;
  readonly checkpointIndex: number;
}

function toParticipantInfo(participant: RoomParticipant): OnlineMatchParticipantInfo {
  return {
    userId: participant.userId,
    username: participant.username,
    friendCode: participant.friendCode,
    level: participant.level,
    slot: participant.slot,
    appearance: { ...participant.appearance },
  };
}

function normalizePlayerInput(input: PlayerInput): PlayerInput {
  return {
    forward: Boolean(input.forward),
    slide: Boolean(input.slide),
    left: Boolean(input.left),
    right: Boolean(input.right),
    jump: Boolean(input.jump),
  };
}

function assertNoPrivateLeaks(
  payload: unknown,
  options?: { readonly allowPostMatchDisclosures?: boolean },
): void {
  if (containsPrivateMatchSecrets(payload, options)) {
    throw new Error('Security guard blocked outbound match payload containing private secrets.');
  }
}

function generateDistinctPuzzleSeed(
  trackSeed: number,
  seedFactory: () => number,
): number {
  let candidate = seedFactory();
  if (candidate === trackSeed) {
    candidate = ((trackSeed ^ 0x9e3779b9) >>> 0) || 1;
  }
  return candidate;
}

function pruneAndRecordRateWindow(
  timestamps: number[],
  currentNowMs: number,
  windowMs: number,
  limit: number,
): boolean {
  const cutoff = currentNowMs - windowMs;
  while (timestamps.length > 0 && timestamps[0] <= cutoff) {
    timestamps.shift();
  }
  if (timestamps.length >= limit) {
    return false;
  }
  timestamps.push(currentNowMs);
  return true;
}

/**
 * Server-authoritative 1v1 online match runtime manager.
 * Keeps room lifecycle separate from active match simulation, drives fixed 30Hz ticks
 * with 20Hz viewer-scoped snapshots, and cleans up timers on finish or room closure.
 */
export class OnlineMatchManager {
  private readonly matchesById = new Map<string, ActiveOnlineMatch>();
  private readonly matchIdByRoomId = new Map<string, string>();
  private readonly matchIdByUserId = new Map<string, string>();
  private readonly finishedMatchIds = new Set<string>();
  private readonly completedMatchByRoomId = new Map<string, CompletedRoomMatchMeta>();
  private readonly recentPuzzleIdsByRoomId = new Map<string, readonly string[]>();
  private readonly rematchByRoomId = new Map<string, ActiveRematchSession>();
  private readonly now: () => number;
  private readonly countdownMs: number;
  private readonly reconnectGraceMs: number;
  private readonly rematchTimeoutMs: number;
  private readonly autoScheduleLoops: boolean;
  private readonly trackSeedFactory: () => number;
  private readonly puzzleSeedFactory: () => number;
  private readonly pendingPersistence = new Set<Promise<void>>();
  private emitter: MatchRuntimeEmitter | null = null;
  private forfeitListener: ((info: MatchForfeitInfo) => void) | null = null;
  private matchPersistenceHandler:
    | ((input: AuthoritativeOnlineMatchInput) => Promise<RecordOnlineMatchResult | null>)
    | null = null;
  private progressionUpdatedHandler: ((result: RecordOnlineMatchResult) => void) | null =
    null;
  private persistenceErrorHandler:
    | ((err: unknown, input: AuthoritativeOnlineMatchInput) => void)
    | null = null;

  constructor(options: OnlineMatchManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.countdownMs = Math.max(0, options.countdownMs ?? DEFAULT_MATCH_COUNTDOWN_MS);
    this.reconnectGraceMs = Math.max(
      0,
      options.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS,
    );
    this.rematchTimeoutMs = Math.max(
      100,
      options.rematchTimeoutMs ?? DEFAULT_REMATCH_TIMEOUT_MS,
    );
    this.autoScheduleLoops = options.autoScheduleLoops ?? true;
    this.trackSeedFactory = options.trackSeedFactory ?? generateFreshSeed;
    this.puzzleSeedFactory = options.puzzleSeedFactory ?? generateFreshSeed;
    this.forfeitListener = options.onMatchForfeit ?? null;
    this.matchPersistenceHandler = options.onMatchPersist ?? null;
    this.progressionUpdatedHandler = options.onProgressionUpdated ?? null;
    this.persistenceErrorHandler = options.onPersistenceError ?? null;
  }

  setEmitter(emitter: MatchRuntimeEmitter): void {
    this.emitter = emitter;
  }

  setForfeitListener(listener: (info: MatchForfeitInfo) => void): void {
    this.forfeitListener = listener;
  }

  setPersistenceHooks(hooks: {
    readonly onMatchPersist?: (
      input: AuthoritativeOnlineMatchInput,
    ) => Promise<RecordOnlineMatchResult | null>;
    readonly onProgressionUpdated?: (result: RecordOnlineMatchResult) => void;
    readonly onPersistenceError?: (
      err: unknown,
      input: AuthoritativeOnlineMatchInput,
    ) => void;
  }): void {
    this.matchPersistenceHandler = hooks.onMatchPersist ?? null;
    this.progressionUpdatedHandler = hooks.onProgressionUpdated ?? null;
    this.persistenceErrorHandler = hooks.onPersistenceError ?? null;
  }

  async flushPendingPersistence(): Promise<void> {
    while (this.pendingPersistence.size > 0) {
      await Promise.allSettled([...this.pendingPersistence]);
    }
  }

  hasActiveMatchForRoom(roomId: string): boolean {
    return this.matchIdByRoomId.has(roomId);
  }

  hasActiveMatchForUser(userId: string): boolean {
    const matchId = this.matchIdByUserId.get(userId);
    if (!matchId) return false;
    const match = this.matchesById.get(matchId);
    return Boolean(match && match.phase !== 'FINISHED');
  }

  hasDisconnectedSlotForUser(userId: string): boolean {
    const matchId = this.matchIdByUserId.get(userId);
    if (!matchId) return false;
    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') return false;
    const slot = this.resolveSlotForUser(match, userId);
    return slot ? !match.slots[slot].connected : false;
  }

  getConnectionSnapshot(
    matchId: string,
    nowMs: number = this.now(),
  ): Readonly<Record<PlayerId, OnlinePlayerConnectionState>> | null {
    const match = this.matchesById.get(matchId);
    if (!match) return null;
    return this.buildConnectionsSnapshot(match, nowMs);
  }

  getActiveMatchCount(): number {
    return this.matchesById.size;
  }

  getMatchPhase(matchId: string): MatchLifecyclePhase | null {
    return this.matchesById.get(matchId)?.phase ?? null;
  }

  getMatchSnapshotForUser(
    matchId: string,
    userId: string,
  ): SanitizedOnlineMatchSnapshot | null {
    const match = this.matchesById.get(matchId);
    if (!match) return null;
    const slot = this.resolveSlotForUser(match, userId);
    if (!slot) return null;
    return serializeSafeViewerSnapshot(match.state, {
      matchId: match.matchId,
      tick: match.tick,
      phase: match.phase === 'RUNNING' ? 'RACING' : match.phase,
      viewerPlayerId: slot,
    });
  }

  getControllingSocketId(matchId: string, userId: string): string | null {
    const match = this.matchesById.get(matchId);
    if (!match) return null;
    const slot = this.resolveSlotForUser(match, userId);
    return slot ? match.slots[slot].controllingSocketId : null;
  }

  startMatchForRoom(
    room: RoomSnapshot | null,
    requestingUserId: string,
    expectedRoomId?: string,
    controllingSocketIds?: Partial<Record<PlayerId, string>>,
    rematchOverrides?: {
      readonly excludePuzzleIds?: readonly string[];
      readonly previousTrackSeed?: number;
      readonly previousPuzzleSeed?: number;
    },
  ): StartMatchResult {
    if (!room) {
      throw new AppError(403, 'NOT_IN_ROOM', 'You must be in a 1v1 room to start a match.');
    }
    if (expectedRoomId && room.roomId !== expectedRoomId) {
      throw new AppError(403, 'ROOM_MISMATCH', 'Requested room does not match your active room.');
    }
    if (!rematchOverrides && room.hostUserId !== requestingUserId) {
      throw new AppError(403, 'HOST_ONLY', 'Only the room host can start the match.');
    }

    const p1 = room.slots.player1;
    const p2 = room.slots.player2;
    if (!p1 || !p2) {
      throw new AppError(
        409,
        'PLAYERS_NOT_READY',
        'Both players must be seated in the room before starting.',
      );
    }
    if (room.status !== 'READY' || !p1.isReady || !p2.isReady) {
      throw new AppError(
        409,
        'PLAYERS_NOT_READY',
        'Both players must mark Ready before starting the match.',
      );
    }
    if (this.matchIdByRoomId.has(room.roomId)) {
      throw new AppError(
        409,
        'MATCH_ALREADY_ACTIVE',
        'An online match is already active for this room.',
      );
    }
    if (
      this.matchIdByUserId.has(p1.userId) ||
      this.matchIdByUserId.has(p2.userId)
    ) {
      throw new AppError(
        409,
        'PLAYER_IN_ACTIVE_MATCH',
        'A participant is already in another active online match.',
      );
    }

    // Starting a new match invalidates any lingering post-match rematch session for this room
    this.clearRematchSession(room.roomId);
    this.completedMatchByRoomId.delete(room.roomId);

    const matchId = crypto.randomUUID();
    let trackSeed = this.trackSeedFactory();
    if (
      rematchOverrides?.previousTrackSeed !== undefined &&
      trackSeed === rematchOverrides.previousTrackSeed
    ) {
      trackSeed = ((trackSeed + 101) >>> 0) || 1;
    }
    let puzzleSeed = generateDistinctPuzzleSeed(trackSeed, this.puzzleSeedFactory);
    if (
      rematchOverrides?.previousPuzzleSeed !== undefined &&
      puzzleSeed === rematchOverrides.previousPuzzleSeed
    ) {
      puzzleSeed = ((puzzleSeed ^ 0x517cc1b7) >>> 0) || 2;
      if (puzzleSeed === trackSeed) {
        puzzleSeed = ((puzzleSeed + 7) >>> 0) || 3;
      }
    }
    const createdAtMs = this.now();
    const racingStartMs = createdAtMs + this.countdownMs;
    const initialPhase: MatchLifecyclePhase = this.countdownMs === 0 ? 'RUNNING' : 'COUNTDOWN';

    const excludePuzzleIds =
      rematchOverrides?.excludePuzzleIds ?? this.recentPuzzleIdsByRoomId.get(room.roomId);

    const setup = createServerOnlineMatch({
      matchId,
      difficulty: room.difficulty,
      trackSeed,
      puzzleSeed,
      courseProfile: ONLINE_COURSE_PROFILE,
      excludePuzzleIds,
      player1Label: p1.username,
      player2Label: p2.username,
    });

    const p1Info = toParticipantInfo(p1);
    const p2Info = toParticipantInfo(p2);

    const activeMatch: ActiveOnlineMatch = {
      matchId,
      roomId: room.roomId,
      createdAtMs,
      countdownMs: this.countdownMs,
      racingStartMs,
      puzzleSeed,
      phase: initialPhase,
      tick: 0,
      nextTickAtMs: racingStartMs + ONLINE_SIMULATION_TICK_MS,
      nextSnapshotAtMs: createdAtMs + ONLINE_SNAPSHOT_INTERVAL_MS,
      state: setup.state,
      slots: {
        player1: {
          identity: p1Info,
          controllingSocketId: controllingSocketIds?.player1 ?? null,
          connected: true,
          disconnectedAtMs: null,
          reconnectDeadlineMs: null,
          lastInputSeq: 0,
          latestInput: { ...IDLE_INPUT },
          inputTimestampsMs: [],
          answerTimestampsMs: [],
        },
        player2: {
          identity: p2Info,
          controllingSocketId: controllingSocketIds?.player2 ?? null,
          connected: true,
          disconnectedAtMs: null,
          reconnectDeadlineMs: null,
          lastInputSeq: 0,
          latestInput: { ...IDLE_INPUT },
          inputTimestampsMs: [],
          answerTimestampsMs: [],
        },
      },
      pendingAnswers: {},
      loopTimer: null,
    };

    this.matchesById.set(matchId, activeMatch);
    this.matchIdByRoomId.set(room.roomId, matchId);
    this.matchIdByUserId.set(p1.userId, matchId);
    this.matchIdByUserId.set(p2.userId, matchId);

    this.emitInitToPlayers(activeMatch, createdAtMs);

    if (this.autoScheduleLoops) {
      activeMatch.loopTimer = setInterval(() => {
        this.pumpMatch(matchId, this.now());
      }, LOOP_POLL_INTERVAL_MS);
    }

    return {
      matchId,
      roomId: room.roomId,
      phase: activeMatch.phase,
      countdownMs: activeMatch.countdownMs,
      startAtServerMs: racingStartMs,
      trackSeed: setup.state.seed,
    };
  }

  submitPlayerInput(
    userId: string,
    payload: { readonly matchId: string; readonly seq: number; readonly input: PlayerInput },
    socketId?: string,
  ): void {
    const match = this.matchesById.get(payload.matchId);
    if (!match) {
      if (this.finishedMatchIds.has(payload.matchId)) {
        throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
      }
      throw new AppError(404, 'MATCH_NOT_FOUND', 'Active match was not found.');
    }
    const slot = this.resolveSlotForUser(match, userId);
    if (!slot) {
      throw new AppError(403, 'UNAUTHORIZED_MATCH_ACCESS', 'You are not a participant in this match.');
    }
    if (match.phase === 'FINISHED') {
      throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
    }
    if (match.phase === 'COUNTDOWN') {
      throw new AppError(409, 'MATCH_IN_COUNTDOWN', 'Match countdown has not finished yet.');
    }

    const slotState = match.slots[slot];
    if (
      slotState.controllingSocketId !== null &&
      slotState.controllingSocketId !== socketId
    ) {
      throw new AppError(
        403,
        'SOCKET_OWNERSHIP_MISMATCH',
        'Input rejected because another connection owns this match slot.',
      );
    }

    const currentNowMs = this.now();
    if (
      !pruneAndRecordRateWindow(
        slotState.inputTimestampsMs,
        currentNowMs,
        1000,
        MAX_INPUTS_PER_SECOND,
      )
    ) {
      throw new AppError(429, 'RATE_LIMITED', 'Input update rate exceeded.');
    }

    if (payload.seq <= slotState.lastInputSeq) {
      throw new AppError(
        409,
        'STALE_INPUT_SEQUENCE',
        'Out-of-order or stale input sequence number rejected.',
      );
    }

    slotState.lastInputSeq = payload.seq;
    slotState.latestInput = normalizePlayerInput(payload.input);
  }

  submitAnswer(
    userId: string,
    payload: {
      readonly matchId: string;
      readonly optionIndex: number;
      readonly checkpointIndex: number;
    },
    socketId?: string,
  ): SubmitAnswerAckResult {
    const match = this.matchesById.get(payload.matchId);
    if (!match) {
      if (this.finishedMatchIds.has(payload.matchId)) {
        throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
      }
      throw new AppError(404, 'MATCH_NOT_FOUND', 'Active match was not found.');
    }
    const slot = this.resolveSlotForUser(match, userId);
    if (!slot) {
      throw new AppError(403, 'UNAUTHORIZED_MATCH_ACCESS', 'You are not a participant in this match.');
    }
    if (match.phase === 'FINISHED') {
      throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
    }
    if (match.phase === 'COUNTDOWN') {
      throw new AppError(409, 'MATCH_IN_COUNTDOWN', 'Match countdown has not finished yet.');
    }

    const slotState = match.slots[slot];
    if (
      slotState.controllingSocketId !== null &&
      slotState.controllingSocketId !== socketId
    ) {
      throw new AppError(
        403,
        'SOCKET_OWNERSHIP_MISMATCH',
        'Answer submission rejected because another connection owns this match slot.',
      );
    }

    const currentNowMs = this.now();
    if (
      !pruneAndRecordRateWindow(
        slotState.answerTimestampsMs,
        currentNowMs,
        ANSWER_RATE_WINDOW_MS,
        MAX_ANSWER_ATTEMPTS_PER_WINDOW,
      )
    ) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many answer submissions.');
    }

    const player = match.state.players[slot];
    if (payload.checkpointIndex !== player.currentCheckpointIndex) {
      throw new AppError(
        409,
        'WRONG_CHECKPOINT',
        'Submitted checkpoint index does not match your active checkpoint.',
      );
    }
    if (match.pendingAnswers[slot] !== undefined) {
      throw new AppError(
        409,
        'DUPLICATE_SUBMISSION',
        'Answer submission already queued for this simulation tick.',
      );
    }

    const dryCheck = applyPlayerAnswerSubmission(match.state, slot, payload.optionIndex);
    if (!dryCheck.accepted) {
      throw new AppError(
        409,
        dryCheck.reason ?? 'INVALID_SUBMISSION',
        `Answer submission rejected (${dryCheck.reason ?? 'INVALID_SUBMISSION'}).`,
      );
    }

    match.pendingAnswers = {
      ...match.pendingAnswers,
      [slot]: payload.optionIndex,
    };

    return {
      queued: true,
      checkpointIndex: player.currentCheckpointIndex,
    };
  }

  /**
   * Marks the owning socket's match slot disconnected and opens the 30-second
   * grace window without resetting position, hearts, checkpoint, or match timer.
   * Ignores unowned tabs, already-finished matches, and repeated disconnects.
   */
  handlePlayerDisconnect(userId: string, socketId: string): boolean {
    const matchId = this.matchIdByUserId.get(userId);
    if (!matchId) return false;
    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') return false;

    const slot = this.resolveSlotForUser(match, userId);
    if (!slot) return false;

    const slotState = match.slots[slot];
    // Strict ownership: an unrelated tab or duplicate disconnect cannot mark the active slot disconnected.
    if (slotState.controllingSocketId !== socketId) {
      return false;
    }

    const currentNowMs = this.now();
    slotState.controllingSocketId = null;
    slotState.connected = false;
    slotState.latestInput = { ...IDLE_INPUT };
    if (slotState.disconnectedAtMs === null) {
      slotState.disconnectedAtMs = currentNowMs;
      slotState.reconnectDeadlineMs = currentNowMs + this.reconnectGraceMs;
    }

    this.emitConnectionStatusToPlayers(match, currentNowMs);
    return true;
  }

  /**
   * Securely rebinds an authenticated participant's new socket to their disconnected
   * match slot within the grace period and sends the authoritative state snapshot.
   */
  reconnectPlayer(
    userId: string,
    newSocketId: string,
    expectedMatchId?: string,
  ): ReconnectMatchResult {
    if (expectedMatchId && this.finishedMatchIds.has(expectedMatchId)) {
      throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
    }

    const matchId = this.matchIdByUserId.get(userId);
    if (!matchId) {
      if (expectedMatchId && this.matchesById.has(expectedMatchId)) {
        throw new AppError(
          403,
          'UNAUTHORIZED_MATCH_ACCESS',
          'You are not a participant in this match.',
        );
      }
      throw new AppError(
        404,
        'MATCH_NOT_FOUND',
        'No active online match found to reconnect.',
      );
    }

    if (expectedMatchId && expectedMatchId !== matchId) {
      throw new AppError(
        403,
        'UNAUTHORIZED_MATCH_ACCESS',
        'Requested match does not belong to your active session.',
      );
    }

    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') {
      throw new AppError(409, 'MATCH_FINISHED', 'Match has already finished.');
    }

    const slot = this.resolveSlotForUser(match, userId);
    if (!slot) {
      throw new AppError(
        403,
        'UNAUTHORIZED_MATCH_ACCESS',
        'You are not a participant in this match.',
      );
    }

    const slotState = match.slots[slot];
    if (
      slotState.connected &&
      slotState.controllingSocketId !== null &&
      slotState.controllingSocketId !== newSocketId
    ) {
      throw new AppError(
        403,
        'SOCKET_OWNERSHIP_MISMATCH',
        'Another active connection already owns this match slot.',
      );
    }

    const currentNowMs = this.now();
    if (
      !slotState.connected &&
      slotState.reconnectDeadlineMs !== null &&
      currentNowMs >= slotState.reconnectDeadlineMs
    ) {
      this.checkDisconnectExpiration(match, currentNowMs);
      throw new AppError(
        409,
        'RECONNECT_EXPIRED',
        'The 30-second reconnection grace period has expired.',
      );
    }

    slotState.controllingSocketId = newSocketId;
    slotState.connected = true;
    slotState.disconnectedAtMs = null;
    slotState.reconnectDeadlineMs = null;
    slotState.latestInput = { ...IDLE_INPUT };

    const payload = this.buildMatchInitPayload(match, slot, currentNowMs);
    assertNoPrivateLeaks(payload);
    if (this.emitter) {
      this.emitter.emitMatchInit(userId, payload, newSocketId);
    }
    this.emitConnectionStatusToPlayers(match, currentNowMs);

    return {
      match: payload,
      restored: true,
    };
  }

  /**
   * Advances simulation/snapshot scheduling for a match up to `currentNowMs`.
   * Exported for deterministic unit tests and invoked periodically by the runtime loop.
   */
  pumpMatch(matchId: string, currentNowMs: number = this.now()): boolean {
    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') {
      return false;
    }

    if (this.checkDisconnectExpiration(match, currentNowMs)) {
      return true;
    }

    if (match.phase === 'COUNTDOWN' && currentNowMs >= match.racingStartMs) {
      match.phase = 'RUNNING';
      match.nextTickAtMs = match.racingStartMs + ONLINE_SIMULATION_TICK_MS;
    }

    let ticksProcessed = 0;
    while (
      match.phase === 'RUNNING' &&
      match.nextTickAtMs <= currentNowMs &&
      ticksProcessed < MAX_CATCHUP_TICKS_PER_PUMP
    ) {
      this.executeSimulationTick(match);
      match.nextTickAtMs += ONLINE_SIMULATION_TICK_MS;
      ticksProcessed += 1;

      if (match.state.status === 'FINISHED') {
        this.finishMatch(match, currentNowMs);
        return true;
      }
    }

    // Drop extreme catch-up backlog if the host clock paused to prevent drift bursts
    if (match.phase === 'RUNNING' && match.nextTickAtMs <= currentNowMs) {
      match.nextTickAtMs = currentNowMs + ONLINE_SIMULATION_TICK_MS;
    }

    if (currentNowMs >= match.nextSnapshotAtMs) {
      while (match.nextSnapshotAtMs <= currentNowMs) {
        match.nextSnapshotAtMs += ONLINE_SNAPSHOT_INTERVAL_MS;
      }
      this.emitStateToPlayers(match, currentNowMs);
    }

    return ticksProcessed > 0;
  }

  /**
   * Executes exactly one authoritative fixed 1/30s simulation tick.
   * Useful for deterministic tests stepping frame-by-frame without real sleeps.
   */
  stepFixedTick(matchId: string): boolean {
    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') {
      return false;
    }
    if (match.phase === 'COUNTDOWN') {
      match.phase = 'RUNNING';
    }
    this.executeSimulationTick(match);
    const currentNowMs = this.now();
    if (match.state.status === 'FINISHED') {
      this.finishMatch(match, currentNowMs);
    } else {
      this.emitStateToPlayers(match, currentNowMs);
    }
    return true;
  }

  requestRematch(
    room: RoomSnapshot | null,
    userId: string,
    matchId: string,
    resolveSockets?: (p1UserId: string, p2UserId: string) => {
      readonly player1: string | null;
      readonly player2: string | null;
    },
  ): RematchActionResult {
    const context = this.validateCompletedRematchAccess(room, userId, matchId);
    const { completed, slot } = context;
    const existing = this.rematchByRoomId.get(completed.roomId);

    if (existing && existing.matchId === matchId) {
      if (existing.status === 'DECLINED' || existing.status === 'EXPIRED' || existing.status === 'CANCELLED') {
        throw new AppError(
          409,
          'REMATCH_NOT_AVAILABLE',
          'Rematch request is no longer active for this match.',
        );
      }
      if (existing.status === 'ACCEPTED') {
        throw new AppError(409, 'MATCH_ALREADY_ACTIVE', 'Rematch has already started.');
      }
      if (existing.votes[slot] === 'ACCEPTED') {
        throw new AppError(
          409,
          'DUPLICATE_REMATCH_VOTE',
          'You have already requested or accepted a rematch.',
        );
      }
      // Opponent already initiated -> second player clicking REMATCH counts as ACCEPT!
      return this.respondToRematch(room, userId, matchId, 'ACCEPT', resolveSockets);
    }

    this.clearRematchSession(completed.roomId);
    const currentNowMs = this.now();
    const expiresAtMs = currentNowMs + this.rematchTimeoutMs;
    const opponentSlot: PlayerId = slot === 'player1' ? 'player2' : 'player1';

    const session: ActiveRematchSession = {
      roomId: completed.roomId,
      matchId,
      requestedBy: slot,
      status: 'REQUESTED',
      declinedBy: null,
      newMatchId: null,
      votes: {
        [slot]: 'ACCEPTED',
        [opponentSlot]: 'PENDING',
      } as Record<PlayerId, OnlineRematchVote>,
      participants: completed.participants,
      expiresAtMs,
      timeoutTimer: null,
    };

    if (this.autoScheduleLoops) {
      session.timeoutTimer = setTimeout(() => {
        this.pumpRematchTimeout(completed.roomId, this.now());
      }, this.rematchTimeoutMs);
    }

    this.rematchByRoomId.set(completed.roomId, session);
    const payload = this.buildRematchPayload(session, currentNowMs);
    this.emitRematchStateToPlayers(session, payload);
    return { rematch: payload, startedMatch: null };
  }

  respondToRematch(
    room: RoomSnapshot | null,
    userId: string,
    matchId: string,
    action: 'ACCEPT' | 'DECLINE',
    resolveSockets?: (p1UserId: string, p2UserId: string) => {
      readonly player1: string | null;
      readonly player2: string | null;
    },
  ): RematchActionResult {
    const context = this.validateCompletedRematchAccess(room, userId, matchId);
    const { validRoom, completed, slot } = context;
    const session = this.rematchByRoomId.get(completed.roomId);

    if (!session || session.matchId !== matchId) {
      throw new AppError(404, 'REMATCH_NOT_FOUND', 'No active rematch request for this match.');
    }
    if (session.status !== 'REQUESTED') {
      throw new AppError(
        409,
        'REMATCH_NOT_ACTIVE',
        'Rematch request has already been resolved.',
      );
    }
    if (session.votes[slot] !== 'PENDING') {
      throw new AppError(
        409,
        'DUPLICATE_REMATCH_VOTE',
        'You have already voted on this rematch request.',
      );
    }

    const currentNowMs = this.now();
    if (currentNowMs >= session.expiresAtMs) {
      this.pumpRematchTimeout(completed.roomId, currentNowMs);
      throw new AppError(409, 'REMATCH_EXPIRED', 'The rematch request has expired.');
    }

    if (action === 'DECLINE') {
      this.clearRematchTimer(session);
      session.status = 'DECLINED';
      session.declinedBy = slot;
      session.reason = 'PLAYER_DECLINED';
      session.votes[slot] = 'DECLINED';
      const payload = this.buildRematchPayload(session, currentNowMs);
      this.emitRematchStateToPlayers(session, payload);
      return { rematch: payload, startedMatch: null };
    }

    // Both players have now accepted -> verify socket availability & launch fresh match
    const controlling = resolveSockets?.(
      completed.participants.player1.userId,
      completed.participants.player2.userId,
    );
    if (controlling && (!controlling.player1 || !controlling.player2)) {
      this.cancelRematchForRoom(completed.roomId, 'PLAYER_DISCONNECTED');
      throw new AppError(
        409,
        'OPPONENT_UNAVAILABLE',
        'Opponent is no longer connected for rematch.',
      );
    }

    this.clearRematchTimer(session);
    session.votes[slot] = 'ACCEPTED';
    session.status = 'ACCEPTED';

    const startedMatch = this.startMatchForRoom(
      validRoom,
      validRoom.hostUserId,
      validRoom.roomId,
      controlling
        ? {
            player1: controlling.player1 ?? undefined,
            player2: controlling.player2 ?? undefined,
          }
        : undefined,
      {
        excludePuzzleIds: completed.previousPuzzleIds,
        previousTrackSeed: completed.previousTrackSeed,
        previousPuzzleSeed: completed.previousPuzzleSeed,
      },
    );

    session.newMatchId = startedMatch.matchId;
    const payload = this.buildRematchPayload(session, currentNowMs);
    this.emitRematchStateToPlayers(session, payload);
    this.rematchByRoomId.delete(completed.roomId);

    return { rematch: payload, startedMatch };
  }

  pumpRematchTimeout(roomId: string, currentNowMs: number = this.now()): boolean {
    const session = this.rematchByRoomId.get(roomId);
    if (!session || session.status !== 'REQUESTED') {
      return false;
    }
    if (currentNowMs < session.expiresAtMs) {
      return false;
    }
    this.clearRematchTimer(session);
    session.status = 'EXPIRED';
    session.reason = 'REMATCH_TIMED_OUT';
    const payload = this.buildRematchPayload(session, currentNowMs);
    this.emitRematchStateToPlayers(session, payload);
    return true;
  }

  cancelRematchForRoom(
    roomId: string,
    reason: 'PLAYER_LEFT' | 'PLAYER_DISCONNECTED' = 'PLAYER_LEFT',
    excludedUserId?: string,
  ): boolean {
    const completed = this.completedMatchByRoomId.get(roomId);
    const session = this.rematchByRoomId.get(roomId);
    this.completedMatchByRoomId.delete(roomId);

    if (!session && !completed) {
      return false;
    }

    const currentNowMs = this.now();
    if (session && session.status === 'REQUESTED') {
      this.clearRematchTimer(session);
      session.status = 'CANCELLED';
      session.reason = reason;
      const payload = this.buildRematchPayload(session, currentNowMs);
      this.emitRematchStateToPlayers(session, payload, excludedUserId);
      this.rematchByRoomId.delete(roomId);
      return true;
    }

    if (session) {
      this.clearRematchTimer(session);
      this.rematchByRoomId.delete(roomId);
    }

    if (completed && this.emitter?.emitRematchState) {
      const synthetic: MatchRematchStatePayload = {
        matchId: completed.previousMatchId,
        roomId,
        status: 'CANCELLED',
        requestedBy: 'player1',
        declinedBy: null,
        votes: { player1: 'PENDING', player2: 'PENDING' },
        expiresAtMs: null,
        remainingMs: 0,
        serverTimeMs: currentNowMs,
        reason,
        newMatchId: null,
      };
      for (const slot of ['player1', 'player2'] as const) {
        const uid = completed.participants[slot].userId;
        if (uid === excludedUserId) continue;
        this.emitter.emitRematchState(uid, synthetic, null);
      }
      return true;
    }

    return false;
  }

  getRematchStatusForRoom(roomId: string): OnlineRematchStatus | null {
    return this.rematchByRoomId.get(roomId)?.status ?? null;
  }

  forfeitMatchByLeave(roomId: string, leavingUserId: string): boolean {
    const matchId = this.matchIdByRoomId.get(roomId);
    if (!matchId) {
      return false;
    }
    const match = this.matchesById.get(matchId);
    if (!match || match.phase === 'FINISHED') {
      return false;
    }
    const leavingSlot = this.resolveSlotForUser(match, leavingUserId);
    if (!leavingSlot) {
      return false;
    }

    const winnerId: PlayerId = leavingSlot === 'player1' ? 'player2' : 'player1';
    match.state = {
      ...match.state,
      status: 'FINISHED',
      finishReason: 'DISCONNECT_FORFEIT',
      winnerId,
    };
    this.finishMatch(match, this.now(), true);
    return true;
  }

  cleanupRoomMatch(roomId: string): boolean {
    this.clearRematchSession(roomId);
    this.completedMatchByRoomId.delete(roomId);
    this.recentPuzzleIdsByRoomId.delete(roomId);
    const matchId = this.matchIdByRoomId.get(roomId);
    if (!matchId) {
      return false;
    }
    const match = this.matchesById.get(matchId);
    if (!match) {
      this.matchIdByRoomId.delete(roomId);
      return false;
    }
    this.destroyMatchRuntime(match);
    return true;
  }

  clear(): void {
    for (const roomId of [...this.rematchByRoomId.keys()]) {
      this.clearRematchSession(roomId);
    }
    this.completedMatchByRoomId.clear();
    this.recentPuzzleIdsByRoomId.clear();
    for (const match of [...this.matchesById.values()]) {
      this.destroyMatchRuntime(match);
    }
    this.matchesById.clear();
    this.matchIdByRoomId.clear();
    this.matchIdByUserId.clear();
    this.finishedMatchIds.clear();
  }

  private validateCompletedRematchAccess(
    room: RoomSnapshot | null,
    userId: string,
    matchId: string,
  ): {
    readonly validRoom: RoomSnapshot;
    readonly completed: CompletedRoomMatchMeta;
    readonly slot: PlayerId;
  } {
    if (!room) {
      throw new AppError(403, 'NOT_IN_ROOM', 'You must remain in the 1v1 room to rematch.');
    }
    if (this.matchIdByRoomId.has(room.roomId)) {
      throw new AppError(
        409,
        'MATCH_ALREADY_ACTIVE',
        'A new online match is already running in this room.',
      );
    }
    const completed = this.completedMatchByRoomId.get(room.roomId);
    if (!completed) {
      throw new AppError(
        404,
        'REMATCH_NOT_FOUND',
        'Completed match record was not found for this room.',
      );
    }
    if (completed.previousMatchId !== matchId) {
      throw new AppError(
        409,
        'STALE_MATCH_ID',
        'Rematch request refers to an outdated or unknown match.',
      );
    }
    const slot: PlayerId | null =
      completed.participants.player1.userId === userId
        ? 'player1'
        : completed.participants.player2.userId === userId
          ? 'player2'
          : null;
    if (!slot) {
      throw new AppError(
        403,
        'UNAUTHORIZED_MATCH_ACCESS',
        'Only the two original match participants can vote on a rematch.',
      );
    }
    if (
      !room.slots.player1 ||
      !room.slots.player2 ||
      room.slots.player1.userId !== completed.participants.player1.userId ||
      room.slots.player2.userId !== completed.participants.player2.userId
    ) {
      throw new AppError(
        409,
        'OPPONENT_UNAVAILABLE',
        'Both original participants must be in the room for a rematch.',
      );
    }
    return { validRoom: room, completed, slot };
  }

  private clearRematchTimer(session: ActiveRematchSession): void {
    if (session.timeoutTimer !== null) {
      clearTimeout(session.timeoutTimer);
      session.timeoutTimer = null;
    }
  }

  private clearRematchSession(roomId: string): void {
    const existing = this.rematchByRoomId.get(roomId);
    if (!existing) return;
    this.clearRematchTimer(existing);
    this.rematchByRoomId.delete(roomId);
  }

  private buildRematchPayload(
    session: ActiveRematchSession,
    serverTimeMs: number,
  ): MatchRematchStatePayload {
    const remainingMs =
      session.status === 'REQUESTED'
        ? Math.max(0, session.expiresAtMs - serverTimeMs)
        : 0;
    return {
      matchId: session.matchId,
      roomId: session.roomId,
      status: session.status,
      requestedBy: session.requestedBy,
      declinedBy: session.declinedBy,
      votes: { ...session.votes },
      expiresAtMs: session.status === 'REQUESTED' ? session.expiresAtMs : null,
      remainingMs,
      serverTimeMs,
      reason: session.reason,
      newMatchId: session.newMatchId,
    };
  }

  private emitRematchStateToPlayers(
    session: ActiveRematchSession,
    payload: MatchRematchStatePayload,
    excludedUserId?: string,
  ): void {
    if (!this.emitter?.emitRematchState) return;
    for (const slot of ['player1', 'player2'] as const) {
      const uid = session.participants[slot].userId;
      if (uid === excludedUserId) continue;
      this.emitter.emitRematchState(uid, payload, null);
    }
  }

  private resolveSlotForUser(match: ActiveOnlineMatch, userId: string): PlayerId | null {
    if (match.slots.player1.identity.userId === userId) {
      return 'player1';
    }
    if (match.slots.player2.identity.userId === userId) {
      return 'player2';
    }
    return null;
  }

  private executeSimulationTick(match: ActiveOnlineMatch): void {
    const queuedAnswers = match.pendingAnswers;
    match.pendingAnswers = {};

    match.state = stepSimulation(
      match.state,
      {
        player1: match.slots.player1.latestInput,
        player2: match.slots.player2.latestInput,
      },
      ONLINE_SIMULATION_DT_SECONDS,
      Object.keys(queuedAnswers).length > 0 ? queuedAnswers : undefined,
    );
    match.tick += 1;
  }

  private buildSlotConnectionState(
    slotState: SlotRuntimeState,
    serverTimeMs: number,
  ): OnlinePlayerConnectionState {
    const graceRemainingMs =
      !slotState.connected && slotState.reconnectDeadlineMs !== null
        ? Math.max(0, slotState.reconnectDeadlineMs - serverTimeMs)
        : 0;
    return {
      connected: slotState.connected,
      disconnectedAtMs: slotState.disconnectedAtMs,
      reconnectDeadlineMs: slotState.reconnectDeadlineMs,
      graceRemainingMs,
    };
  }

  private buildConnectionsSnapshot(
    match: ActiveOnlineMatch,
    serverTimeMs: number,
  ): Readonly<Record<PlayerId, OnlinePlayerConnectionState>> {
    return {
      player1: this.buildSlotConnectionState(match.slots.player1, serverTimeMs),
      player2: this.buildSlotConnectionState(match.slots.player2, serverTimeMs),
    };
  }

  private buildMatchInitPayload(
    match: ActiveOnlineMatch,
    slot: PlayerId,
    serverTimeMs: number,
  ): MatchInitPayload {
    const snapshot = serializeSafeViewerSnapshot(match.state, {
      matchId: match.matchId,
      tick: match.tick,
      phase: match.phase === 'RUNNING' ? 'RACING' : 'COUNTDOWN',
      viewerPlayerId: slot,
    });
    const countdownRemainingMs =
      match.phase === 'COUNTDOWN' ? Math.max(0, match.racingStartMs - serverTimeMs) : 0;
    return {
      matchId: match.matchId,
      roomId: match.roomId,
      difficulty: match.state.difficulty,
      courseProfile: match.state.config.courseProfile,
      trackSeed: match.state.seed,
      countdownMs: match.countdownMs,
      countdownRemainingMs,
      serverTimeMs,
      startAtServerMs: match.racingStartMs,
      localPlayerId: slot,
      lastInputSeq: match.slots[slot].lastInputSeq,
      connections: this.buildConnectionsSnapshot(match, serverTimeMs),
      players: {
        player1: match.slots.player1.identity,
        player2: match.slots.player2.identity,
      },
      snapshot,
    };
  }

  private emitConnectionStatusToPlayers(
    match: ActiveOnlineMatch,
    serverTimeMs: number,
  ): void {
    if (!this.emitter?.emitConnectionStatus || match.phase === 'FINISHED') {
      return;
    }
    const payload: MatchConnectionStatusPayload = {
      matchId: match.matchId,
      roomId: match.roomId,
      serverTimeMs,
      graceMs: this.reconnectGraceMs,
      connections: this.buildConnectionsSnapshot(match, serverTimeMs),
    };
    for (const slot of ['player1', 'player2'] as const) {
      const slotState = match.slots[slot];
      if (!slotState.connected) continue;
      this.emitter.emitConnectionStatus(
        slotState.identity.userId,
        payload,
        slotState.controllingSocketId,
      );
    }
  }

  private checkDisconnectExpiration(
    match: ActiveOnlineMatch,
    currentNowMs: number,
  ): boolean {
    const p1 = match.slots.player1;
    const p2 = match.slots.player2;
    const p1Expired =
      !p1.connected &&
      p1.reconnectDeadlineMs !== null &&
      currentNowMs >= p1.reconnectDeadlineMs;
    const p2Expired =
      !p2.connected &&
      p2.reconnectDeadlineMs !== null &&
      currentNowMs >= p2.reconnectDeadlineMs;

    if (!p1Expired && !p2Expired) {
      return false;
    }

    const winnerId: PlayerId | null =
      p1Expired && p2Expired ? null : p1Expired ? 'player2' : 'player1';

    match.state = {
      ...match.state,
      status: 'FINISHED',
      finishReason: 'DISCONNECT_FORFEIT',
      winnerId,
    };
    this.finishMatch(match, currentNowMs, true);
    return true;
  }

  private emitInitToPlayers(match: ActiveOnlineMatch, serverTimeMs: number): void {
    if (!this.emitter) return;

    for (const slot of ['player1', 'player2'] as const) {
      const payload = this.buildMatchInitPayload(match, slot, serverTimeMs);
      assertNoPrivateLeaks(payload);
      this.emitter.emitMatchInit(
        match.slots[slot].identity.userId,
        payload,
        match.slots[slot].controllingSocketId,
      );
    }
  }

  private emitStateToPlayers(match: ActiveOnlineMatch, serverTimeMs: number): void {
    if (!this.emitter || match.phase === 'FINISHED') return;
    const countdownRemainingMs =
      match.phase === 'COUNTDOWN' ? Math.max(0, match.racingStartMs - serverTimeMs) : 0;
    const connections = this.buildConnectionsSnapshot(match, serverTimeMs);

    for (const slot of ['player1', 'player2'] as const) {
      const slotState = match.slots[slot];
      if (!slotState.connected) continue;
      const snapshot = serializeSafeViewerSnapshot(match.state, {
        matchId: match.matchId,
        tick: match.tick,
        phase: match.phase === 'COUNTDOWN' ? 'COUNTDOWN' : 'RACING',
        viewerPlayerId: slot,
      });
      const payload: MatchStatePayload = {
        matchId: match.matchId,
        roomId: match.roomId,
        serverTimeMs,
        countdownRemainingMs,
        localPlayerId: slot,
        connections,
        snapshot,
      };
      assertNoPrivateLeaks(payload);
      this.emitter.emitMatchState(
        slotState.identity.userId,
        payload,
        slotState.controllingSocketId,
      );
    }
  }

  private buildAuthoritativeMatchInput(
    match: ActiveOnlineMatch,
    serverTimeMs: number,
  ): AuthoritativeOnlineMatchInput {
    const buildParticipantSummary = (slot: PlayerId): AuthoritativeParticipantSummary => {
      const slotState = match.slots[slot];
      const player = match.state.players[slot];
      const gatesCleared = player.checkpoints.filter(
        (cp) => cp.status === 'UNLOCKED',
      ).length;
      const questionsAttempted = player.checkpoints.reduce(
        (sum, cp) => sum + cp.attempts,
        0,
      );
      const questionOutcomes: MatchQuestionOutcome[] = player.checkpoints.map((cp) => {
        const puzzle = match.state.puzzles[cp.checkpointIndex];
        return {
          checkpointIndex: cp.checkpointIndex,
          puzzleId: puzzle?.id ?? `gate-${cp.checkpointIndex}`,
          category: puzzle?.category ?? 'ALGORITHM_TRACING',
          topic: puzzle?.topic ?? 'Arrays',
          difficulty: puzzle?.difficulty ?? match.state.difficulty,
          question: puzzle?.question ?? `Gate ${cp.checkpointIndex + 1}`,
          ...(puzzle?.explanation ? { explanation: puzzle.explanation } : {}),
          attempts: cp.attempts,
          correct: cp.status === 'UNLOCKED',
          timedOutCount: cp.timedOutCount,
        };
      });

      return {
        userId: slotState.identity.userId,
        username: slotState.identity.username,
        slot,
        finishTimeSeconds: player.finishTimeSeconds,
        gatesCleared,
        questionsAttempted,
        questionsCorrect: gatesCleared,
        heartsRemaining: player.hearts,
        questionOutcomes,
      };
    };

    const resolvedFinishReason: MatchFinishReason =
      match.state.finishReason ??
      (match.state.winnerId === null ? 'DRAW' : 'RACE_FINISH');

    return {
      matchId: match.matchId,
      roomId: match.roomId,
      difficulty: match.state.difficulty,
      courseProfile: match.state.config.courseProfile,
      checkpointCount: match.state.config.checkpointCount,
      winnerSlot: match.state.winnerId,
      finishReason: resolvedFinishReason,
      startedAt: new Date(match.createdAtMs),
      completedAt: new Date(serverTimeMs),
      durationSeconds: match.state.elapsedSeconds,
      participants: [buildParticipantSummary('player1'), buildParticipantSummary('player2')],
    };
  }

  private finishMatch(
    match: ActiveOnlineMatch,
    serverTimeMs: number,
    isDisconnectForfeit = false,
  ): void {
    if (match.phase === 'FINISHED' || this.finishedMatchIds.has(match.matchId)) {
      return;
    }

    match.phase = 'FINISHED';
    if (match.loopTimer !== null) {
      clearInterval(match.loopTimer);
      match.loopTimer = null;
    }
    this.recordFinishedMatchId(match.matchId);

    const players = {
      player1: match.slots.player1.identity,
      player2: match.slots.player2.identity,
    };
    const connections = this.buildConnectionsSnapshot(match, serverTimeMs);
    const slotUserIds: Readonly<Record<PlayerId, string>> = {
      player1: players.player1.userId,
      player2: players.player2.userId,
    };
    const slotSocketIds: Readonly<Record<PlayerId, string | null>> = {
      player1: match.slots.player1.controllingSocketId,
      player2: match.slots.player2.controllingSocketId,
    };
    const authoritativeInput = this.buildAuthoritativeMatchInput(match, serverTimeMs);

    const forfeitInfo: MatchForfeitInfo | null = isDisconnectForfeit
      ? {
          matchId: match.matchId,
          roomId: match.roomId,
          winnerId: match.state.winnerId,
          userIds: [players.player1.userId, players.player2.userId],
        }
      : null;

    const envelopes: Record<PlayerId, MatchFinishedPayload> = {
      player1: {
        matchId: match.matchId,
        roomId: match.roomId,
        serverTimeMs,
        elapsedSeconds: match.state.elapsedSeconds,
        finishReason: match.state.finishReason,
        winnerId: match.state.winnerId,
        localPlayerId: 'player1',
        connections,
        players,
        snapshot: serializeSafeViewerSnapshot(match.state, {
          matchId: match.matchId,
          tick: match.tick,
          phase: 'FINISHED',
          viewerPlayerId: 'player1',
        }),
      },
      player2: {
        matchId: match.matchId,
        roomId: match.roomId,
        serverTimeMs,
        elapsedSeconds: match.state.elapsedSeconds,
        finishReason: match.state.finishReason,
        winnerId: match.state.winnerId,
        localPlayerId: 'player2',
        connections,
        players,
        snapshot: serializeSafeViewerSnapshot(match.state, {
          matchId: match.matchId,
          tick: match.tick,
          phase: 'FINISHED',
          viewerPlayerId: 'player2',
        }),
      },
    };

    if (isDisconnectForfeit) {
      this.clearRematchSession(match.roomId);
      this.completedMatchByRoomId.delete(match.roomId);
    } else {
      this.clearRematchSession(match.roomId);
      const currentIds = match.state.puzzles.map((p) => p.id);
      const priorIds = this.recentPuzzleIdsByRoomId.get(match.roomId) ?? [];
      const mergedRecent = [
        ...priorIds.filter((id) => !currentIds.includes(id)),
        ...currentIds,
      ].slice(-MAX_ROOM_RECENT_PUZZLE_IDS);
      this.recentPuzzleIdsByRoomId.set(match.roomId, mergedRecent);
      this.completedMatchByRoomId.set(match.roomId, {
        roomId: match.roomId,
        previousMatchId: match.matchId,
        previousTrackSeed: match.state.seed,
        previousPuzzleSeed: match.puzzleSeed,
        previousPuzzleIds: mergedRecent,
        participants: players,
      });
    }

    this.destroyMatchRuntime(match);

    if (!this.matchPersistenceHandler) {
      if (this.emitter) {
        for (const slot of ['player1', 'player2'] as const) {
          assertNoPrivateLeaks(envelopes[slot], { allowPostMatchDisclosures: true });
          this.emitter.emitMatchFinished(
            slotUserIds[slot],
            envelopes[slot],
            slotSocketIds[slot],
          );
        }
      }
      if (forfeitInfo) {
        this.forfeitListener?.(forfeitInfo);
      }
      return;
    }

    const persistenceHandler = this.matchPersistenceHandler;
    let taskPromise: Promise<void>;
    taskPromise = (async () => {
      let persisted: RecordOnlineMatchResult | null = null;
      try {
        persisted = await persistenceHandler(authoritativeInput);
      } catch (err) {
        this.persistenceErrorHandler?.(err, authoritativeInput);
      }

      if (this.emitter) {
        for (const slot of ['player1', 'player2'] as const) {
          const payload: MatchFinishedPayload = {
            ...envelopes[slot],
            progression: persisted ? persisted.participants[slot] : null,
          };
          assertNoPrivateLeaks(payload, { allowPostMatchDisclosures: true });
          this.emitter.emitMatchFinished(
            slotUserIds[slot],
            payload,
            slotSocketIds[slot],
          );
        }
      }

      if (persisted) {
        try {
          this.progressionUpdatedHandler?.(persisted);
        } catch {
          // Non-fatal room level sync failure
        }
      }

      if (forfeitInfo) {
        this.forfeitListener?.(forfeitInfo);
      }
    })().finally(() => {
      this.pendingPersistence.delete(taskPromise);
    });
    this.pendingPersistence.add(taskPromise);
  }

  private recordFinishedMatchId(matchId: string): void {
    this.finishedMatchIds.add(matchId);
    if (this.finishedMatchIds.size > MAX_RECENT_FINISHED_IDS) {
      const oldest = this.finishedMatchIds.values().next().value;
      if (oldest !== undefined) {
        this.finishedMatchIds.delete(oldest);
      }
    }
  }

  private destroyMatchRuntime(match: ActiveOnlineMatch): void {
    if (match.loopTimer !== null) {
      clearInterval(match.loopTimer);
      match.loopTimer = null;
    }
    this.matchesById.delete(match.matchId);
    if (this.matchIdByRoomId.get(match.roomId) === match.matchId) {
      this.matchIdByRoomId.delete(match.roomId);
    }
    for (const slot of ['player1', 'player2'] as const) {
      match.slots[slot].controllingSocketId = null;
      match.slots[slot].connected = false;
      match.slots[slot].disconnectedAtMs = null;
      match.slots[slot].reconnectDeadlineMs = null;
      const uid = match.slots[slot].identity.userId;
      if (this.matchIdByUserId.get(uid) === match.matchId) {
        this.matchIdByUserId.delete(uid);
      }
    }
  }
}
