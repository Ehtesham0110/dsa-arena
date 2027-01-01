import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import {
  IDLE_INPUT,
  LEVEL_REWARD_MILESTONES,
  MAX_MATCH_HISTORY_RECORDS,
  containsPrivateMatchSecrets,
  createTrackConfig,
  getLevelProgress,
  getObstacleLaneOffsetX,
  getRotatingSweeperState,
  resolvePlatformEdgeAfterZ,
  resolvePlatformSurfaceAt,
} from '@dsa-arena/shared';
import type {
  PlayerId,
  PlayerInput,
  SanitizedOnlineMatchSnapshot,
  TrackConfig,
} from '@dsa-arena/shared';
import { createServerApp } from '../app';
import type { ServerBundle } from '../app';
import { connectDatabase, disconnectDatabase } from '../db/connection';
import { FriendshipModel } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { MatchHistoryModel } from '../models/MatchHistory';
import { ProgressionCreditModel } from '../models/ProgressionCredit';
import { UserModel } from '../models/User';
import { ONLINE_PUZZLE_POOL } from '../puzzles/onlinePuzzlePool';
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';
import {
  getUserProgression,
  recordOnlineMatch,
  recoverPendingProgressionCredits,
} from '../services/progressionService';
import type {
  AuthoritativeOnlineMatchInput,
  UserProgressionResponse,
} from '../services/progressionService';
import {
  OnlineMatchManager,
} from './OnlineMatchManager';
import type {
  MatchFinishedPayload,
  MatchInitPayload,
  MatchRematchStatePayload,
  RematchActionResult,
  StartMatchResult,
} from './OnlineMatchManager';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_prog_${Date.now()}`;
const TEST_MONGO_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

async function connectSocket(
  baseUrl: string,
  token: string,
  onConnectAttach?: (socket: Socket) => void,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    });
    onConnectAttach?.(socket);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Socket connection timed out'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}

function emitAck<T>(socket: Socket, event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Ack timeout for ${event}`)), 4000);
    const cb = (res: T) => {
      clearTimeout(timer);
      resolve(res);
    };
    if (payload === undefined) {
      socket.emit(event, cb);
    } else {
      socket.emit(event, payload, cb);
    }
  });
}

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function buildNavInput(
  snap: SanitizedOnlineMatchSnapshot,
  track: TrackConfig,
  slot: PlayerId,
): PlayerInput {
  const p = snap.players[slot];
  if (p.status !== 'RACING') return { ...IDLE_INPUT };
  const laneCenter = track.laneCenters[slot];
  let jump = false;
  let slide = false;
  let left = false;
  let right = false;

  for (const obs of track.obstacles) {
    if (obs.segmentIndex !== p.currentCheckpointIndex) continue;
    const dist = p.position.z - obs.z;
    if (dist < -(obs.depth / 2 + 0.45) || dist > 7.5) continue;

    if (obs.kind === 'STATIC_HURDLE' && dist >= 1.1 && dist <= 3.4 && p.isGrounded) {
      jump = true;
    } else if (
      obs.kind === 'OVERHEAD_BARRIER' &&
      dist >= -0.4 &&
      dist <= 4.2 &&
      p.isGrounded &&
      p.slideRemainingSeconds <= 0
    ) {
      slide = true;
    } else if (obs.kind === 'MOVING_BARRIER' && dist <= 6.5) {
      const obsX = laneCenter + getObstacleLaneOffsetX(obs, snap.elapsedSeconds + 0.25);
      const targetX =
        obsX >= laneCenter
          ? laneCenter - track.laneHalfWidth + 0.35
          : laneCenter + track.laneHalfWidth - 0.35;
      if (p.position.x > targetX + 0.08) left = true;
      else if (p.position.x < targetX - 0.08) right = true;
    } else if (obs.kind === 'ROTATING_SWEEPER') {
      const sweeper = getRotatingSweeperState(obs, snap.elapsedSeconds);
      const targetX = laneCenter + (obs.laneOffsetX >= 0 ? -0.92 : 0.92);
      if (p.position.x > targetX + 0.06) left = true;
      else if (p.position.x < targetX - 0.06) right = true;
      if (
        dist >= 1.9 &&
        dist <= 3.0 &&
        p.isGrounded &&
        sweeper.armMaxY <= sweeper.baseY + 1.05
      ) {
        jump = true;
      }
    }
  }

  const plat = resolvePlatformSurfaceAt(track, p.position.z, p.position.x, p.position.y, laneCenter);
  if (plat?.hasGapAfter) {
    const edgeZ = resolvePlatformEdgeAfterZ(plat, p.position.x);
    const distToGap = p.position.z - edgeZ;
    if (distToGap >= 0.25 && distToGap <= 1.05 && p.isGrounded && p.staggerRemainingSeconds <= 0) {
      jump = true;
      slide = false;
    }
  }

  if (!left && !right) {
    if (p.position.x > laneCenter + 0.25) left = true;
    else if (p.position.x < laneCenter - 0.25) right = true;
  }

  return {
    forward: true,
    slide,
    left,
    right,
    jump: slide ? false : jump,
  };
}

function findAnswerOptionIndices(puzzleId: string, shuffledOptions: readonly string[]) {
  const def = ONLINE_PUZZLE_POOL.find((p) => p.id === puzzleId);
  if (!def) {
    throw new Error(`Puzzle "${puzzleId}" not found in ONLINE_PUZZLE_POOL`);
  }
  const correctText = def.options[def.correctOptionIndex];
  const correctIdx = shuffledOptions.indexOf(correctText);
  const wrongIndices = shuffledOptions
    .map((_, i) => i)
    .filter((i) => i !== correctIdx);
  return { correctIdx, wrongIndices };
}

