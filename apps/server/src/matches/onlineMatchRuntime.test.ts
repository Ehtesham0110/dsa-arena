import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import {
  IDLE_INPUT,
  containsPrivateMatchSecrets,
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
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';
import { OnlineMatchManager } from './OnlineMatchManager';
import type {
  MatchFinishedPayload,
  MatchInitPayload,
  MatchStatePayload,
  StartMatchResult,
  SubmitAnswerAckResult,
} from './OnlineMatchManager';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_m473_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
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

/**
 * Reconstructs public course navigation from client-visible snapshot + public `trackSeed`
 * without inspecting any server internals.
 */
function buildClientCourseInput(
  snap: MatchStatePayload['snapshot'],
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

describe('Milestone 4.7.3: Server-Authoritative Online 1v1 Match Runtime & Socket.IO Protocol', () => {
  let server: ServerBundle;
  let baseUrl: string;
  let fakeNowMs = 1_000_000;
  let trackSeedSeq = 5000;
  let puzzleSeedSeq = 90000;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    await connectDatabase(TEST_MONGO_URI);
    await Promise.all([
      UserModel.init(),
      FriendshipModel.init(),
      InvitationModel.init(),
      MatchHistoryModel.init(),
    ]);
    server = await createServerApp({
      port: 0,
      host: '127.0.0.1',
      mongoUri: TEST_MONGO_URI,
      corsOrigin: '*',
      sessionSecret: 'test-session-secret-m473-minimum-32chars!',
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
          puzzleSeedSeq += 17;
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
    fakeNowMs = 1_000_000;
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
    return (await res.json()) as GuestAuthResponse;
  }

  async function setupReadyRoom(difficulty: 'easy' | 'medium' | 'hard' = 'medium') {
    const host = await createGuest(
      `Host_${Date.now().toString(36).slice(-4)}_${Math.floor(Math.random() * 999)}`,
    );
    const guest = await createGuest(
      `Guest_${Date.now().toString(36).slice(-4)}_${Math.floor(Math.random() * 999)}`,
    );
    const outsider = await createGuest(
      `Out_${Date.now().toString(36).slice(-4)}_${Math.floor(Math.random() * 999)}`,
    );

    const hostSock = await connectSocket(baseUrl, host.token);
    const guestSock = await connectSocket(baseUrl, guest.token);
    const outsiderSock = await connectSocket(baseUrl, outsider.token);
    openSockets.push(hostSock, guestSock, outsiderSock);

    const createAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      hostSock,
      'room:create',
      { difficulty },
    );
    expect(createAck.ok).toBe(true);

    const joinAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      guestSock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(joinAck.ok).toBe(true);

    return {
      roomId: createAck.room.roomId,
      roomCode: createAck.room.roomCode,
      host,
      guest,
      outsider,
      hostSock,
      guestSock,
      outsiderSock,
    };
  }

  it('enforces host-only start, ready check, duplicate-start guard, room=1-match invariant, and clean match:init without secrets', async () => {
    const ctx = await setupReadyRoom('hard');

    // Starting before guest marks ready fails
    const notReadyAck = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:start',
    );
    expect(notReadyAck.ok).toBe(false);
    expect(notReadyAck.error.code).toBe('PLAYERS_NOT_READY');

    // Outsider cannot start
    const outsiderStart = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.outsiderSock,
      'match:start',
    );
    expect(outsiderStart.ok).toBe(false);
    expect(outsiderStart.error.code).toBe('NOT_IN_ROOM');

    // Guest becomes ready -> Room becomes READY
    const readyAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      ctx.guestSock,
      'room:set_ready',
      { ready: true },
    );
    expect(readyAck.ok).toBe(true);
    expect(readyAck.room.status).toBe('READY');

    // Guest cannot start host-only match:start
    const guestStart = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.guestSock,
      'match:start',
    );
    expect(guestStart.ok).toBe(false);
    expect(guestStart.error.code).toBe('HOST_ONLY');

    // Host starts match -> both receive sanitized match:init with identical track/identity and zero private data
    const initP1Promise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const initP2Promise = waitForEvent<MatchInitPayload>(ctx.guestSock, 'match:init');

    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    expect(startAck.ok).toBe(true);
    expect(startAck.match.phase).toBe('COUNTDOWN');
    expect(server.matchManager.hasActiveMatchForRoom(ctx.roomId)).toBe(true);
    expect(server.matchManager.getActiveMatchCount()).toBe(1);
    // Room status remains READY while match runs independently
    expect(server.roomManager.getRoomById(ctx.roomId)?.status).toBe('READY');

    // Duplicate start is rejected
    const dupStart = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:start',
    );
    expect(dupStart.ok).toBe(false);
    expect(dupStart.error.code).toBe('MATCH_ALREADY_ACTIVE');

    // Cannot mutate difficulty mid-active match
    const midDiff = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'room:set_difficulty',
      { difficulty: 'easy' },
    );
    expect(midDiff.ok).toBe(false);
    expect(midDiff.error.code).toBe('MATCH_ALREADY_ACTIVE');

    const [initP1, initP2] = await Promise.all([initP1Promise, initP2Promise]);
    expect(initP1.matchId).toBe(startAck.match.matchId);
    expect(initP2.matchId).toBe(startAck.match.matchId);
    expect(initP1.roomId).toBe(ctx.roomId);
    expect(initP1.trackSeed).toBe(initP2.trackSeed);
    expect(initP1.courseProfile).toBe('full');
    expect(initP1.difficulty).toBe('hard');
    expect(initP1.localPlayerId).toBe('player1');
    expect(initP2.localPlayerId).toBe('player2');
    expect(initP1.players.player1.userId).toBe(ctx.host.user.userId);
    expect(initP1.players.player2.userId).toBe(ctx.guest.user.userId);

    // Zero private puzzle secrets in emitted match:init payloads
    expect(containsPrivateMatchSecrets(initP1)).toBe(false);
    expect(containsPrivateMatchSecrets(initP2)).toBe(false);
    const rawInit1 = JSON.stringify(initP1);
    expect(rawInit1).not.toContain('correctOptionIndex');
    expect(rawInit1).not.toContain('puzzleSeed');
    expect(rawInit1).not.toContain(String(puzzleSeedSeq));
  });

  it('rejects client-forged physics/progress, stale seq, multi-tab stale overwrites, and unauthorized inputs', async () => {
    const ctx = await setupReadyRoom('easy');
    await emitAck(ctx.guestSock, 'room:set_ready', { ready: true });

    // Connect a second tab for host BEFORE match starts
    const hostTab2 = await connectSocket(baseUrl, ctx.host.token);
    openSockets.push(hostTab2);

    const initP1Promise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    const matchId = startAck.match.matchId;
    await initP1Promise;

    // Input rejected while COUNTDOWN is still active
    const countdownInput = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:input',
      { matchId, seq: 1, input: IDLE_INPUT },
    );
    expect(countdownInput.ok).toBe(false);
    expect(countdownInput.error.code).toBe('MATCH_IN_COUNTDOWN');

    // Advance past 300ms countdown -> RUNNING
    fakeNowMs += 300;
    server.matchManager.pumpMatch(matchId, fakeNowMs);
    expect(server.matchManager.getMatchPhase(matchId)).toBe('RUNNING');

    // Outsider socket cannot control match
    const outsiderInput = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.outsiderSock,
      'match:input',
      { matchId, seq: 1, input: IDLE_INPUT },
    );
    expect(outsiderInput.ok).toBe(false);
    expect(outsiderInput.error.code).toBe('UNAUTHORIZED_MATCH_ACCESS');

    // Clients cannot inject position, progress, hearts, or winner
    for (const forgedField of [
      { position: { x: 0, y: 0, z: -600 } },
      { hearts: 3 },
      { winnerId: 'player1' },
      { currentCheckpointIndex: 5 },
      { dt: 5 },
    ]) {
      const forgedTop = await emitAck<{ ok: boolean; error: { code: string } }>(
        ctx.hostSock,
        'match:input',
        { matchId, seq: 1, input: IDLE_INPUT, ...forgedField },
      );
      expect(forgedTop.ok).toBe(false);
      expect(forgedTop.error.code).toBe('VALIDATION_ERROR');

      const forgedNested = await emitAck<{ ok: boolean; error: { code: string } }>(
        ctx.hostSock,
        'match:input',
        { matchId, seq: 1, input: { ...IDLE_INPUT, ...forgedField } },
      );
      expect(forgedNested.ok).toBe(false);
      expect(forgedNested.error.code).toBe('VALIDATION_ERROR');
    }

    // Valid monotonic input from Host Tab 1
    const ok1 = await emitAck<{ ok: boolean }>(ctx.hostSock, 'match:input', {
      matchId,
      seq: 5,
      input: { forward: true, slide: false, left: false, right: false, jump: false },
    });
    expect(ok1.ok).toBe(true);

    // Duplicate/stale sequence on the owning socket rejected
    const staleAck = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:input',
      { matchId, seq: 5, input: IDLE_INPUT },
    );
    expect(staleAck.ok).toBe(false);
    expect(staleAck.error.code).toBe('STALE_INPUT_SEQUENCE');

    // Second browser tab belonging to the SAME user cannot hijack the slot with lower OR higher seq (even MAX_SAFE_INTEGER)
    for (const hijackSeq of [2, 9999, Number.MAX_SAFE_INTEGER]) {
      const tab2Attempt = await emitAck<{ ok: boolean; error: { code: string } }>(
        hostTab2,
        'match:input',
        { matchId, seq: hijackSeq, input: IDLE_INPUT },
      );
      expect(tab2Attempt.ok).toBe(false);
      expect(tab2Attempt.error.code).toBe('SOCKET_OWNERSHIP_MISMATCH');
    }

    // Second tab for guest also cannot hijack player2 slot even with higher seq
    const guestTab2 = await connectSocket(baseUrl, ctx.guest.token);
    openSockets.push(guestTab2);
    const guestTab2Input = await emitAck<{ ok: boolean; error: { code: string } }>(
      guestTab2,
      'match:input',
      {
        matchId,
        seq: 500,
        input: { forward: true, slide: false, left: false, right: false, jump: false },
      },
    );
    expect(guestTab2Input.ok).toBe(false);
    expect(guestTab2Input.error.code).toBe('SOCKET_OWNERSHIP_MISMATCH');

    // Second tab cannot submit answers on behalf of the owning tab either
    const tab2Answer = await emitAck<{ ok: boolean; error: { code: string } }>(
      hostTab2,
      'match:submit_answer',
      { matchId, optionIndex: 0, checkpointIndex: 0 },
    );
    expect(tab2Answer.ok).toBe(false);
    expect(tab2Answer.error.code).toBe('SOCKET_OWNERSHIP_MISMATCH');

    // Owning Tab 1 continues seamlessly with seq: 6 (seq was never poisoned by Tab 2)
    const ok2 = await emitAck<{ ok: boolean }>(ctx.hostSock, 'match:input', {
      matchId,
      seq: 6,
      input: { forward: true, slide: false, left: false, right: false, jump: false },
    });
    expect(ok2.ok).toBe(true);

    // Advance past one 30Hz tick + 50ms snapshot window -> P1 moves forward, P2 stays at z=0
    const statePromise = waitForEvent<MatchStatePayload>(ctx.hostSock, 'match:state');
    fakeNowMs += 60;
    server.matchManager.pumpMatch(matchId, fakeNowMs);
    const stateEvent = await statePromise;
    expect(stateEvent.snapshot.players.player1.position.z).toBeLessThan(0);
    expect(stateEvent.snapshot.players.player2.position.z).toBe(0);
    expect(containsPrivateMatchSecrets(stateEvent)).toBe(false);
  });

  it('never lets rejected match:start calls from a second guest/host tab overwrite legitimate slot socket ownership', async () => {
    const ctx = await setupReadyRoom('easy');
    await emitAck(ctx.guestSock, 'room:set_ready', { ready: true });

    const guestTab2 = await connectSocket(baseUrl, ctx.guest.token);
    const hostTab2 = await connectSocket(baseUrl, ctx.host.token);
    openSockets.push(guestTab2, hostTab2);

    // Unauthorized Guest Tab 2 calls match:start -> rejected, must NOT overwrite Guest Tab 1 ownership
    const unauthorizedGuestStart = await emitAck<{ ok: boolean; error: { code: string } }>(
      guestTab2,
      'match:start',
    );
    expect(unauthorizedGuestStart.ok).toBe(false);
    expect(unauthorizedGuestStart.error.code).toBe('HOST_ONLY');

    // Host Tab 1 starts the match -> binds P1=hostSock, P2=guestSock (not guestTab2)
    const initP1Promise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const initP2Promise = waitForEvent<MatchInitPayload>(ctx.guestSock, 'match:init');
    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    expect(startAck.ok).toBe(true);
    const matchId = startAck.match.matchId;
    await Promise.all([initP1Promise, initP2Promise]);

    expect(server.matchManager.getControllingSocketId(matchId, ctx.host.user.userId)).toBe(
      ctx.hostSock.id,
    );
    expect(server.matchManager.getControllingSocketId(matchId, ctx.guest.user.userId)).toBe(
      ctx.guestSock.id,
    );

    // Duplicate rejected match:start from Host Tab 2 also preserves active ownership bindings
    const dupHostTab2Start = await emitAck<{ ok: boolean; error: { code: string } }>(
      hostTab2,
      'match:start',
    );
    expect(dupHostTab2Start.ok).toBe(false);
    expect(dupHostTab2Start.error.code).toBe('MATCH_ALREADY_ACTIVE');
    expect(server.matchManager.getControllingSocketId(matchId, ctx.host.user.userId)).toBe(
      ctx.hostSock.id,
    );

    // Transition to RUNNING and confirm Guest Tab 1 keeps control while Guest Tab 2 fails
    fakeNowMs += 300;
    server.matchManager.pumpMatch(matchId, fakeNowMs);

    const guestTab1Input = await emitAck<{ ok: boolean }>(ctx.guestSock, 'match:input', {
      matchId,
      seq: 1,
      input: { forward: true, slide: false, left: false, right: false, jump: false },
    });
    expect(guestTab1Input.ok).toBe(true);

    const guestTab2Input = await emitAck<{ ok: boolean; error: { code: string } }>(
      guestTab2,
      'match:input',
      {
        matchId,
        seq: 99,
        input: IDLE_INPUT,
      },
    );
    expect(guestTab2Input.ok).toBe(false);
    expect(guestTab2Input.error.code).toBe('SOCKET_OWNERSHIP_MISMATCH');
  });

  it('scopes puzzle prompts per receiver, validates answers server-side, resolves simultaneous DRAW cleanly, and blocks post-finish submissions', async () => {
    const ctx = await setupReadyRoom('medium');
    await emitAck(ctx.guestSock, 'room:set_ready', { ready: true });

    const initP1Promise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    const matchId = startAck.match.matchId;
    const initP1 = await initP1Promise;

    const clientTrack = createTrackConfig({
      checkpointCount: 5,
      seed: initP1.trackSeed,
      courseProfile: initP1.courseProfile,
      difficulty: initP1.difficulty,
    });

    // Advance past 300ms countdown into RUNNING
    fakeNowMs += 300;
    server.matchManager.pumpMatch(matchId, fakeNowMs);

    // Missing checkpointIndex rejected by strict schema validation
    const missingCpAns = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:submit_answer',
      { matchId, optionIndex: 0 },
    );
    expect(missingCpAns.ok).toBe(false);
    expect(missingCpAns.error.code).toBe('VALIDATION_ERROR');

    // Early answer submission rejected
    const earlyAns = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:submit_answer',
      { matchId, optionIndex: 0, checkpointIndex: 0 },
    );
    expect(earlyAns.ok).toBe(false);
    expect(earlyAns.error.code).toBe('NOT_AT_CHECKPOINT');

    // Outsider answer submission rejected
    const outsiderAns = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.outsiderSock,
      'match:submit_answer',
      { matchId, optionIndex: 0, checkpointIndex: 0 },
    );
    expect(outsiderAns.ok).toBe(false);
    expect(outsiderAns.error.code).toBe('UNAUTHORIZED_MATCH_ACCESS');

    // Drive Player 1 only to Checkpoint 0 first so we verify per-player activePuzzle prompt scoping
    let seq1 = 0;
    for (let i = 0; i < 650; i += 1) {
      fakeNowMs += 34;
      const snap1 = server.matchManager.getMatchSnapshotForUser(matchId, ctx.host.user.userId)!;
      if (snap1.players.player1.status === 'AT_CHECKPOINT') break;
      const input1 = buildClientCourseInput(snap1, clientTrack, 'player1');
      seq1 += 1;
      const inputAck = await emitAck<{ ok: boolean }>(ctx.hostSock, 'match:input', {
        matchId,
        seq: seq1,
        input: input1,
      });
      expect(inputAck.ok).toBe(true);
      server.matchManager.stepFixedTick(matchId);
    }

    const p1AtCp = server.matchManager.getMatchSnapshotForUser(matchId, ctx.host.user.userId)!;
    const p2ViewWhileP1AtCp = server.matchManager.getMatchSnapshotForUser(
      matchId,
      ctx.guest.user.userId,
    )!;
    expect(p1AtCp.players.player1.status).toBe('AT_CHECKPOINT');
    expect(p1AtCp.players.player1.activePuzzle).not.toBeNull();
    expect(containsPrivateMatchSecrets(p1AtCp)).toBe(false);
    // Player 2 NEVER receives Player 1's activePuzzle prompt
    expect(p2ViewWhileP1AtCp.players.player1.activePuzzle).toBeNull();

    // Stop P1 cleanly, drive Player 2 to Checkpoint 0 as well
    seq1 += 1;
    fakeNowMs += 34;
    await emitAck(ctx.hostSock, 'match:input', { matchId, seq: seq1, input: IDLE_INPUT });
    let seq2 = 0;
    for (let i = 0; i < 650; i += 1) {
      fakeNowMs += 34;
      const snap2 = server.matchManager.getMatchSnapshotForUser(matchId, ctx.guest.user.userId)!;
      if (snap2.players.player2.status === 'AT_CHECKPOINT') break;
      const input2 = buildClientCourseInput(snap2, clientTrack, 'player2');
      seq2 += 1;
      const inputAck = await emitAck<{ ok: boolean }>(ctx.guestSock, 'match:input', {
        matchId,
        seq: seq2,
        input: input2,
      });
      expect(inputAck.ok).toBe(true);
      server.matchManager.stepFixedTick(matchId);
    }
    const p2AtCp = server.matchManager.getMatchSnapshotForUser(matchId, ctx.guest.user.userId)!;
    expect(p2AtCp.players.player2.status).toBe('AT_CHECKPOINT');
    expect(p2AtCp.players.player2.activePuzzle?.id).toBe(p1AtCp.players.player1.activePuzzle?.id);

    // Invalid option index & wrong checkpointIndex rejected
    const badOpt = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:submit_answer',
      { matchId, optionIndex: 9, checkpointIndex: 0 },
    );
    expect(badOpt.ok).toBe(false);
    expect(badOpt.error.code).toBe('INVALID_OPTION');

    const badCp = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:submit_answer',
      { matchId, optionIndex: 0, checkpointIndex: 3 },
    );
    expect(badCp.ok).toBe(false);
    expect(badCp.error.code).toBe('WRONG_CHECKPOINT');

    // Look up authoritative puzzle in server-only ONLINE_PUZZLE_POOL and resolve shuffled option indexes
    const activePrompt = p1AtCp.players.player1.activePuzzle!;
    const serverPuzzle = ONLINE_PUZZLE_POOL.find(
      (p) => p.id === activePrompt.id,
    )!;
    expect(serverPuzzle).toBeDefined();
    const correctAnswerText = serverPuzzle.options[serverPuzzle.correctOptionIndex];
    const shuffledCorrectIdx = activePrompt.options.indexOf(correctAnswerText);
    expect(shuffledCorrectIdx).toBeGreaterThanOrEqual(0);
    const wrongChoices = activePrompt.options
      .map((_, idx) => idx)
      .filter((idx) => idx !== shuffledCorrectIdx);
    expect(wrongChoices.length).toBeGreaterThanOrEqual(3);

    // Submit wrong #1 & #2 together on same tick -> hearts drop 3 -> 2 -> 1 cleanly
    for (const round of [0, 1]) {
      const ack1 = await emitAck<{ ok: boolean } & Partial<SubmitAnswerAckResult>>(
        ctx.hostSock,
        'match:submit_answer',
        { matchId, optionIndex: wrongChoices[round], checkpointIndex: 0 },
      );
      expect(ack1.ok).toBe(true);
      expect(ack1.queued).toBe(true);
      // Ack never leaks answer correctness or answer keys
      expect(containsPrivateMatchSecrets(ack1)).toBe(false);
      expect('correct' in ack1).toBe(false);

      // Duplicate submission in same tick before tick fires rejected
      const dupQueueAck = await emitAck<{ ok: boolean; error: { code: string } }>(
        ctx.hostSock,
        'match:submit_answer',
        { matchId, optionIndex: wrongChoices[round], checkpointIndex: 0 },
      );
      expect(dupQueueAck.ok).toBe(false);
      expect(dupQueueAck.error.code).toBe('DUPLICATE_SUBMISSION');

      const ack2 = await emitAck<{ ok: boolean; queued?: boolean }>(
        ctx.guestSock,
        'match:submit_answer',
        { matchId, optionIndex: wrongChoices[round], checkpointIndex: 0 },
      );
      expect(ack2.ok).toBe(true);
      expect(ack2.queued).toBe(true);

      server.matchManager.stepFixedTick(matchId);

      // Cooldown prevents immediate retry
      const cooldownAck = await emitAck<{ ok: boolean; error: { code: string } }>(
        ctx.hostSock,
        'match:submit_answer',
        { matchId, optionIndex: shuffledCorrectIdx, checkpointIndex: 0 },
      );
      expect(cooldownAck.ok).toBe(false);
      expect(cooldownAck.error.code).toBe('COOLDOWN_ACTIVE');

      // Wait out 0.75s cooldown (24 ticks @ 1/30s = 0.80s)
      for (let t = 0; t < 24; t += 1) {
        fakeNowMs += 34;
        server.matchManager.stepFixedTick(matchId);
      }
    }

    // Wrong #3 submitted by both players before next tick -> simultaneous elimination DRAW!
    const finishedP1Promise = waitForEvent<MatchFinishedPayload>(ctx.hostSock, 'match:finished');
    const finishedP2Promise = waitForEvent<MatchFinishedPayload>(ctx.guestSock, 'match:finished');

    const finalWrong1 = await emitAck<{ ok: boolean }>(ctx.hostSock, 'match:submit_answer', {
      matchId,
      optionIndex: wrongChoices[2],
      checkpointIndex: 0,
    });
    const finalWrong2 = await emitAck<{ ok: boolean }>(ctx.guestSock, 'match:submit_answer', {
      matchId,
      optionIndex: wrongChoices[2],
      checkpointIndex: 0,
    });
    expect(finalWrong1.ok).toBe(true);
    expect(finalWrong2.ok).toBe(true);

    server.matchManager.stepFixedTick(matchId);
    const [finP1, finP2] = await Promise.all([finishedP1Promise, finishedP2Promise]);
    expect(finP1.finishReason).toBe('DRAW');
    expect(finP1.winnerId).toBeNull();
    expect(finP2.finishReason).toBe('DRAW');
    expect(finP2.winnerId).toBeNull();
    expect(finP1.elapsedSeconds).toBeGreaterThan(0);
    expect(finP1.snapshot.players.player1.hearts).toBe(0);
    expect(finP1.snapshot.players.player2.hearts).toBe(0);
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
    expect(server.matchManager.hasActiveMatchForRoom(ctx.roomId)).toBe(false);

    // Post-finish inputs and answer submissions rejected cleanly
    const postInput = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:input',
      { matchId, seq: seq1 + 5, input: IDLE_INPUT },
    );
    expect(postInput.ok).toBe(false);
    expect(postInput.error.code).toBe('MATCH_FINISHED');

    const postAnswer = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.hostSock,
      'match:submit_answer',
      { matchId, optionIndex: serverPuzzle.correctOptionIndex, checkpointIndex: 0 },
    );
    expect(postAnswer.ok).toBe(false);
    expect(postAnswer.error.code).toBe('MATCH_FINISHED');
  });

  it('determines correct answer server-side to unlock gate and finishes single-winner elimination cleanly', async () => {
    const ctx = await setupReadyRoom('easy');
    await emitAck(ctx.guestSock, 'room:set_ready', { ready: true });

    const initP1Promise = waitForEvent<MatchInitPayload>(ctx.hostSock, 'match:init');
    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    const matchId = startAck.match.matchId;
    const initP1 = await initP1Promise;
    const clientTrack = createTrackConfig({
      checkpointCount: 5,
      seed: initP1.trackSeed,
      courseProfile: initP1.courseProfile,
      difficulty: initP1.difficulty,
    });

    fakeNowMs += 300;
    server.matchManager.pumpMatch(matchId, fakeNowMs);

    // Both reach Checkpoint 0
    let seq1 = 0;
    let seq2 = 0;
    for (let i = 0; i < 650; i += 1) {
      fakeNowMs += 34;
      const s1 = server.matchManager.getMatchSnapshotForUser(matchId, ctx.host.user.userId)!;
      const s2 = server.matchManager.getMatchSnapshotForUser(matchId, ctx.guest.user.userId)!;
      if (
        s1.players.player1.status === 'AT_CHECKPOINT' &&
        s2.players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
      if (s1.players.player1.status === 'RACING') {
        seq1 += 1;
        const a1 = await emitAck<{ ok: boolean }>(ctx.hostSock, 'match:input', {
          matchId,
          seq: seq1,
          input: buildClientCourseInput(s1, clientTrack, 'player1'),
        });
        expect(a1.ok).toBe(true);
      }
      if (s2.players.player2.status === 'RACING') {
        seq2 += 1;
        const a2 = await emitAck<{ ok: boolean }>(ctx.guestSock, 'match:input', {
          matchId,
          seq: seq2,
          input: buildClientCourseInput(s2, clientTrack, 'player2'),
        });
        expect(a2.ok).toBe(true);
      }
      server.matchManager.stepFixedTick(matchId);
    }

    const p1Snap = server.matchManager.getMatchSnapshotForUser(matchId, ctx.host.user.userId)!;
    const p1Prompt = p1Snap.players.player1.activePuzzle!;
    const p2Snap = server.matchManager.getMatchSnapshotForUser(matchId, ctx.guest.user.userId)!;
    const p2Prompt = p2Snap.players.player2.activePuzzle!;
    expect(p1Prompt.id).toBe(p2Prompt.id);
    expect(p1Prompt.options).toEqual(p2Prompt.options);

    const serverPuzzle = ONLINE_PUZZLE_POOL.find(
      (p) => p.id === p1Prompt.id,
    )!;
    const shuffledCorrectIdx = p1Prompt.options.indexOf(
      serverPuzzle.options[serverPuzzle.correctOptionIndex],
    );
    expect(shuffledCorrectIdx).toBeGreaterThanOrEqual(0);
    const wrongChoices = p1Prompt.options
      .map((_, idx) => idx)
      .filter((idx) => idx !== shuffledCorrectIdx);

    // P1 submits the real answer -> unlocks Gate 0 cleanly
    await emitAck(ctx.hostSock, 'match:submit_answer', {
      matchId,
      optionIndex: shuffledCorrectIdx,
      checkpointIndex: 0,
    });
    server.matchManager.stepFixedTick(matchId);

    const p1UnlockedSnap = server.matchManager.getMatchSnapshotForUser(
      matchId,
      ctx.host.user.userId,
    )!;
    expect(p1UnlockedSnap.players.player1.checkpoints[0].status).toBe('UNLOCKED');
    expect(p1UnlockedSnap.players.player1.checkpoints[0].feedback.explanation).toBe(
      serverPuzzle.explanation,
    );
    expect(p1UnlockedSnap.players.player1.currentCheckpointIndex).toBe(1);

    // P2 submits 3 wrong answers -> P2 eliminated, P1 wins cleanly via ELIMINATION
    for (let r = 0; r < 2; r += 1) {
      await emitAck(ctx.guestSock, 'match:submit_answer', {
        matchId,
        optionIndex: wrongChoices[r],
        checkpointIndex: 0,
      });
      server.matchManager.stepFixedTick(matchId);
      for (let t = 0; t < 24; t += 1) {
        fakeNowMs += 34;
        server.matchManager.stepFixedTick(matchId);
      }
    }

    const finPromise = waitForEvent<MatchFinishedPayload>(ctx.hostSock, 'match:finished');
    await emitAck(ctx.guestSock, 'match:submit_answer', {
      matchId,
      optionIndex: wrongChoices[2],
      checkpointIndex: 0,
    });
    server.matchManager.stepFixedTick(matchId);

    const fin = await finPromise;
    expect(fin.finishReason).toBe('ELIMINATION');
    expect(fin.winnerId).toBe('player1');
    expect(fin.snapshot.players.player2.status).toBe('ELIMINATED');
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
  });

  it('cleans up active match and timers immediately on room closure/leave', async () => {
    const ctx = await setupReadyRoom('easy');
    await emitAck(ctx.guestSock, 'room:set_ready', { ready: true });

    const startAck = await emitAck<{ ok: boolean; match: StartMatchResult }>(
      ctx.hostSock,
      'match:start',
    );
    expect(server.matchManager.hasActiveMatchForRoom(ctx.roomId)).toBe(true);
    expect(server.matchManager.getActiveMatchCount()).toBe(1);

    // Host leaves explicitly -> room closes, awards forfeit finish, and cleans up match runtime cleanly
    const finishedPromise = waitForEvent<MatchFinishedPayload>(ctx.guestSock, 'match:finished');
    const closedPromise = waitForEvent<{ roomId: string; reason: string }>(
      ctx.guestSock,
      'room:closed',
    );
    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      ctx.hostSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);
    const [finished, closed] = await Promise.all([finishedPromise, closedPromise]);
    expect(finished.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(finished.winnerId).toBe('player2');
    expect(closed.roomId).toBe(ctx.roomId);
    expect(server.matchManager.hasActiveMatchForRoom(ctx.roomId)).toBe(false);
    expect(server.matchManager.getActiveMatchCount()).toBe(0);

    // Further submissions against forfeited/finished match are rejected
    const afterClose = await emitAck<{ ok: boolean; error: { code: string } }>(
      ctx.guestSock,
      'match:input',
      { matchId: startAck.match.matchId, seq: 1, input: IDLE_INPUT },
    );
    expect(afterClose.ok).toBe(false);
    expect(afterClose.error.code).toBe('MATCH_FINISHED');
  });

  it('drives real interval 30Hz ticks and 20Hz snapshots when autoScheduleLoops is enabled and clears timers cleanly', async () => {
    const liveManager = new OnlineMatchManager({
      countdownMs: 30,
      autoScheduleLoops: true,
    });
    const initEvents: MatchInitPayload[] = [];
    const stateEvents: MatchStatePayload[] = [];
    liveManager.setEmitter({
      emitMatchInit: (_uid, payload) => initEvents.push(payload),
      emitMatchState: (_uid, payload) => stateEvents.push(payload),
      emitMatchFinished: () => undefined,
    });

    const room: RoomSnapshot = {
      roomId: '11111111-1111-4111-8111-111111111111',
      roomCode: 'LIVE99',
      hostUserId: 'u1',
      difficulty: 'easy',
      status: 'READY',
      capacity: 2,
      participants: [],
      slots: {
        player1: {
          userId: 'u1',
          username: 'P1',
          friendCode: 'DSA-111111',
          level: 1,
          appearance: {
            primaryColor: '#1d4ed8',
            accentColor: '#38bdf8',
            visorColor: '#0f172a',
            accessory: 'fin',
          },
          slot: 'player1',
          isHost: true,
          isReady: true,
        },
        player2: {
          userId: 'u2',
          username: 'P2',
          friendCode: 'DSA-222222',
          level: 1,
          appearance: {
            primaryColor: '#dc2626',
            accentColor: '#fb7185',
            visorColor: '#0f172a',
            accessory: 'antenna',
          },
          slot: 'player2',
          isHost: false,
          isReady: true,
        },
      },
    };

    const started = liveManager.startMatchForRoom(room, 'u1');
    expect(initEvents).toHaveLength(2);

    // Wait briefly (~140ms) for real interval loop to transition COUNTDOWN -> RUNNING and broadcast snapshots
    await new Promise((resolve) => setTimeout(resolve, 140));

    expect(liveManager.getMatchPhase(started.matchId)).toBe('RUNNING');
    expect(stateEvents.length).toBeGreaterThanOrEqual(2);
    const lastState = stateEvents[stateEvents.length - 1];
    expect(lastState.snapshot.tick).toBeGreaterThanOrEqual(1);
    expect(containsPrivateMatchSecrets(lastState)).toBe(false);

    liveManager.clear();
    expect(liveManager.getActiveMatchCount()).toBe(0);
    const countAtStop = stateEvents.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(stateEvents.length).toBe(countAtStop);
  });
});
