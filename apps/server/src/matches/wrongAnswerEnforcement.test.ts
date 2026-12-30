import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import {
  IDLE_INPUT,
  createTrackConfig,
  getObstacleLaneOffsetX,
  getRotatingSweeperState,
  resolvePlatformEdgeAfterZ,
  resolvePlatformSurfaceAt,
} from '@dsa-arena/shared';
import type { PlayerId, PlayerInput, TrackConfig } from '@dsa-arena/shared';
import { createServerApp } from '../app';
import type { ServerBundle } from '../app';
import { connectDatabase, disconnectDatabase } from '../db/connection';
import { FriendshipModel } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { MatchHistoryModel } from '../models/MatchHistory';
import { UserModel } from '../models/User';
import { ONLINE_PUZZLE_POOL } from '../puzzles/onlinePuzzlePool';
import type {
  MatchFinishedPayload,
  MatchInitPayload,
  MatchStatePayload,
  StartMatchResult,
} from './OnlineMatchManager';
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_p22_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const TEST_MONGO_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

async function connectSocket(baseUrl: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    });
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

function buildCourseInput(
  snap: MatchStatePayload['snapshot'],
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
      if (dist >= 1.9 && dist <= 3.0 && p.isGrounded && sweeper.armMaxY <= sweeper.baseY + 1.05) {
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

  return { forward: true, slide, left, right, jump };
}

function resolveShuffledChoices(puzzleId: string, options: readonly string[]) {
  const def = ONLINE_PUZZLE_POOL.find((p) => p.id === puzzleId)!;
  const correctIdx = options.indexOf(def.options[def.correctOptionIndex]);
  const wrongIndices = options.map((_, i) => i).filter((i) => i !== correctIdx);
  return { correctIdx, wrongIndices };
}

describe('Phase 2.2: Online Wrong-Answer Enforcement & Heart Consistency', () => {
  let server: ServerBundle;
  let baseUrl: string;
  let fakeNowMs = 5_000_000;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    const config = {
      port: 0,
      host: '127.0.0.1',
      mongoUri: TEST_MONGO_URI,
      corsOrigin: '*',
      sessionSecret: 'p22-test-secret-0123456789',
      sessionTtlMs: 3_600_000,
    };
    await connectDatabase(TEST_MONGO_URI);
    server = await createServerApp({
      ...config,
      matchOptions: {
        now: () => fakeNowMs,
        countdownMs: 0,
        reconnectGraceMs: 30_000,
        autoScheduleLoops: false,
      },
    });
    baseUrl = await server.app.listen({ port: 0, host: '127.0.0.1' });
  });

  beforeEach(async () => {
    fakeNowMs = 5_000_000;
    while (openSockets.length > 0) {
      openSockets.pop()?.close();
    }
    server.matchManager.clear();
    server.roomManager.clear();
    server.presence.clear();
    server.rateLimiter.clear();
    await Promise.all([
      UserModel.deleteMany({}),
      FriendshipModel.deleteMany({}),
      InvitationModel.deleteMany({}),
      MatchHistoryModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    while (openSockets.length > 0) {
      openSockets.pop()?.close();
    }
    await server.close();
    if (mongoose.connection.readyState !== 0 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectDatabase();
  });

  async function createGuest(username: string): Promise<GuestAuthResponse> {
    const res = await server.app.inject({
      method: 'POST',
      url: '/api/auth/guest',
      payload: { username },
    });
    expect(res.statusCode).toBe(201);
    return res.json<GuestAuthResponse>();
  }

  async function setupStartedMatch() {
    const p1 = await createGuest(`P1_${Math.floor(Math.random() * 10000)}`);
    const p2 = await createGuest(`P2_${Math.floor(Math.random() * 10000)}`);
    const p1Sock = await connectSocket(baseUrl, p1.token);
    const p2Sock = await connectSocket(baseUrl, p2.token);
    openSockets.push(p1Sock, p2Sock);

    const createAck = await emitAck<{ ok: true; room: RoomSnapshot }>(p1Sock, 'room:create', {
      difficulty: 'easy',
    });
    await emitAck(p2Sock, 'room:join', { roomCode: createAck.room.roomCode });
    await emitAck(p2Sock, 'room:set_ready', { ready: true });

    const p1InitPromise = waitForEvent<MatchInitPayload>(p1Sock, 'match:init');
    const p2InitPromise = waitForEvent<MatchInitPayload>(p2Sock, 'match:init');
    const startAck = await emitAck<{ ok: true; match: StartMatchResult }>(p1Sock, 'match:start', {
      roomId: createAck.room.roomId,
    });
    const [p1Init, p2Init] = await Promise.all([p1InitPromise, p2InitPromise]);

    const track = createTrackConfig({
      checkpointCount: 5,
      seed: startAck.match.trackSeed,
      courseProfile: p1Init.courseProfile,
      difficulty: p1Init.difficulty,
    });

    return { p1, p2, p1Sock, p2Sock, matchId: startAck.match.matchId, track, p1Init, p2Init };
  }

  async function driveSlotToCheckpoint(
    matchId: string,
    userId: string,
    sock: Socket,
    slot: PlayerId,
    track: TrackConfig,
    startSeq = 0,
  ) {
    let seq = startSeq;
    for (let t = 0; t < 750; t += 1) {
      fakeNowMs += 34;
      const snap = server.matchManager.getMatchSnapshotForUser(matchId, userId)!;
      if (snap.players[slot].status === 'AT_CHECKPOINT') {
        return { snap, nextSeq: seq };
      }
      seq += 1;
      await emitAck(sock, 'match:input', {
        matchId,
        seq,
        input: buildCourseInput(snap, track, slot),
      });
      server.matchManager.stepFixedTick(matchId);
    }
    throw new Error(`${slot} did not reach checkpoint within 750 ticks`);
  }

  function advanceTicks(matchId: string, count = 24) {
    for (let t = 0; t < count; t += 1) {
      fakeNowMs += 34;
      server.matchManager.stepFixedTick(matchId);
    }
  }

  it('enforces identical heart rules on both slots: 0 deducted on correct, 1 per wrong, duplicate/stale safe, 3rd eliminates', async () => {
    const { p1, p2, p1Sock, p2Sock, matchId, track } = await setupStartedMatch();

    // Drive P1 to Gate 0 and solve correctly -> 0 hearts lost, Gate 0 unlocked
    const { snap: p1Gate0 } = await driveSlotToCheckpoint(
      matchId,
      p1.user.userId,
      p1Sock,
      'player1',
      track,
    );
    const p1Prompt = p1Gate0.players.player1.activePuzzle!;
    const p1Choices = resolveShuffledChoices(p1Prompt.id, p1Prompt.options);

    const p1CorrectAck = await emitAck<{ ok: boolean; queued?: boolean }>(
      p1Sock,
      'match:submit_answer',
      { matchId, optionIndex: p1Choices.correctIdx, checkpointIndex: 0 },
    );
    expect(p1CorrectAck.ok).toBe(true);
    server.matchManager.stepFixedTick(matchId);

    // Stale checkpoint=0 submission after Gate 0 unlocked -> rejected without heart loss
    const p1StaleCp = await emitAck<{ ok: boolean; error: { code: string } }>(
      p1Sock,
      'match:submit_answer',
      { matchId, optionIndex: p1Choices.wrongIndices[0], checkpointIndex: 0 },
    );
    expect(p1StaleCp.ok).toBe(false);
    expect(p1StaleCp.error.code).toBe('WRONG_CHECKPOINT');

    const p1AfterCorrect = server.matchManager.getMatchSnapshotForUser(matchId, p1.user.userId)!;
    expect(p1AfterCorrect.players.player1.hearts).toBe(3);
    expect(p1AfterCorrect.players.player1.currentCheckpointIndex).toBe(1);
    expect(p1AfterCorrect.players.player1.checkpoints[0].status).toBe('UNLOCKED');

    // Drive P2 to Gate 0 -> verify P2 follows identical wrong-answer & duplicate/stale protection
    const { snap: p2Gate0 } = await driveSlotToCheckpoint(
      matchId,
      p2.user.userId,
      p2Sock,
      'player2',
      track,
    );
    const p2Prompt = p2Gate0.players.player2.activePuzzle!;
    const p2Choices = resolveShuffledChoices(p2Prompt.id, p2Prompt.options);

    // Invalid option index rejected with no heart deduction
    const invalidOpt = await emitAck<{ ok: boolean; error: { code: string } }>(
      p2Sock,
      'match:submit_answer',
      { matchId, optionIndex: 7, checkpointIndex: 0 },
    );
    expect(invalidOpt.ok).toBe(false);
    expect(invalidOpt.error.code).toBe('INVALID_OPTION');
    expect(
      server.matchManager.getMatchSnapshotForUser(matchId, p2.user.userId)!.players.player2.hearts,
    ).toBe(3);

    // Wrong #1 queued twice in same tick -> second rejected, total deduction = 1 heart (3 -> 2)
    const p2Wrong1 = await emitAck<{ ok: boolean }>(p2Sock, 'match:submit_answer', {
      matchId,
      optionIndex: p2Choices.wrongIndices[0],
      checkpointIndex: 0,
    });
    expect(p2Wrong1.ok).toBe(true);
    const p2SameTickDup = await emitAck<{ ok: boolean; error: { code: string } }>(
      p2Sock,
      'match:submit_answer',
      { matchId, optionIndex: p2Choices.wrongIndices[0], checkpointIndex: 0 },
    );
    expect(p2SameTickDup.ok).toBe(false);
    expect(p2SameTickDup.error.code).toBe('DUPLICATE_SUBMISSION');

    server.matchManager.stepFixedTick(matchId);
    expect(
      server.matchManager.getMatchSnapshotForUser(matchId, p2.user.userId)!.players.player2.hearts,
    ).toBe(2);

    // Wait out 0.75s cooldown, then submit same wrong #1 choice again -> DUPLICATE_SUBMISSION, still 2 hearts
    advanceTicks(matchId, 24);
    const repeatSameWrong = await emitAck<{ ok: boolean; error: { code: string } }>(
      p2Sock,
      'match:submit_answer',
      { matchId, optionIndex: p2Choices.wrongIndices[0], checkpointIndex: 0 },
    );
    expect(repeatSameWrong.ok).toBe(false);
    expect(repeatSameWrong.error.code).toBe('DUPLICATE_SUBMISSION');
    expect(
      server.matchManager.getMatchSnapshotForUser(matchId, p2.user.userId)!.players.player2.hearts,
    ).toBe(2);

    // Wrong #2 deducts 1 heart (2 -> 1)
    const p2Wrong2 = await emitAck<{ ok: boolean }>(p2Sock, 'match:submit_answer', {
      matchId,
      optionIndex: p2Choices.wrongIndices[1],
      checkpointIndex: 0,
    });
    expect(p2Wrong2.ok).toBe(true);
    server.matchManager.stepFixedTick(matchId);
    expect(
      server.matchManager.getMatchSnapshotForUser(matchId, p2.user.userId)!.players.player2.hearts,
    ).toBe(1);

    for (let t = 0; t < 24; t += 1) {
      fakeNowMs += 34;
      server.matchManager.stepFixedTick(matchId);
    }

    // Wrong #3 eliminates P2 (1 -> 0) and terminates match cleanly
    const p1FinPromise = waitForEvent<MatchFinishedPayload>(p1Sock, 'match:finished');
    const p2FinPromise = waitForEvent<MatchFinishedPayload>(p2Sock, 'match:finished');
    const p2Wrong3 = await emitAck<{ ok: boolean }>(p2Sock, 'match:submit_answer', {
      matchId,
      optionIndex: p2Choices.wrongIndices[2],
      checkpointIndex: 0,
    });
    expect(p2Wrong3.ok).toBe(true);
    server.matchManager.stepFixedTick(matchId);

    const [p1Fin, p2Fin] = await Promise.all([p1FinPromise, p2FinPromise]);
    expect(p1Fin.finishReason).toBe('ELIMINATION');
    expect(p1Fin.winnerId).toBe('player1');
    expect(p2Fin.winnerId).toBe('player1');
    expect(p1Fin.snapshot.players.player1.hearts).toBe(3);
    expect(p1Fin.snapshot.players.player2.hearts).toBe(0);
    expect(p1Fin.snapshot.players.player2.status).toBe('ELIMINATED');

    // Stale post-elimination submission rejected without errors or extra mutations
    const postElim = await emitAck<{ ok: boolean; error: { code: string } }>(
      p2Sock,
      'match:submit_answer',
      { matchId, optionIndex: p2Choices.correctIdx, checkpointIndex: 0 },
    );
    expect(postElim.ok).toBe(false);
    expect(postElim.error.code).toBe('MATCH_FINISHED');
  });

  it('preserves heart count across disconnect/reconnect and eliminates player1 symmetrically on 3rd wrong answer', async () => {
    const { p1, p2, p1Sock, p2Sock, matchId, track } = await setupStartedMatch();

    const { snap: p1Gate0 } = await driveSlotToCheckpoint(
      matchId,
      p1.user.userId,
      p1Sock,
      'player1',
      track,
    );
    const p1Prompt = p1Gate0.players.player1.activePuzzle!;
    const p1Choices = resolveShuffledChoices(p1Prompt.id, p1Prompt.options);

    // P1 loses 2 hearts -> 1 heart left
    await emitAck(p1Sock, 'match:submit_answer', {
      matchId,
      optionIndex: p1Choices.wrongIndices[0],
      checkpointIndex: 0,
    });
    server.matchManager.stepFixedTick(matchId);
    advanceTicks(matchId, 24);

    await emitAck(p1Sock, 'match:submit_answer', {
      matchId,
      optionIndex: p1Choices.wrongIndices[1],
      checkpointIndex: 0,
    });
    server.matchManager.stepFixedTick(matchId);
    advanceTicks(matchId, 24);
    expect(
      server.matchManager.getMatchSnapshotForUser(matchId, p1.user.userId)!.players.player1.hearts,
    ).toBe(1);

    // P1 disconnects and reconnects on a new socket -> exact 1 heart and attempts=2 preserved
    p1Sock.close();
    await new Promise((r) => setTimeout(r, 60));

    let restoredInit!: MatchInitPayload;
    const p1NewSock = await new Promise<Socket>((resolve, reject) => {
      const sock = ioClient(baseUrl, {
        auth: { token: p1.token },
        transports: ['websocket'],
        reconnection: false,
      });
      sock.once('match:init', (payload: MatchInitPayload) => {
        restoredInit = payload;
      });
      sock.once('connect', () => resolve(sock));
      sock.once('connect_error', reject);
    });
    openSockets.push(p1NewSock);
    await new Promise((r) => setTimeout(r, 60));

    expect(restoredInit.localPlayerId).toBe('player1');
    expect(restoredInit.snapshot.players.player1.hearts).toBe(1);
    expect(restoredInit.snapshot.players.player1.checkpoints[0].attempts).toBe(2);

    // P1 submits 3rd wrong answer from reconnected socket -> P1 eliminated (1 -> 0), P2 wins
    const p2FinPromise = waitForEvent<MatchFinishedPayload>(p2Sock, 'match:finished');
    const finalWrong = await emitAck<{ ok: boolean }>(p1NewSock, 'match:submit_answer', {
      matchId,
      optionIndex: p1Choices.wrongIndices[2],
      checkpointIndex: 0,
    });
    expect(finalWrong.ok).toBe(true);
    server.matchManager.stepFixedTick(matchId);

    const p2Fin = await p2FinPromise;
    expect(p2Fin.finishReason).toBe('ELIMINATION');
    expect(p2Fin.winnerId).toBe('player2');
    expect(p2Fin.snapshot.players.player1.hearts).toBe(0);
    expect(p2Fin.snapshot.players.player1.status).toBe('ELIMINATED');
    expect(p2Fin.snapshot.players.player2.hearts).toBe(3);
    void p2;
  });
});