function makeSampleMatchInput(
  matchId: string,
  p1Id: string,
  p2Id: string,
  overrides?: Partial<AuthoritativeOnlineMatchInput>,
): AuthoritativeOnlineMatchInput {
  return {
    matchId,
    roomId: `room-${matchId}`,
    difficulty: 'medium',
    courseProfile: 'full',
    checkpointCount: 5,
    winnerSlot: 'player1',
    finishReason: 'RACE_FINISH',
    startedAt: new Date('2026-12-30T10:00:00.000Z'),
    completedAt: new Date('2026-12-30T10:02:00.000Z'),
    durationSeconds: 120,
    participants: [
      {
        userId: p1Id,
        username: 'Alpha',
        slot: 'player1',
        finishTimeSeconds: 120,
        gatesCleared: 5,
        questionsAttempted: 6,
        questionsCorrect: 5,
        heartsRemaining: 2,
        questionOutcomes: [
          {
            checkpointIndex: 0,
            puzzleId: 'srv-trace-easy-product',
            category: 'CODE_TRACING',
            topic: 'Loops & Conditionals',
            difficulty: 'easy',
            question: 'Q1',
            explanation: 'Exp 1',
            attempts: 2,
            correct: true,
            timedOutCount: 0,
          },
          {
            checkpointIndex: 1,
            puzzleId: 'srv-ds-med-trie-ops',
            category: 'DATA_STRUCTURES',
            topic: 'Strings',
            difficulty: 'medium',
            question: 'Q2',
            explanation: 'Exp 2',
            attempts: 1,
            correct: true,
            timedOutCount: 0,
          },
        ],
      },
      {
        userId: p2Id,
        username: 'Beta',
        slot: 'player2',
        finishTimeSeconds: null,
        gatesCleared: 2,
        questionsAttempted: 3,
        questionsCorrect: 2,
        heartsRemaining: 2,
        questionOutcomes: [
          {
            checkpointIndex: 0,
            puzzleId: 'srv-trace-easy-product',
            category: 'CODE_TRACING',
            topic: 'Loops & Conditionals',
            difficulty: 'easy',
            question: 'Q1',
            explanation: 'Exp 1',
            attempts: 2,
            correct: true,
            timedOutCount: 0,
          },
          {
            checkpointIndex: 1,
            puzzleId: 'srv-ds-med-trie-ops',
            category: 'DATA_STRUCTURES',
            topic: 'Strings',
            difficulty: 'medium',
            question: 'Q2',
            explanation: 'Exp 2',
            attempts: 1,
            correct: true,
            timedOutCount: 0,
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('Phase 2.4.2: Online Progression Persistence & Idempotency (MongoDB)', () => {
  let server: ServerBundle;
  let baseUrl: string;
  let fakeNowMs = 2_000_000;
  let trackSeedSeq = 7000;
  let puzzleSeedSeq = 80000;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    await connectDatabase(TEST_MONGO_URI);
    await Promise.all([
      UserModel.init(),
      FriendshipModel.init(),
      InvitationModel.init(),
      MatchHistoryModel.init(),
      ProgressionCreditModel.init(),
    ]);
    server = await createServerApp({
      port: 0,
      host: '127.0.0.1',
      mongoUri: TEST_MONGO_URI,
      corsOrigin: '*',
      sessionSecret: 'test-session-secret-phase242-32chars!!',
      nodeEnv: 'test',
      matchOptions: {
        now: () => fakeNowMs,
        countdownMs: 300,
        autoScheduleLoops: false,
        trackSeedFactory: () => {
          trackSeedSeq += 1;
          return trackSeedSeq;
        },
        puzzleSeedFactory: () => {
          puzzleSeedSeq += 19;
          return puzzleSeedSeq;
        },
      },
    });
    await server.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = server.app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    for (const s of openSockets.splice(0)) {
      s.close();
    }
    fakeNowMs = 2_000_000;
    server.matchManager.clear();
    await server.matchManager.flushPendingPersistence();
    server.roomManager.clear();
    server.presence.clear();
    server.rateLimiter.clear();
    await Promise.all([
      UserModel.deleteMany({}),
      FriendshipModel.deleteMany({}),
      InvitationModel.deleteMany({}),
      MatchHistoryModel.deleteMany({}),
      ProgressionCreditModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    for (const s of openSockets.splice(0)) {
      s.close();
    }
    if (server) {
      await server.close();
    }
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectDatabase();
  });

  async function createGuest(username: string): Promise<GuestAuthResponse> {
    const res = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as GuestAuthResponse;
  }

  async function fetchProgression(token: string): Promise<Response> {
    return fetch(`${baseUrl}/api/progression`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async function setupStartedRoomMatch(difficulty: 'easy' | 'medium' | 'hard' = 'medium') {
    const uniq = `${Date.now().toString(36).slice(-3)}_${Math.floor(Math.random() * 999)}`;
    const host = await createGuest(`H_${uniq}`);
    const guest = await createGuest(`G_${uniq}`);
    const hostSock = await connectSocket(baseUrl, host.token);
    const guestSock = await connectSocket(baseUrl, guest.token);
    openSockets.push(hostSock, guestSock);

    const createAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      hostSock,
      'room:create',
      { difficulty },
    );
    expect(createAck.ok).toBe(true);
    const roomId = createAck.room.roomId;

    const joinAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      guestSock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(joinAck.ok).toBe(true);

    const readyAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      guestSock,
      'room:set_ready',
      { ready: true },
    );
    expect(readyAck.ok).toBe(true);

    const p1InitPromise = waitForEvent<MatchInitPayload>(hostSock, 'match:init');
    const p2InitPromise = waitForEvent<MatchInitPayload>(guestSock, 'match:init');
    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      hostSock,
      'match:start',
    );
    expect(startAck.ok).toBe(true);
    const [initP1, initP2] = await Promise.all([p1InitPromise, p2InitPromise]);

    fakeNowMs += 350;
    server.matchManager.pumpMatch(startAck.match.matchId, fakeNowMs);

    return {
      roomId,
      matchId: startAck.match.matchId,
      host,
      guest,
      hostSock,
      guestSock,
      initP1,
      initP2,
    };
  }

  it('persists full 5-gate RACE_FINISH XP, stats, badges, history, and room level refresh without leaking secrets', async () => {
    const ctx = await setupStartedRoomMatch('medium');
    const track = createTrackConfig({
      checkpointCount: ctx.initP1.snapshot.checkpointCount,
      seed: ctx.initP1.trackSeed,
      courseProfile: ctx.initP1.courseProfile,
      difficulty: ctx.initP1.difficulty,
    });

    const p1FinPromise = waitForEvent<MatchFinishedPayload>(ctx.hostSock, 'match:finished');
    const p2FinPromise = waitForEvent<MatchFinishedPayload>(ctx.guestSock, 'match:finished');

    // Guest unlocks 1st gate? Keep guest stationary (0 gates) or let host finish all 5 gates
    for (let step = 0; step < 3000; step += 1) {
      if (server.matchManager.getMatchPhase(ctx.matchId) === null) break;
      const snap = server.matchManager.getMatchSnapshotForUser(ctx.matchId, ctx.host.user.userId);
      if (!snap) break;
      const p1 = snap.players.player1;
      if (p1.status === 'AT_CHECKPOINT' && p1.activePuzzle) {
        const { correctIdx } = findAnswerOptionIndices(p1.activePuzzle.id, p1.activePuzzle.options);
        await emitAck(ctx.hostSock, 'match:submit_answer', {
          matchId: ctx.matchId,
          optionIndex: correctIdx,
          checkpointIndex: p1.currentCheckpointIndex,
        });
      } else {
        server.matchManager.submitPlayerInput(
          ctx.host.user.userId,
          {
            matchId: ctx.matchId,
            seq: step + 1,
            input: buildNavInput(snap, track, 'player1'),
          },
          ctx.hostSock.id!,
        );
      }
      fakeNowMs += 34;
      server.matchManager.stepFixedTick(ctx.matchId);
    }

    const [p1Fin, p2Fin] = await Promise.all([p1FinPromise, p2FinPromise]);
    expect(p1Fin.finishReason).toBe('RACE_FINISH');
    expect(p1Fin.winnerId).toBe('player1');
    expect(containsPrivateMatchSecrets(p1Fin, { allowPostMatchDisclosures: true })).toBe(false);
    expect(containsPrivateMatchSecrets(p2Fin, { allowPostMatchDisclosures: true })).toBe(false);

    // Winner solved 5 gates (50) + completion (30) + victory (50) = 130 XP -> Level 2 + badge-starter
    expect(p1Fin.progression?.outcome).toBe('WIN');
    expect(p1Fin.progression?.xpBreakdown).toEqual({
      correctAnswerXp: 50,
      completionXp: 30,
      victoryBonusXp: 50,
      totalXp: 130,
    });
    expect(p1Fin.progression?.newTotalXp).toBe(130);
    expect(p1Fin.progression?.previousLevel).toBe(1);
    expect(p1Fin.progression?.newLevel).toBe(2);
    expect(p1Fin.progression?.leveledUp).toBe(true);
    expect(p1Fin.progression?.unlockedBadges).toContain('badge-starter');
    expect(p1Fin.progression?.userId).toBe(ctx.host.user.userId);
    expect(JSON.stringify(p1Fin.progression)).not.toContain(ctx.guest.user.userId);
    expect(JSON.stringify(p2Fin.progression)).not.toContain(ctx.host.user.userId);

    // Loser cleared 0 gates -> 0 XP, LOSS, stayed Level 1
    expect(p2Fin.progression?.outcome).toBe('LOSS');
    expect(p2Fin.progression?.xpBreakdown).toEqual({
      correctAnswerXp: 0,
      completionXp: 0,
      victoryBonusXp: 0,
      totalXp: 0,
    });
    expect(p2Fin.progression?.newTotalXp).toBe(0);
    expect(p2Fin.progression?.userId).toBe(ctx.guest.user.userId);

    // RoomManager participant level updated to Level 2
    const roomAfter = server.roomManager.getRoomById(ctx.roomId);
    expect(roomAfter?.slots.player1?.level).toBe(2);
    expect(roomAfter?.slots.player2?.level).toBe(1);

    // Verify MongoDB persistence directly
    const [hostDb, guestDb, histDb] = await Promise.all([
      UserModel.findOne({ userId: ctx.host.user.userId }).lean(),
      UserModel.findOne({ userId: ctx.guest.user.userId }).lean(),
      MatchHistoryModel.findOne({ matchId: ctx.matchId }).lean(),
    ]);
    expect(hostDb?.totalXp).toBe(130);
    expect(hostDb?.stats).toMatchObject({
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 5,
      totalQuestionsAttempted: 5,
      totalCorrectAnswers: 5,
    });
    expect(hostDb?.unlockedBadges).toEqual(['badge-starter']);
    expect(guestDb?.totalXp).toBe(0);
    expect(guestDb?.stats.losses).toBe(1);

    expect(histDb?.winnerUserId).toBe(ctx.host.user.userId);
    expect(histDb?.finishReason).toBe('RACE_FINISH');
    expect(histDb?.participants).toHaveLength(2);
    expect(histDb?.participants.every((p) => p.xpCredited && p.xpCreditState === 'CREDITED')).toBe(
      true,
    );
    expect(histDb?.participants[0].questionOutcomes).toHaveLength(5);

    // Verify GET /api/progression reflects authoritative state & protects privacy
    const hostProgRes = await fetchProgression(ctx.host.token);
    expect(hostProgRes.status).toBe(200);
    const hostProg = (await hostProgRes.json()) as UserProgressionResponse;
    expect(hostProg.user.level).toBe(2);
    expect(hostProg.levelProgress).toEqual(getLevelProgress(130));
    expect(hostProg.history).toHaveLength(1);
    expect(hostProg.history[0].xpAwarded).toBe(130);
    expect(hostProg.learning.trackedMatches).toBe(1);
    expect(JSON.stringify(hostProg)).not.toContain('recentRewardedMatchIds');
    expect(JSON.stringify(hostProg)).not.toContain('xpCreditState');
    expect(JSON.stringify(hostProg)).not.toContain('sessionTokenHash');
  });

  it('persists simultaneous DRAW, explicit room:leave forfeit, disconnect grace forfeit, and mutual disconnect draw cleanly', async () => {
    // 1. Simultaneous elimination DRAW
    const drawCtx = await setupStartedRoomMatch('easy');
    const trackDraw = createTrackConfig({
      checkpointCount: drawCtx.initP1.snapshot.checkpointCount,
      seed: drawCtx.initP1.trackSeed,
      courseProfile: drawCtx.initP1.courseProfile,
      difficulty: drawCtx.initP1.difficulty,
    });

    // Advance both players to gate 0
    for (let s = 0; s < 2000; s += 1) {
      const snap = server.matchManager.getMatchSnapshotForUser(drawCtx.matchId, drawCtx.host.user.userId);
      if (!snap) break;
      if (snap.players.player1.status === 'AT_CHECKPOINT' && snap.players.player2.status === 'AT_CHECKPOINT') {
        break;
      }
      if (snap.players.player1.status === 'RACING') {
        server.matchManager.submitPlayerInput(
          drawCtx.host.user.userId,
          { matchId: drawCtx.matchId, seq: s + 1, input: buildNavInput(snap, trackDraw, 'player1') },
          drawCtx.hostSock.id!,
        );
      }
      if (snap.players.player2.status === 'RACING') {
        server.matchManager.submitPlayerInput(
          drawCtx.guest.user.userId,
          { matchId: drawCtx.matchId, seq: s + 1, input: buildNavInput(snap, trackDraw, 'player2') },
          drawCtx.guestSock.id!,
        );
      }
      fakeNowMs += 34;
      server.matchManager.stepFixedTick(drawCtx.matchId);
    }

    // Both miss 3 distinct wrong options -> cooldown 0.75s between 1st & 2nd, simultaneous 3rd -> DRAW
    const snapP1Init = server.matchManager.getMatchSnapshotForUser(drawCtx.matchId, drawCtx.host.user.userId)!;
    const snapP2Init = server.matchManager.getMatchSnapshotForUser(drawCtx.matchId, drawCtx.guest.user.userId)!;
    const w1List = findAnswerOptionIndices(
      snapP1Init.players.player1.activePuzzle!.id,
      snapP1Init.players.player1.activePuzzle!.options,
    ).wrongIndices;
    const w2List = findAnswerOptionIndices(
      snapP2Init.players.player2.activePuzzle!.id,
      snapP2Init.players.player2.activePuzzle!.options,
    ).wrongIndices;

    for (let round = 0; round < 3; round += 1) {
      const w1 = w1List[round];
      const w2 = w2List[round];

      if (round === 2) {
        const dP1Fin = waitForEvent<MatchFinishedPayload>(drawCtx.hostSock, 'match:finished');
        const dP2Fin = waitForEvent<MatchFinishedPayload>(drawCtx.guestSock, 'match:finished');
        const [a1, a2] = await Promise.all([
          emitAck<{ ok: boolean }>(drawCtx.hostSock, 'match:submit_answer', {
            matchId: drawCtx.matchId,
            optionIndex: w1,
            checkpointIndex: 0,
          }),
          emitAck<{ ok: boolean }>(drawCtx.guestSock, 'match:submit_answer', {
            matchId: drawCtx.matchId,
            optionIndex: w2,
            checkpointIndex: 0,
          }),
        ]);
        expect(a1.ok).toBe(true);
        expect(a2.ok).toBe(true);
        fakeNowMs += 34;
        server.matchManager.stepFixedTick(drawCtx.matchId);
        const [f1, f2] = await Promise.all([dP1Fin, dP2Fin]);
        expect(f1.finishReason).toBe('DRAW');
        expect(f1.winnerId).toBeNull();
        expect(f1.progression?.outcome).toBe('DRAW');
        expect(f2.progression?.outcome).toBe('DRAW');
        expect(f1.progression?.xpBreakdown).toEqual({
          correctAnswerXp: 0,
          completionXp: 30,
          victoryBonusXp: 0,
          totalXp: 30,
        });
        expect(f2.progression?.xpBreakdown.totalXp).toBe(30);
      } else {
        const [a1, a2] = await Promise.all([
          emitAck<{ ok: boolean }>(drawCtx.hostSock, 'match:submit_answer', {
            matchId: drawCtx.matchId,
            optionIndex: w1,
            checkpointIndex: 0,
          }),
          emitAck<{ ok: boolean }>(drawCtx.guestSock, 'match:submit_answer', {
            matchId: drawCtx.matchId,
            optionIndex: w2,
            checkpointIndex: 0,
          }),
        ]);
        expect(a1.ok).toBe(true);
        expect(a2.ok).toBe(true);
        for (let i = 0; i < 30; i += 1) {
          fakeNowMs += 34;
          server.matchManager.stepFixedTick(drawCtx.matchId);
        }
      }
    }
    const drawHost = await UserModel.findOne({ userId: drawCtx.host.user.userId }).lean();
    const drawGuest = await UserModel.findOne({ userId: drawCtx.guest.user.userId }).lean();
    expect(drawHost?.stats.draws).toBe(1);
    expect(drawGuest?.stats.draws).toBe(1);
    expect(drawHost?.totalXp).toBe(30);
    expect(drawGuest?.totalXp).toBe(30);

    // 2. Explicit room:leave forfeit -> winner & leaving loser BOTH persisted in MongoDB
    const leaveCtx = await setupStartedRoomMatch('medium');
    const hostWinPromise = waitForEvent<MatchFinishedPayload>(leaveCtx.hostSock, 'match:finished');
    const leaveAck = await emitAck<{ ok: boolean }>(leaveCtx.guestSock, 'room:leave');
    expect(leaveAck.ok).toBe(true);
    const leaveFin = await hostWinPromise;
    expect(leaveFin.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(leaveFin.winnerId).toBe('player1');
    expect(leaveFin.progression?.xpBreakdown.totalXp).toBe(80); // 30 completion + 50 victory

    // Calling duplicate forfeit after finish must return false & never re-award XP
    expect(server.matchManager.forfeitMatchByLeave(leaveCtx.roomId, leaveCtx.guest.user.userId)).toBe(false);
    await server.matchManager.flushPendingPersistence();

    const [leaveHostProg, leaveGuestProg] = await Promise.all([
      getUserProgression(leaveCtx.host.user.userId),
      getUserProgression(leaveCtx.guest.user.userId),
    ]);
    expect(leaveHostProg.stats.wins).toBe(1);
    expect(leaveHostProg.user.totalXp).toBe(80);
    expect(leaveGuestProg.stats.losses).toBe(1);
    expect(leaveGuestProg.user.totalXp).toBe(0);
    expect(leaveGuestProg.history[0].result).toBe('LOSS');
    expect(leaveGuestProg.history[0].finishReason).toBe('DISCONNECT_FORFEIT');

    // 3. Disconnect grace-period forfeit (single & mutual disconnect)
    const graceCtx = await setupStartedRoomMatch('medium');
    const hostGraceFin = waitForEvent<MatchFinishedPayload>(graceCtx.hostSock, 'match:finished');
    expect(
      server.matchManager.handlePlayerDisconnect(graceCtx.guest.user.userId, graceCtx.guestSock.id!),
    ).toBe(true);
    fakeNowMs += 30_500;
    expect(server.matchManager.pumpMatch(graceCtx.matchId, fakeNowMs)).toBe(true);
    // Duplicate pump/finish after completion does nothing
    expect(server.matchManager.pumpMatch(graceCtx.matchId, fakeNowMs + 100)).toBe(false);
    const graceFin = await hostGraceFin;
    expect(graceFin.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(graceFin.winnerId).toBe('player1');
    await server.matchManager.flushPendingPersistence();

    const graceGuestProg = await getUserProgression(graceCtx.guest.user.userId);
    expect(graceGuestProg.stats.losses).toBe(1);
    expect(graceGuestProg.history).toHaveLength(1);

    // Mutual disconnect expiry -> winnerId null -> DRAW (+30 completion XP for both)
    const mutCtx = await setupStartedRoomMatch('hard');
    expect(
      server.matchManager.handlePlayerDisconnect(mutCtx.host.user.userId, mutCtx.hostSock.id!),
    ).toBe(true);
    expect(
      server.matchManager.handlePlayerDisconnect(mutCtx.guest.user.userId, mutCtx.guestSock.id!),
    ).toBe(true);
    fakeNowMs += 30_500;
    expect(server.matchManager.pumpMatch(mutCtx.matchId, fakeNowMs)).toBe(true);
    await server.matchManager.flushPendingPersistence();

    const [mutP1, mutP2] = await Promise.all([
      getUserProgression(mutCtx.host.user.userId),
      getUserProgression(mutCtx.guest.user.userId),
    ]);
    expect(mutP1.stats.draws).toBe(1);
    expect(mutP2.stats.draws).toBe(1);
    expect(mutP1.user.totalXp).toBe(30);
    expect(mutP2.user.totalXp).toBe(30);
  });

  it('enforces database-level per-participant idempotency across duplicate calls, >200-ID rollover, concurrency, and partial failures', async () => {
    const p1 = await createGuest('IdemP1');
    const p2 = await createGuest('IdemP2');
    const matchInput = makeSampleMatchInput('match-idem-1', p1.user.userId, p2.user.userId);

    // 1. Simulate partial failure AFTER player1 is credited and BEFORE player2
    await expect(
      recordOnlineMatch(matchInput, {
        beforeCreditSlot(slot) {
          if (slot === 'player2') {
            throw new Error('Simulated DB interruption before player2 credit');
          }
        },
      }),
    ).rejects.toThrow(/Simulated DB interruption/);

    // Verify player1 IS credited and persisted while player2 remains uncredited
    const afterPartialP1 = await UserModel.findOne({ userId: p1.user.userId }).lean();
    const afterPartialP2 = await UserModel.findOne({ userId: p2.user.userId }).lean();
    const afterPartialHist = await MatchHistoryModel.findOne({ matchId: 'match-idem-1' }).lean();
    expect(afterPartialP1?.totalXp).toBe(130); // 5*10 + 30 + 50
    expect(afterPartialP1?.stats.wins).toBe(1);
    expect(afterPartialP2?.totalXp).toBe(0);
    expect(afterPartialP2?.stats.losses).toBe(0);
    expect(afterPartialHist?.participants[0].xpCredited).toBe(true);
    expect(afterPartialHist?.participants[1].xpCredited).toBe(false);
    expect(afterPartialHist?.participants[1].xpCreditState).toBe('PENDING');

    // 2. Retry completes player2 ONLY without re-crediting player1
    const retryRes = await recordOnlineMatch(matchInput);
    expect(retryRes.participants.player1.alreadyCredited).toBe(true);
    expect(retryRes.participants.player1.credited).toBe(false);
    expect(retryRes.participants.player2.alreadyCredited).toBe(false);
    expect(retryRes.participants.player2.credited).toBe(true);

    const afterRetryP1 = await UserModel.findOne({ userId: p1.user.userId }).lean();
    const afterRetryP2 = await UserModel.findOne({ userId: p2.user.userId }).lean();
    expect(afterRetryP1?.totalXp).toBe(130);
    expect(afterRetryP1?.stats.totalMatches).toBe(1);
    expect(afterRetryP2?.totalXp).toBe(20); // LOSS: 2*10 correct answers
    expect(afterRetryP2?.stats.losses).toBe(1);

    // 3. Roll over >200 IDs in User.recentRewardedMatchIds so 'match-idem-1' is no longer in the cache;
    // MatchHistory's permanent xpCredited flag must still reject duplicate credits
    const fillerIds = Array.from({ length: 205 }, (_, i) => `filler-${i}`);
    await UserModel.updateOne(
      { userId: p1.user.userId },
      { $set: { recentRewardedMatchIds: fillerIds } },
    );
    const dupAfterRollover = await recordOnlineMatch(matchInput);
    expect(dupAfterRollover.alreadyRecorded).toBe(true);
    const p1StillSame = await UserModel.findOne({ userId: p1.user.userId }).lean();
    expect(p1StillSame?.totalXp).toBe(130);
    expect(p1StillSame?.stats.totalMatches).toBe(1);

    // 4. Concurrent recordOnlineMatch calls for a brand new matchId must award XP once
    const concInput = makeSampleMatchInput('match-concurrent-1', p1.user.userId, p2.user.userId);
    const [concA, concB] = await Promise.all([
      recordOnlineMatch(concInput),
      recordOnlineMatch(concInput),
    ]);
    const p1Credits = [concA.participants.player1.credited, concB.participants.player1.credited].filter(
      Boolean,
    );
    const p2Credits = [concA.participants.player2.credited, concB.participants.player2.credited].filter(
      Boolean,
    );
    expect(p1Credits).toHaveLength(1);
    expect(p2Credits).toHaveLength(1);

    const finalP1 = await UserModel.findOne({ userId: p1.user.userId }).lean();
    const finalP2 = await UserModel.findOne({ userId: p2.user.userId }).lean();
    expect(finalP1?.totalXp).toBe(260);
    expect(finalP1?.stats.totalMatches).toBe(2);
    expect(finalP2?.totalXp).toBe(40);
    expect(finalP2?.stats.totalMatches).toBe(2);
  });

  it('tracks reconnect-before-finish as one match and awards rematch as a distinct record and XP grant', async () => {
    const ctx = await setupStartedRoomMatch('easy');

    // Guest disconnects mid-match and reconnects on a fresh socket
    const p2SocketBefore = ctx.guestSock;
    p2SocketBefore.close();
    await new Promise((r) => setTimeout(r, 40));

    let recInitPromise!: Promise<MatchInitPayload>;
    const reconnectedSock = await connectSocket(baseUrl, ctx.guest.token, (sock) => {
      recInitPromise = waitForEvent<MatchInitPayload>(sock, 'match:init');
    });
    openSockets.push(reconnectedSock);
    const recInit = await recInitPromise;
    expect(recInit.matchId).toBe(ctx.matchId);

    // Guest forfeits via 3 wrong answers to end Match 1 quickly (host wins ELIMINATION: 0+30+50 = 80 XP)
    const track1 = createTrackConfig({
      checkpointCount: ctx.initP1.snapshot.checkpointCount,
      seed: ctx.initP1.trackSeed,
      courseProfile: ctx.initP1.courseProfile,
      difficulty: ctx.initP1.difficulty,
    });
    for (let s = 0; s < 2000; s += 1) {
      const snap = server.matchManager.getMatchSnapshotForUser(ctx.matchId, ctx.guest.user.userId);
      if (!snap) break;
      if (snap.players.player2.status === 'AT_CHECKPOINT') break;
      server.matchManager.submitPlayerInput(
        ctx.guest.user.userId,
        { matchId: ctx.matchId, seq: s + 10, input: buildNavInput(snap, track1, 'player2') },
        reconnectedSock.id!,
      );
      fakeNowMs += 34;
      server.matchManager.stepFixedTick(ctx.matchId);
    }

    const snapAtGate = server.matchManager.getMatchSnapshotForUser(ctx.matchId, ctx.guest.user.userId)!;
    const wrongList = findAnswerOptionIndices(
      snapAtGate.players.player2.activePuzzle!.id,
      snapAtGate.players.player2.activePuzzle!.options,
    ).wrongIndices;
    const fin1HostPromise = waitForEvent<MatchFinishedPayload>(ctx.hostSock, 'match:finished');
    const fin1GuestPromise = waitForEvent<MatchFinishedPayload>(reconnectedSock, 'match:finished');
    for (let r = 0; r < 3; r += 1) {
      const ack = await emitAck<{ ok: boolean }>(reconnectedSock, 'match:submit_answer', {
        matchId: ctx.matchId,
        optionIndex: wrongList[r],
        checkpointIndex: 0,
      });
      expect(ack.ok).toBe(true);
      if (r < 2) {
        for (let k = 0; k < 30; k += 1) {
          fakeNowMs += 34;
          server.matchManager.stepFixedTick(ctx.matchId);
        }
      } else {
        fakeNowMs += 34;
        server.matchManager.stepFixedTick(ctx.matchId);
      }
    }
    const [fin1Host] = await Promise.all([fin1HostPromise, fin1GuestPromise]);
    expect(fin1Host.progression?.newTotalXp).toBe(80);

    // Vote rematch -> launches fresh Match 2
    const m2HostInitPromise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const m2GuestInitPromise = waitForEvent<MatchInitPayload>(reconnectedSock, 'match:init');
    const reqAck = await emitAck<{ ok: boolean; rematch: MatchRematchStatePayload }>(
      ctx.hostSock,
      'match:rematch_request',
      { matchId: ctx.matchId },
    );
    expect(reqAck.ok).toBe(true);
    const acceptAck = await emitAck<{ ok: boolean; rematch: MatchRematchStatePayload } & RematchActionResult>(
      reconnectedSock,
      'match:rematch_respond',
      { matchId: ctx.matchId, action: 'ACCEPT' },
    );
    expect(acceptAck.ok).toBe(true);
    const [m2HostInit] = await Promise.all([m2HostInitPromise, m2GuestInitPromise]);
    expect(m2HostInit.matchId).not.toBe(ctx.matchId);

    fakeNowMs += 350;
    server.matchManager.pumpMatch(m2HostInit.matchId, fakeNowMs);
    // Guest forfeits Match 2 by leaving -> host gets another 80 XP (total 160 -> Level 2 + badge)
    const fin2Promise = waitForEvent<MatchFinishedPayload>(ctx.hostSock, 'match:finished');
    await emitAck(reconnectedSock, 'room:leave');
    const fin2 = await fin2Promise;
    expect(fin2.progression?.previousTotalXp).toBe(80);
    expect(fin2.progression?.newTotalXp).toBe(160);
    expect(fin2.progression?.leveledUp).toBe(true);
    expect(fin2.progression?.unlockedBadges).toContain('badge-starter');

    const hostProg = await getUserProgression(ctx.host.user.userId);
    expect(hostProg.stats.totalMatches).toBe(2);
    expect(hostProg.stats.wins).toBe(2);
    expect(hostProg.history).toHaveLength(2);
    expect(new Set(hostProg.history.map((h) => h.matchId)).size).toBe(2);
  });

  it('rejects unauthorized GET /api/progression, returns empty state for new guests, enforces 100-record cap, and handles multi-badge levels', async () => {
    // 1. Unauthorized checks
    const noAuth = await fetch(`${baseUrl}/api/progression`);
    expect(noAuth.status).toBe(401);
    const badAuth = await fetchProgression('invalid.token.value');
    expect(badAuth.status).toBe(401);

    // 2. Empty state for new guest
    const rookie = await createGuest('RookieOne');
    const emptyRes = await fetchProgression(rookie.token);
    expect(emptyRes.status).toBe(200);
    const emptyJson = (await emptyRes.json()) as UserProgressionResponse;
    expect(emptyJson.user.totalXp).toBe(0);
    expect(emptyJson.user.level).toBe(1);
    expect(emptyJson.stats).toEqual({
      totalMatches: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      totalGatesCleared: 0,
      totalQuestionsAttempted: 0,
      totalCorrectAnswers: 0,
      accuracyPercent: null,
    });
    expect(emptyJson.unlockedBadges).toEqual([]);
    expect(emptyJson.history).toEqual([]);

    // 3. Bulk-seed 105 historical matches in MongoDB -> GET /api/progression caps at newest 100, retains lifetime stats & badges
    const pA = await createGuest('CapRunnerA');
    const pB = await createGuest('CapRunnerB');
    const baseTime = Date.UTC(2026, 11, 1, 0, 0, 0);
    const totalMatches = MAX_MATCH_HISTORY_RECORDS + 5;
    const totalXpA = totalMatches * 130;
    const totalXpB = totalMatches * 20;
    const xpBreakdownWin = {
      correctAnswerXp: 50,
      completionXp: 30,
      victoryBonusXp: 50,
      totalXp: 130,
    };
    const xpBreakdownLoss = {
      correctAnswerXp: 20,
      completionXp: 0,
      victoryBonusXp: 0,
      totalXp: 20,
    };

    const sampleOutcomes = makeSampleMatchInput(
      'template',
      pA.user.userId,
      pB.user.userId,
    ).participants[0].questionOutcomes;

    await MatchHistoryModel.insertMany(
      Array.from({ length: totalMatches }, (_, i) => ({
        matchId: `cap-match-${String(i).padStart(3, '0')}`,
        roomId: `room-cap-${i}`,
        mode: 'ONLINE_HUMAN' as const,
        difficulty: 'medium' as const,
        courseProfile: 'full' as const,
        checkpointCount: 5,
        winnerUserId: pA.user.userId,
        winnerSlot: 'player1' as const,
        finishReason: 'RACE_FINISH' as const,
        endReason: 'FINISHED' as const,
        durationSeconds: 120,
        startedAt: new Date(baseTime + i * 60_000 - 30_000),
        completedAt: new Date(baseTime + i * 60_000),
        participants: [
          {
            userId: pA.user.userId,
            username: 'CapRunnerA',
            slot: 'player1' as const,
            outcome: 'WIN' as const,
            finishTimeSeconds: 120,
            gatesCleared: 5,
            questionsAttempted: 6,
            questionsCorrect: 5,
            heartsRemaining: 2,
            xpAwarded: 130,
            xpBreakdown: xpBreakdownWin,
            xpCredited: true,
            xpCreditState: 'CREDITED' as const,
            xpCreditClaimedAt: new Date(baseTime + i * 60_000),
            questionOutcomes: [...sampleOutcomes],
          },
          {
            userId: pB.user.userId,
            username: 'CapRunnerB',
            slot: 'player2' as const,
            outcome: 'LOSS' as const,
            finishTimeSeconds: null,
            gatesCleared: 2,
            questionsAttempted: 3,
            questionsCorrect: 2,
            heartsRemaining: 2,
            xpAwarded: 20,
            xpBreakdown: xpBreakdownLoss,
            xpCredited: true,
            xpCreditState: 'CREDITED' as const,
            xpCreditClaimedAt: new Date(baseTime + i * 60_000),
            questionOutcomes: [...sampleOutcomes],
          },
        ],
      })),
    );
    await Promise.all([
      UserModel.updateOne(
        { userId: pA.user.userId },
        {
          $set: {
            totalXp: totalXpA,
            unlockedBadges: LEVEL_REWARD_MILESTONES.map((m) => m.rewardKey),
            stats: {
              totalMatches,
              wins: totalMatches,
              losses: 0,
              draws: 0,
              totalGatesCleared: totalMatches * 5,
              totalQuestionsAttempted: totalMatches * 6,
              totalCorrectAnswers: totalMatches * 5,
            },
          },
        },
      ),
      UserModel.updateOne(
        { userId: pB.user.userId },
        {
          $set: {
            totalXp: totalXpB,
            stats: {
              totalMatches,
              wins: 0,
              losses: totalMatches,
              draws: 0,
              totalGatesCleared: totalMatches * 2,
              totalQuestionsAttempted: totalMatches * 3,
              totalCorrectAnswers: totalMatches * 2,
            },
          },
        },
      ),
    ]);

    const resA = await fetchProgression(pA.token);
    expect(resA.status).toBe(200);
    const jsonA = (await resA.json()) as UserProgressionResponse;
    expect(jsonA.history).toHaveLength(MAX_MATCH_HISTORY_RECORDS);
    expect(jsonA.history[0].matchId).toBe('cap-match-104');
    expect(jsonA.history[99].matchId).toBe('cap-match-005');
    expect(jsonA.stats.totalMatches).toBe(105);
    expect(jsonA.stats.wins).toBe(105);
    expect(jsonA.user.totalXp).toBe(105 * 130);
    expect(jsonA.levelProgress).toEqual(getLevelProgress(105 * 130));
    expect(jsonA.unlockedBadges).toEqual(
      LEVEL_REWARD_MILESTONES.map((m) => m.rewardKey),
    );
    expect(jsonA.learning.legacyUnclassifiedMatches).toBe(5);
  });

  it('survives database persistence errors without crashing OnlineMatchManager or withholding match:finished', async () => {
    let capturedError: unknown = null;
    const emitted: MatchFinishedPayload[] = [];
    let nowMs = 5_000_000;
    const manager = new OnlineMatchManager({
      now: () => nowMs,
      countdownMs: 0,
      reconnectGraceMs: 1000,
      autoScheduleLoops: false,
      onMatchPersist: async () => {
        throw new Error('MongoDB temporarily unavailable');
      },
      onPersistenceError: (err) => {
        capturedError = err;
      },
    });
    manager.setEmitter({
      emitMatchInit() {},
      emitMatchState() {},
      emitMatchFinished(_uid, payload) {
        emitted.push(payload);
      },
    });

    const room: RoomSnapshot = {
      roomId: 'resilience-room',
      roomCode: 'RES123',
      hostUserId: 'u1',
      difficulty: 'medium',
      status: 'READY',
      capacity: 2,
      participants: [
        {
          userId: 'u1',
          username: 'One',
          friendCode: 'DSA-RES001',
          level: 1,
          appearance: {
            primaryColor: '#2563eb',
            accentColor: '#67e8f9',
            visorColor: '#0f172a',
            accessory: 'none',
          },
          slot: 'player1',
          isHost: true,
          isReady: true,
        },
        {
          userId: 'u2',
          username: 'Two',
          friendCode: 'DSA-RES002',
          level: 1,
          appearance: {
            primaryColor: '#2563eb',
            accentColor: '#67e8f9',
            visorColor: '#0f172a',
            accessory: 'none',
          },
          slot: 'player2',
          isHost: false,
          isReady: true,
        },
      ],
      slots: {
        player1: {
          userId: 'u1',
          username: 'One',
          friendCode: 'DSA-RES001',
          level: 1,
          appearance: {
            primaryColor: '#2563eb',
            accentColor: '#67e8f9',
            visorColor: '#0f172a',
            accessory: 'none',
          },
          slot: 'player1',
          isHost: true,
          isReady: true,
        },
        player2: {
          userId: 'u2',
          username: 'Two',
          friendCode: 'DSA-RES002',
          level: 1,
          appearance: {
            primaryColor: '#2563eb',
            accentColor: '#67e8f9',
            visorColor: '#0f172a',
            accessory: 'none',
          },
          slot: 'player2',
          isHost: false,
          isReady: true,
        },
      },
    };

    manager.startMatchForRoom(room, 'u1', room.roomId, { player1: 's1', player2: 's2' });
    expect(manager.forfeitMatchByLeave(room.roomId, 'u2')).toBe(true);
    await manager.flushPendingPersistence();

    expect(manager.getActiveMatchCount()).toBe(0);
    expect(capturedError).toBeInstanceOf(Error);
    expect(emitted).toHaveLength(2);
    expect(emitted[0].progression).toBeNull();
    expect(emitted[1].progression).toBeNull();
  });

  it('survives crash AFTER User increment BEFORE MatchHistory finalization, >200 match cache eviction, and stale claim recovery without double credit', async () => {
    const p1 = await createGuest('CrashP1');
    const p2 = await createGuest('CrashP2');
    const crashedMatch = makeSampleMatchInput('crash-match-1', p1.user.userId, p2.user.userId);

    // 1. Increment player1 User XP/stats, then simulate crash BEFORE ProgressionCredit/MatchHistory finalization
    await expect(
      recordOnlineMatch(crashedMatch, {
        afterUserIncrementBeforeFinalize(slot) {
          if (slot === 'player1') {
            throw new Error('Simulated SIGKILL right after User.$inc');
          }
        },
      }),
    ).rejects.toThrow(/Simulated SIGKILL/);

    // Verify User XP/stats WERE incremented & creditedMatchIds permanently recorded the match
    const p1AfterCrash = await UserModel.findOne({ userId: p1.user.userId })
      .select('+creditedMatchIds +recentRewardedMatchIds')
      .lean();
    expect(p1AfterCrash?.totalXp).toBe(130);
    expect(p1AfterCrash?.stats).toEqual({
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 5,
      totalQuestionsAttempted: 6,
      totalCorrectAnswers: 5,
    });
    expect(p1AfterCrash?.creditedMatchIds).toContain('crash-match-1');

    // Simulate hard crash lock: leave ProgressionCredit + MatchHistory stuck in CLAIMED / IN_FLIGHT (older than staleClaimMs)
    const staleDate = new Date(Date.now() - 120_000);
    await ProgressionCreditModel.updateOne(
      { userId: p1.user.userId, matchId: 'crash-match-1' },
      { $set: { status: 'CLAIMED', claimToken: 'dead-worker-token', claimedAt: staleDate, credited: false } },
    );
    await MatchHistoryModel.updateOne(
      { matchId: 'crash-match-1', 'participants.userId': p1.user.userId },
      { $set: { 'participants.$.xpCreditState': 'IN_FLIGHT', 'participants.$.xpCreditClaimedAt': staleDate, 'participants.$.xpCredited': false } },
    );

    // 2. Process 205 subsequent real matches through recordOnlineMatch (in parallel batches)
    // so 'crash-match-1' is naturally evicted from recentRewardedMatchIds
    const baseTime = Date.UTC(2026, 11, 2, 0, 0, 0);
    const BATCH_SIZE = 55;
    for (let start = 0; start < 205; start += BATCH_SIZE) {
      const end = Math.min(205, start + BATCH_SIZE);
      const batch: Promise<unknown>[] = [];
      for (let i = start; i < end; i += 1) {
        batch.push(
          recordOnlineMatch(
            makeSampleMatchInput(`sub-match-${i}`, p1.user.userId, p2.user.userId, {
              completedAt: new Date(baseTime + i * 1000),
              startedAt: new Date(baseTime + i * 1000 - 500),
            }),
          ),
        );
      }
      await Promise.all(batch);
    }

    const p1BeforeRetry = await UserModel.findOne({ userId: p1.user.userId })
      .select('+creditedMatchIds +recentRewardedMatchIds')
      .lean();
    expect(p1BeforeRetry?.recentRewardedMatchIds).not.toContain('crash-match-1');
    expect(p1BeforeRetry?.creditedMatchIds).toContain('crash-match-1');
    expect(p1BeforeRetry?.totalXp).toBe(206 * 130); // 1 crashed + 205 subsequent

    // 3. Recover stale pending credits -> finalizes P1 WITHOUT double increment AND credits P2 independently
    const recSummary = await recoverPendingProgressionCredits({ staleClaimMs: 60_000 });
    expect(recSummary.scannedMatches).toBeGreaterThanOrEqual(1);
    expect(recSummary.finalizedMatches).toBe(1);

    // Also invoke recordOnlineMatch again directly on the recovered match (plus altered summary values -> immutable!)
    const retryDirect = await recordOnlineMatch(
      makeSampleMatchInput('crash-match-1', p1.user.userId, p2.user.userId, {
        winnerSlot: 'player2',
      }),
    );
    expect(retryDirect.alreadyRecorded).toBe(true);
    expect(retryDirect.participants.player1.xpBreakdown.totalXp).toBe(130);

    const p1Final = await UserModel.findOne({ userId: p1.user.userId })
      .select('+creditedMatchIds')
      .lean();
    const p2Final = await UserModel.findOne({ userId: p2.user.userId })
      .select('+creditedMatchIds')
      .lean();

    expect(p1Final?.totalXp).toBe(206 * 130);
    expect(p1Final?.stats).toEqual({
      totalMatches: 206,
      wins: 206,
      losses: 0,
      draws: 0,
      totalGatesCleared: 206 * 5,
      totalQuestionsAttempted: 206 * 6,
      totalCorrectAnswers: 206 * 5,
    });
    expect(p1Final?.creditedMatchIds).toHaveLength(206);
    expect(p1Final?.creditedMatchIds).toContain('crash-match-1');

    expect(p2Final?.totalXp).toBe(206 * 20);
    expect(p2Final?.stats).toEqual({
      totalMatches: 206,
      wins: 0,
      losses: 206,
      draws: 0,
      totalGatesCleared: 206 * 2,
      totalQuestionsAttempted: 206 * 3,
      totalCorrectAnswers: 206 * 2,
    });
    expect(p2Final?.creditedMatchIds).toHaveLength(206);
    expect(p2Final?.creditedMatchIds).toContain('crash-match-1');

    const [creditP1, creditP2, histDoc] = await Promise.all([
      ProgressionCreditModel.findOne({ userId: p1.user.userId, matchId: 'crash-match-1' }).lean(),
      ProgressionCreditModel.findOne({ userId: p2.user.userId, matchId: 'crash-match-1' }).lean(),
      MatchHistoryModel.findOne({ matchId: 'crash-match-1' }).lean(),
    ]);
    expect(creditP1?.credited).toBe(true);
    expect(creditP1?.status).toBe('CREDITED');
    expect(creditP2?.credited).toBe(true);
    expect(creditP2?.status).toBe('CREDITED');
    expect(histDoc?.winnerSlot).toBe('player1'); // Immutable, not overwritten by retry
    expect(histDoc?.participants.every((p) => p.xpCredited && p.xpCreditState === 'CREDITED')).toBe(
      true,
    );
  });

  it('prevents simultaneous recovery workers from double-claiming stale credits and isolates P1/P2 recovery', async () => {
    const p1 = await createGuest('StaleRaceP1');
    const p2 = await createGuest('StaleRaceP2');
    const matchInput = makeSampleMatchInput('stale-race-1', p1.user.userId, p2.user.userId);

    // P1 succeeds and finalizes; P2 crashes AFTER User increment BEFORE finalization
    await expect(
      recordOnlineMatch(matchInput, {
        afterUserIncrementBeforeFinalize(slot) {
          if (slot === 'player2') {
            throw new Error('Crash after P2 User increment');
          }
        },
      }),
    ).rejects.toThrow(/Crash after P2/);

    // Age P2's claim into stale IN_FLIGHT state
    const staleDate = new Date(Date.now() - 120_000);
    await ProgressionCreditModel.updateOne(
      { userId: p2.user.userId, matchId: 'stale-race-1' },
      { $set: { status: 'CLAIMED', claimToken: 'stale-tok', claimedAt: staleDate, credited: false } },
    );

    // Launch 3 concurrent recovery workers + recordOnlineMatch simultaneously
    await Promise.all([
      recoverPendingProgressionCredits({ staleClaimMs: 60_000 }),
      recoverPendingProgressionCredits({ staleClaimMs: 60_000 }),
      recoverPendingProgressionCredits({ staleClaimMs: 60_000 }),
      recordOnlineMatch(matchInput, { staleClaimMs: 60_000 }),
    ]);

    const [u1, u2, c1, c2] = await Promise.all([
      UserModel.findOne({ userId: p1.user.userId }).select('+creditedMatchIds').lean(),
      UserModel.findOne({ userId: p2.user.userId }).select('+creditedMatchIds').lean(),
      ProgressionCreditModel.findOne({ userId: p1.user.userId, matchId: 'stale-race-1' }).lean(),
      ProgressionCreditModel.findOne({ userId: p2.user.userId, matchId: 'stale-race-1' }).lean(),
    ]);

    expect(u1?.totalXp).toBe(130);
    expect(u1?.stats.totalMatches).toBe(1);
    expect(u1?.creditedMatchIds).toEqual(['stale-race-1']);
    expect(u2?.totalXp).toBe(20);
    expect(u2?.stats.totalMatches).toBe(1);
    expect(u2?.creditedMatchIds).toEqual(['stale-race-1']);
    expect(c1?.credited).toBe(true);
    expect(c2?.credited).toBe(true);
  });

  it('prevents double XP when Worker A pauses BEFORE atomic User update, Worker B expires lease & finishes, then Worker A resumes', async () => {
    const p1 = await createGuest('PausedWorkerP1');
    const p2 = await createGuest('PausedWorkerP2');
    const matchInput = makeSampleMatchInput('paused-worker-race-1', p1.user.userId, p2.user.userId);

    // Gate both player1 and player2 right before their atomic UserModel.findOneAndUpdate calls
    const gateResolvers: Record<'player1' | 'player2', () => void> = {
      player1: () => {},
      player2: () => {},
    };
    const p1PausedPromise = new Promise<void>((resolve) => {
      gateResolvers.player1 = resolve;
    });
    const p2PausedPromise = new Promise<void>((resolve) => {
      gateResolvers.player2 = resolve;
    });

    let p1ReachedPause!: () => void;
    let p2ReachedPause!: () => void;
    const waitP1Paused = new Promise<void>((resolve) => {
      p1ReachedPause = resolve;
    });
    const waitP2Paused = new Promise<void>((resolve) => {
      p2ReachedPause = resolve;
    });

    // 1. Worker A claims P1's ProgressionCredit and pauses immediately before atomic User increment
    const workerAPromise = recordOnlineMatch(matchInput, {
      async beforeUserIncrement(slot) {
        if (slot === 'player1') {
          p1ReachedPause();
          await p1PausedPromise;
        } else {
          p2ReachedPause();
          await p2PausedPromise;
        }
      },
    });
    await waitP1Paused;

    // An allocated reward is not proof that the participant was credited.
    const pending = await getUserProgression(p1.user.userId);
    expect(pending.history).toHaveLength(0);
    expect(pending.levelProgress.totalXp).toBe(0);

    // 2. Lease expires while Worker A is paused on P1 (and force claimedAt into the past)
    const expiredAt = new Date(Date.now() - 120_000);
    await ProgressionCreditModel.updateOne(
      { userId: p1.user.userId, matchId: 'paused-worker-race-1' },
      { $set: { claimedAt: expiredAt } },
    );

    // 3. Worker B recovers and completes the entire match (P1 and P2) cleanly
    const workerBResult = await recoverPendingProgressionCredits({ staleClaimMs: 60_000 });
    expect(workerBResult.finalizedMatches).toBe(1);

    // Also run Worker C concurrently right after recovery
    const workerCResult = await recordOnlineMatch(matchInput);
    expect(workerCResult.alreadyRecorded).toBe(true);

    // Confirm both players ALREADY credited once before Worker A wakes up
    const [midU1, midU2] = await Promise.all([
      UserModel.findOne({ userId: p1.user.userId }).lean(),
      UserModel.findOne({ userId: p2.user.userId }).lean(),
    ]);
    expect(midU1?.totalXp).toBe(130);
    expect(midU1?.stats.totalMatches).toBe(1);
    expect(midU2?.totalXp).toBe(20);
    expect(midU2?.stats.totalMatches).toBe(1);

    // 4. Resume Worker A on P1 -> its stale atomic User update is rejected by { creditedMatchIds: { $ne: matchId } }!
    // Worker A proceeds to P2 (paused similarly while already completed by Worker B) -> resume P2 too
    gateResolvers.player1();
    gateResolvers.player2();
    const workerAResult = await workerAPromise;

    // Even if waitP2Paused wasn't triggered (because Worker A returned early or saw P2 credited), both paths are safe
    void waitP2Paused;
    expect(workerAResult.participants.player1.credited).toBe(false);
    expect(workerAResult.participants.player1.alreadyCredited).toBe(true);
    expect(workerAResult.participants.player2.credited).toBe(false);
    expect(workerAResult.participants.player2.alreadyCredited).toBe(true);

    // 5. Assert XP and EVERY statistic increased EXACTLY ONCE and ledgers remain CREDITED
    const [finalU1, finalU2, finalC1, finalC2, finalHist] = await Promise.all([
      UserModel.findOne({ userId: p1.user.userId }).select('+creditedMatchIds').lean(),
      UserModel.findOne({ userId: p2.user.userId }).select('+creditedMatchIds').lean(),
      ProgressionCreditModel.findOne({ userId: p1.user.userId, matchId: 'paused-worker-race-1' }).lean(),
      ProgressionCreditModel.findOne({ userId: p2.user.userId, matchId: 'paused-worker-race-1' }).lean(),
      MatchHistoryModel.findOne({ matchId: 'paused-worker-race-1' }).lean(),
    ]);

    expect(finalU1?.totalXp).toBe(130);
    expect(finalU1?.stats).toEqual({
      totalMatches: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalGatesCleared: 5,
      totalQuestionsAttempted: 6,
      totalCorrectAnswers: 5,
    });
    expect(finalU1?.creditedMatchIds).toEqual(['paused-worker-race-1']);

    expect(finalU2?.totalXp).toBe(20);
    expect(finalU2?.stats).toEqual({
      totalMatches: 1,
      wins: 0,
      losses: 1,
      draws: 0,
      totalGatesCleared: 2,
      totalQuestionsAttempted: 3,
      totalCorrectAnswers: 2,
    });
    expect(finalU2?.creditedMatchIds).toEqual(['paused-worker-race-1']);

    expect(finalC1?.credited).toBe(true);
    expect(finalC1?.status).toBe('CREDITED');
    expect(finalC2?.credited).toBe(true);
    expect(finalC2?.status).toBe('CREDITED');
    expect(finalHist?.participants.every((p) => p.xpCredited && p.xpCreditState === 'CREDITED')).toBe(
      true,
    );

    // 6. Repeat race where Worker A specifically pauses on P2 (and concurrent recovery workers run)
    const matchInput2 = makeSampleMatchInput('paused-worker-race-2', p1.user.userId, p2.user.userId);
    let releaseP2Only!: () => void;
    const p2Hold = new Promise<void>((resolve) => {
      releaseP2Only = resolve;
    });
    let hitP2Hold!: () => void;
    const waitHitP2 = new Promise<void>((resolve) => {
      hitP2Hold = resolve;
    });

    const workerA2 = recordOnlineMatch(matchInput2, {
      async beforeUserIncrement(slot) {
        if (slot === 'player2') {
          hitP2Hold();
          await p2Hold;
        }
      },
    });
    await waitHitP2;

    await ProgressionCreditModel.updateOne(
      { userId: p2.user.userId, matchId: 'paused-worker-race-2' },
      { $set: { claimedAt: new Date(Date.now() - 120_000) } },
    );

    // Concurrent recovery workers race to finish P2 while Worker A is paused before User.$inc
    await Promise.all([
      recoverPendingProgressionCredits({ staleClaimMs: 60_000 }),
      recoverPendingProgressionCredits({ staleClaimMs: 60_000 }),
      recordOnlineMatch(matchInput2, { staleClaimMs: 60_000 }),
    ]);

    // Resume stalled Worker A on P2
    releaseP2Only();
    const a2Res = await workerA2;
    expect(a2Res.participants.player2.credited).toBe(false);
    expect(a2Res.participants.player2.alreadyCredited).toBe(true);

    const [u1Second, u2Second] = await Promise.all([
      UserModel.findOne({ userId: p1.user.userId }).select('+creditedMatchIds').lean(),
      UserModel.findOne({ userId: p2.user.userId }).select('+creditedMatchIds').lean(),
    ]);
    expect(u1Second?.totalXp).toBe(260);
    expect(u1Second?.stats.totalMatches).toBe(2);
    expect(u2Second?.totalXp).toBe(40);
    expect(u2Second?.stats.totalMatches).toBe(2);
    expect(u2Second?.creditedMatchIds).toEqual(['paused-worker-race-1', 'paused-worker-race-2']);
  });
});
