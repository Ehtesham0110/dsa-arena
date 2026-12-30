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
import type { PlayerId, PlayerInput, SanitizedOnlineMatchSnapshot, TrackConfig } from '@dsa-arena/shared';
import { createServerApp } from '../app';
import type { ServerBundle } from '../app';
import { connectDatabase, disconnectDatabase } from '../db/connection';
import { FriendshipModel } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { MatchHistoryModel } from '../models/MatchHistory';
import { UserModel } from '../models/User';
import { ONLINE_PUZZLE_POOL } from '../puzzles/onlinePuzzlePool';
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';
import { OnlineMatchManager } from './OnlineMatchManager';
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

const TEST_DB_NAME = `dsa_arena_m476_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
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
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

function buildClientCourseInput(
  snap: SanitizedOnlineMatchSnapshot,
  track: TrackConfig,
  slot: PlayerId,
): PlayerInput {
  const p = snap.players[slot];
  if (p.status !== 'RACING') {
    return { ...IDLE_INPUT };
  }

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

function makeRoom(p1Id = 'u1', p2Id = 'u2'): RoomSnapshot {
  return {
    roomId: '33333333-3333-4333-8333-333333333333',
    roomCode: 'RMCH99',
    hostUserId: p1Id,
    difficulty: 'easy',
    status: 'READY',
    capacity: 2,
    participants: [
      {
        userId: p1Id,
        username: 'AlphaHost',
        friendCode: 'DSA-111111',
        level: 4,
        appearance: {
          primaryColor: '#2563eb',
          accentColor: '#38bdf8',
          visorColor: '#0f172a',
          accessory: 'fin',
        },
        slot: 'player1',
        isHost: true,
        isReady: true,
      },
      {
        userId: p2Id,
        username: 'BetaGuest',
        friendCode: 'DSA-222222',
        level: 5,
        appearance: {
          primaryColor: '#dc2626',
          accentColor: '#fb7185',
          visorColor: '#0f172a',
          accessory: 'jetpack',
        },
        slot: 'player2',
        isHost: false,
        isReady: true,
      },
    ],
    slots: {
      player1: {
        userId: p1Id,
        username: 'AlphaHost',
        friendCode: 'DSA-111111',
        level: 4,
        appearance: {
          primaryColor: '#2563eb',
          accentColor: '#38bdf8',
          visorColor: '#0f172a',
          accessory: 'fin',
        },
        slot: 'player1',
        isHost: true,
        isReady: true,
      },
      player2: {
        userId: p2Id,
        username: 'BetaGuest',
        friendCode: 'DSA-222222',
        level: 5,
        appearance: {
          primaryColor: '#dc2626',
          accentColor: '#fb7185',
          visorColor: '#0f172a',
          accessory: 'jetpack',
        },
        slot: 'player2',
        isHost: false,
        isReady: true,
      },
    },
  };
}

describe('Milestone 4.7.6: Online Rematch & Match Lifecycle', () => {
  let server: ServerBundle;
  let baseUrl = '';
  let fakeNowMs = 1_000_000;
  let trackSeedSeq = 7000;
  let puzzleSeedSeq = 92000;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    await connectDatabase(TEST_MONGO_URI);
  });

  beforeEach(async () => {
    fakeNowMs = 1_000_000;
    while (openSockets.length > 0) {
      openSockets.pop()?.close();
    }
    if (server) {
      await server.close();
    }
    await Promise.all([
      UserModel.deleteMany({}),
      FriendshipModel.deleteMany({}),
      InvitationModel.deleteMany({}),
      MatchHistoryModel.deleteMany({}),
    ]);

    server = await createServerApp({
      port: 0,
      host: '127.0.0.1',
      mongoUri: TEST_MONGO_URI,
      corsOrigin: '*',
      sessionSecret: 'm476-rematch-test-secret-0123456789',
      nodeEnv: 'test',
      matchOptions: {
        now: () => fakeNowMs,
        countdownMs: 0,
        autoScheduleLoops: false,
        trackSeedFactory: () => ++trackSeedSeq,
        puzzleSeedFactory: () => ++puzzleSeedSeq,
      },
    });
    const address = await server.app.listen({ port: 0, host: '127.0.0.1' });
    baseUrl = address;
  });

  afterAll(async () => {
    while (openSockets.length > 0) {
      openSockets.pop()?.close();
    }
    if (server) {
      await server.close();
    }
    await mongoose.connection.dropDatabase().catch(() => undefined);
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

  async function playMatchToEliminationFinish() {
    const p1 = await createGuest('RemHost');
    const p2 = await createGuest('RemGuest');
    const outsider = await createGuest('Outsider');
    const p1Sock = await connectSocket(baseUrl, p1.token);
    const p2Sock = await connectSocket(baseUrl, p2.token);
    const outsiderSock = await connectSocket(baseUrl, outsider.token);
    openSockets.push(p1Sock, p2Sock, outsiderSock);

    const created = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      p1Sock,
      'room:create',
      { difficulty: 'easy' },
    );
    await emitAck(p2Sock, 'room:join', { roomCode: created.room.roomCode });
    await emitAck(p2Sock, 'room:set_ready', { ready: true });

    const p1InitPromise = waitForEvent<MatchInitPayload>(p1Sock, 'match:init');
    const startAck = await emitAck<{ ok: true; match: StartMatchResult }>(
      p1Sock,
      'match:start',
      { roomId: created.room.roomId },
    );
    expect(startAck.ok).toBe(true);
    const p1Init = await p1InitPromise;
    const matchId = p1Init.matchId;

    const clientTrack = createTrackConfig({
      checkpointCount: 5,
      seed: p1Init.trackSeed,
      courseProfile: p1Init.courseProfile,
      difficulty: p1Init.difficulty,
    });

    let seq2 = 0;
    for (let step = 0; step < 500; step += 1) {
      fakeNowMs += 34;
      const snap = server.matchManager.getMatchSnapshotForUser(matchId, p2.user.userId)!;
      if (snap.players.player2.status === 'AT_CHECKPOINT') break;
      seq2 += 1;
      const ack = await emitAck<{ ok: boolean }>(p2Sock, 'match:input', {
        matchId,
        seq: seq2,
        input: buildClientCourseInput(snap, clientTrack, 'player2'),
      });
      expect(ack.ok).toBe(true);
      server.matchManager.stepFixedTick(matchId);
    }

    const p2SnapAtGate = server.matchManager.getMatchSnapshotForUser(
      matchId,
      p2.user.userId,
    )!;
    expect(p2SnapAtGate.players.player2.status).toBe('AT_CHECKPOINT');
    const puzzle = p2SnapAtGate.players.player2.activePuzzle!;
    const puzzleDef = ONLINE_PUZZLE_POOL.find((p) => p.id === puzzle.id)!;
    const shuffledCorrectIdx = puzzle.options.indexOf(
      puzzleDef.options[puzzleDef.correctOptionIndex],
    );
    const wrongChoices = puzzle.options
      .map((_, i) => i)
      .filter((i) => i !== shuffledCorrectIdx);

    for (let r = 0; r < 2; r += 1) {
      await emitAck(p2Sock, 'match:submit_answer', {
        matchId,
        optionIndex: wrongChoices[r % wrongChoices.length],
        checkpointIndex: 0,
      });
      server.matchManager.stepFixedTick(matchId);
      for (let t = 0; t < 24; t += 1) {
        fakeNowMs += 34;
        server.matchManager.stepFixedTick(matchId);
      }
    }

    const p1FinPromise = waitForEvent<MatchFinishedPayload>(p1Sock, 'match:finished');
    const p2FinPromise = waitForEvent<MatchFinishedPayload>(p2Sock, 'match:finished');
    await emitAck(p2Sock, 'match:submit_answer', {
      matchId,
      optionIndex: wrongChoices[2 % wrongChoices.length],
      checkpointIndex: 0,
    });
    server.matchManager.stepFixedTick(matchId);
    const [p1Fin] = await Promise.all([p1FinPromise, p2FinPromise]);
    expect(p1Fin.finishReason).toBe('ELIMINATION');

    return {
      p1,
      p2,
      outsider,
      p1Sock,
      p2Sock,
      outsiderSock,
      room: created.room,
      matchId,
      firstTrackSeed: startAck.match.trackSeed,
    };
  }

  it('requires both players to accept before launching a fresh match with new seeds, reset state, and old-match isolation', async () => {
    const {
      p1,
      p2,
      p1Sock,
      p2Sock,
      outsiderSock,
      room,
      matchId,
      firstTrackSeed,
    } = await playMatchToEliminationFinish();

    // 1. Unauthorized non-participant cannot vote on rematch
    const unauthReq = await emitAck<{ ok: false; error: { code: string } }>(
      outsiderSock,
      'match:rematch_request',
      { matchId },
    );
    expect(unauthReq.ok).toBe(false);
    expect(unauthReq.error.code).toBe('NOT_IN_ROOM');

    // 2. Stale / bogus match ID rejected strictly
    const staleReq = await emitAck<{ ok: false; error: { code: string } }>(
      p1Sock,
      'match:rematch_request',
      { matchId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    );
    expect(staleReq.ok).toBe(false);
    expect(staleReq.error.code).toBe('STALE_MATCH_ID');

    // 3. P1 requests rematch -> P2 notified with REQUESTED state, match does NOT start yet
    const p2RematchNoticePromise = waitForEvent<MatchRematchStatePayload>(
      p2Sock,
      'match:rematch_state',
    );
    const reqAck = await emitAck<{ ok: true } & RematchActionResult>(
      p1Sock,
      'match:rematch_request',
      { matchId },
    );
    expect(reqAck.ok).toBe(true);
    expect(reqAck.startedMatch).toBeNull();
    expect(reqAck.rematch.status).toBe('REQUESTED');
    expect(reqAck.rematch.votes).toEqual({ player1: 'ACCEPTED', player2: 'PENDING' });

    const p2Notice = await p2RematchNoticePromise;
    expect(p2Notice.requestedBy).toBe('player1');
    expect(server.matchManager.hasActiveMatchForRoom(room.roomId)).toBe(false);

    // 4. Duplicate click/vote by P1 is rejected cleanly
    const dupVote = await emitAck<{ ok: false; error: { code: string } }>(
      p1Sock,
      'match:rematch_request',
      { matchId },
    );
    expect(dupVote.ok).toBe(false);
    expect(dupVote.error.code).toBe('DUPLICATE_REMATCH_VOTE');

    // 5. P2 accepts -> both transition immediately into a brand-new match
    const p1NewInitPromise = waitForEvent<MatchInitPayload>(p1Sock, 'match:init');
    const p2NewInitPromise = waitForEvent<MatchInitPayload>(p2Sock, 'match:init');

    const acceptAck = await emitAck<{ ok: true } & RematchActionResult>(
      p2Sock,
      'match:rematch_respond',
      { matchId, action: 'ACCEPT' },
    );
    expect(acceptAck.ok).toBe(true);
    expect(acceptAck.rematch.status).toBe('ACCEPTED');
    expect(acceptAck.startedMatch).not.toBeNull();

    const [p1NewInit, p2NewInit] = await Promise.all([p1NewInitPromise, p2NewInitPromise]);
    expect(p1NewInit.matchId).not.toBe(matchId);
    expect(p1NewInit.trackSeed).not.toBe(firstTrackSeed);
    expect(p1NewInit.lastInputSeq).toBe(0);
    expect(p1NewInit.snapshot.elapsedSeconds).toBe(0);
    expect(p1NewInit.snapshot.players.player1.hearts).toBe(3);
    expect(p1NewInit.snapshot.players.player2.hearts).toBe(3);
    expect(p1NewInit.snapshot.players.player1.position.z).toBe(0);
    expect(p2NewInit.snapshot.players.player2.position.z).toBe(0);
    expect(p1NewInit.players.player1.userId).toBe(p1.user.userId);
    expect(p2NewInit.players.player2.userId).toBe(p2.user.userId);

    // 6. Old match ID inputs cannot affect the new match
    const oldMatchInput = await emitAck<{ ok: false; error: { code: string } }>(
      p1Sock,
      'match:input',
      { matchId, seq: 1, input: { ...IDLE_INPUT, forward: true } },
    );
    expect(oldMatchInput.ok).toBe(false);
    expect(oldMatchInput.error.code).toBe('MATCH_FINISHED');

    // New match accepts fresh seq = 1 cleanly
    const freshInput = await emitAck<{ ok: boolean }>(p2Sock, 'match:input', {
      matchId: p2NewInit.matchId,
      seq: 1,
      input: { ...IDLE_INPUT, forward: true },
    });
    expect(freshInput.ok).toBe(true);
  }, 15_000);

  it('handles rematch decline and post-match leave cleanly without starting a new match', async () => {
    const { p1Sock, p2Sock, room, matchId } = await playMatchToEliminationFinish();

    await emitAck(p1Sock, 'match:rematch_request', { matchId });
    const p1DeclinedPromise = waitForEvent<MatchRematchStatePayload>(
      p1Sock,
      'match:rematch_state',
    );
    const declAck = await emitAck<{ ok: true } & RematchActionResult>(
      p2Sock,
      'match:rematch_respond',
      { matchId, action: 'DECLINE' },
    );
    expect(declAck.ok).toBe(true);
    expect(declAck.rematch.status).toBe('DECLINED');
    expect(declAck.startedMatch).toBeNull();

    const p1Declined = await p1DeclinedPromise;
    expect(p1Declined.status).toBe('DECLINED');
    expect(p1Declined.declinedBy).toBe('player2');
    expect(server.matchManager.hasActiveMatchForRoom(room.roomId)).toBe(false);

    // Further rematch requests/votes on the declined match are blocked cleanly
    const retryAfterDecline = await emitAck<{ ok: false; error: { code: string } }>(
      p1Sock,
      'match:rematch_request',
      { matchId },
    );
    expect(retryAfterDecline.ok).toBe(false);
    expect(retryAfterDecline.error.code).toBe('REMATCH_NOT_AVAILABLE');

    // Leaving the room cleanly cleans up room state
    await emitAck(p2Sock, 'room:leave');
    expect(server.roomManager.getRoomById(room.roomId)?.participants).toHaveLength(1);
  }, 15_000);

  it('handles rematch timeout expiration, disconnect cancellation during voting, and fresh seed generation deterministically', () => {
    let nowMs = 5_000_000;
    const emittedRematch: MatchRematchStatePayload[] = [];
    const emittedInit: MatchInitPayload[] = [];

    const manager = new OnlineMatchManager({
      now: () => nowMs,
      countdownMs: 0,
      rematchTimeoutMs: 30_000,
      autoScheduleLoops: false,
      // Intentionally constant seeds to confirm rematch differentiation
      trackSeedFactory: () => 5555,
      puzzleSeedFactory: () => 7777,
    });
    manager.setEmitter({
      emitMatchInit: (_uid, payload) => emittedInit.push(payload),
      emitMatchState: () => undefined,
      emitMatchFinished: () => undefined,
      emitRematchState: (_uid, payload) => emittedRematch.push(payload),
    });

    const room = makeRoom('u1', 'u2');

    const driveToGateAndEliminate = (targetSlot: 'player1' | 'player2', userId: string, sockId: string) => {
      const started = manager.startMatchForRoom(room, 'u1', room.roomId, {
        player1: 's1',
        player2: 's2',
      });
      const initPayload = emittedInit[emittedInit.length - 1];
      const track = createTrackConfig({
        checkpointCount: 5,
        seed: initPayload.trackSeed,
        courseProfile: initPayload.courseProfile,
        difficulty: initPayload.difficulty,
      });

      let seq = 0;
      for (let t = 0; t < 500; t += 1) {
        nowMs += 34;
        const snap = manager.getMatchSnapshotForUser(started.matchId, userId)!;
        if (snap.players[targetSlot].status === 'AT_CHECKPOINT') break;
        seq += 1;
        manager.submitPlayerInput(
          userId,
          { matchId: started.matchId, seq, input: buildClientCourseInput(snap, track, targetSlot) },
          sockId,
        );
        manager.stepFixedTick(started.matchId);
      }

      const snapAtGate = manager.getMatchSnapshotForUser(started.matchId, userId)!;
      expect(snapAtGate.players[targetSlot].status).toBe('AT_CHECKPOINT');
      const puzzle = snapAtGate.players[targetSlot].activePuzzle!;
      const def = ONLINE_PUZZLE_POOL.find((p) => p.id === puzzle.id)!;
      const shuffledCorrectIdx = puzzle.options.indexOf(
        def.options[def.correctOptionIndex],
      );
      const wrongChoices = puzzle.options
        .map((_, i) => i)
        .filter((i) => i !== shuffledCorrectIdx);

      for (let r = 0; r < 2; r += 1) {
        manager.submitAnswer(
          userId,
          { matchId: started.matchId, optionIndex: wrongChoices[r % wrongChoices.length], checkpointIndex: 0 },
          sockId,
        );
        manager.stepFixedTick(started.matchId);
        for (let t = 0; t < 24; t += 1) {
          nowMs += 34;
          manager.stepFixedTick(started.matchId);
        }
      }
      manager.submitAnswer(
        userId,
        { matchId: started.matchId, optionIndex: wrongChoices[2 % wrongChoices.length], checkpointIndex: 0 },
        sockId,
      );
      manager.stepFixedTick(started.matchId);
      return started;
    };

    const started1 = driveToGateAndEliminate('player1', 'u1', 's1');
    expect(manager.getActiveMatchCount()).toBe(0);

    // Request rematch -> expires after 30s
    manager.requestRematch(room, 'u1', started1.matchId);
    expect(manager.getRematchStatusForRoom(room.roomId)).toBe('REQUESTED');
    expect(manager.pumpRematchTimeout(room.roomId, nowMs + 29_999)).toBe(false);
    expect(manager.pumpRematchTimeout(room.roomId, nowMs + 30_000)).toBe(true);
    expect(manager.getRematchStatusForRoom(room.roomId)).toBe('EXPIRED');
    expect(emittedRematch[emittedRematch.length - 1].reason).toBe('REMATCH_TIMED_OUT');
    expect(() => manager.respondToRematch(room, 'u2', started1.matchId, 'ACCEPT')).toThrowError(
      /resolved/i,
    );

    // Second match: P1 requests & P2 accepts -> fresh track seed distinct from 5555, plus disconnect cancel test
    const started2 = driveToGateAndEliminate('player2', 'u2', 's2');
    manager.requestRematch(room, 'u1', started2.matchId);
    const rematchRes = manager.respondToRematch(room, 'u2', started2.matchId, 'ACCEPT');
    expect(rematchRes.startedMatch).not.toBeNull();
    expect(rematchRes.startedMatch!.trackSeed).not.toBe(started2.trackSeed);

    // Eliminate in started3 & test disconnect cancellation during rematch voting
    const started3Id = rematchRes.startedMatch!.matchId;
    const init3 = emittedInit[emittedInit.length - 1];
    const track3 = createTrackConfig({
      checkpointCount: 5,
      seed: init3.trackSeed,
      courseProfile: init3.courseProfile,
      difficulty: init3.difficulty,
    });
    let seq3 = 0;
    for (let t = 0; t < 500; t += 1) {
      nowMs += 34;
      const snap = manager.getMatchSnapshotForUser(started3Id, 'u2')!;
      if (snap.players.player2.status === 'AT_CHECKPOINT') break;
      seq3 += 1;
      manager.submitPlayerInput('u2', { matchId: started3Id, seq: seq3, input: buildClientCourseInput(snap, track3, 'player2') }, 's2');
      manager.stepFixedTick(started3Id);
    }
    const g3 = manager.getMatchSnapshotForUser(started3Id, 'u2')!.players.player2.activePuzzle!;
    const def3 = ONLINE_PUZZLE_POOL.find((p) => p.id === g3.id)!;
    const shuffledCorrect3 = g3.options.indexOf(def3.options[def3.correctOptionIndex]);
    const wrongChoices3 = g3.options
      .map((_, i) => i)
      .filter((i) => i !== shuffledCorrect3);
    for (let r = 0; r < 2; r += 1) {
      manager.submitAnswer(
        'u2',
        { matchId: started3Id, optionIndex: wrongChoices3[r % wrongChoices3.length], checkpointIndex: 0 },
        's2',
      );
      manager.stepFixedTick(started3Id);
      for (let t = 0; t < 24; t += 1) {
        nowMs += 34;
        manager.stepFixedTick(started3Id);
      }
    }
    manager.submitAnswer(
      'u2',
      { matchId: started3Id, optionIndex: wrongChoices3[2 % wrongChoices3.length], checkpointIndex: 0 },
      's2',
    );
    manager.stepFixedTick(started3Id);

    manager.requestRematch(room, 'u1', started3Id);
    expect(manager.cancelRematchForRoom(room.roomId, 'PLAYER_DISCONNECTED', 'u2')).toBe(true);
    expect(emittedRematch[emittedRematch.length - 1].status).toBe('CANCELLED');
    expect(emittedRematch[emittedRematch.length - 1].reason).toBe('PLAYER_DISCONNECTED');

    // Consecutive rematches in a room track recent exclusions and avoid repeats across 4 matches
    const roomSeq = makeRoom('u1', 'u2');
    const seenGateIds: string[] = [];
    let lastMatchId = '';
    for (let cycle = 0; cycle < 4; cycle += 1) {
      const m =
        cycle === 0
          ? manager.startMatchForRoom(roomSeq, 'u1', roomSeq.roomId, {
              player1: 's1',
              player2: 's2',
            })
          : manager.respondToRematch(roomSeq, 'u2', seenGateIds.length > 0 ? lastMatchId : '', 'ACCEPT').startedMatch!;
      lastMatchId = m.matchId;
      const initPayload = emittedInit[emittedInit.length - 1];
      const trackSeq = createTrackConfig({
        checkpointCount: 5,
        seed: initPayload.trackSeed,
        courseProfile: initPayload.courseProfile,
        difficulty: initPayload.difficulty,
      });
      let seq = 0;
      for (let t = 0; t < 500; t += 1) {
        nowMs += 34;
        const snap = manager.getMatchSnapshotForUser(m.matchId, 'u2')!;
        if (snap.players.player2.status === 'AT_CHECKPOINT') break;
        seq += 1;
        manager.submitPlayerInput('u2', { matchId: m.matchId, seq, input: buildClientCourseInput(snap, trackSeq, 'player2') }, 's2');
        manager.stepFixedTick(m.matchId);
      }
      const gateSnap = manager.getMatchSnapshotForUser(m.matchId, 'u2')!;
      seenGateIds.push(gateSnap.players.player2.activePuzzle!.id);
      const pDef = ONLINE_PUZZLE_POOL.find((p) => p.id === gateSnap.players.player2.activePuzzle!.id)!;
      const correct = gateSnap.players.player2.activePuzzle!.options.indexOf(pDef.options[pDef.correctOptionIndex]);
      const wrongs = [0, 1, 2, 3].filter((idx) => idx !== correct);
      for (let r = 0; r < 2; r += 1) {
        manager.submitAnswer('u2', { matchId: m.matchId, optionIndex: wrongs[r], checkpointIndex: 0 }, 's2');
        manager.stepFixedTick(m.matchId);
        for (let t = 0; t < 24; t += 1) {
          nowMs += 34;
          manager.stepFixedTick(m.matchId);
        }
      }
      manager.submitAnswer('u2', { matchId: m.matchId, optionIndex: wrongs[2], checkpointIndex: 0 }, 's2');
      manager.stepFixedTick(m.matchId);
      if (cycle < 3) {
        manager.requestRematch(roomSeq, 'u1', m.matchId);
      }
    }
    expect(new Set(seenGateIds).size).toBe(4);

    manager.clear();
    expect(manager.getRematchStatusForRoom(room.roomId)).toBeNull();
  });
});
