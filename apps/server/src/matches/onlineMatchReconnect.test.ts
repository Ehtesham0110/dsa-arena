import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { IDLE_INPUT } from '@dsa-arena/shared';
import type { PlayerId } from '@dsa-arena/shared';
import { createServerApp } from '../app';
import type { ServerBundle } from '../app';
import { connectDatabase, disconnectDatabase } from '../db/connection';
import { FriendshipModel } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { MatchHistoryModel } from '../models/MatchHistory';
import { UserModel } from '../models/User';
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';
import {
  DEFAULT_RECONNECT_GRACE_MS,
  OnlineMatchManager,
} from './OnlineMatchManager';
import type {
  MatchConnectionStatusPayload,
  MatchFinishedPayload,
  MatchInitPayload,
  MatchStatePayload,
  ReconnectMatchResult,
  StartMatchResult,
} from './OnlineMatchManager';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_m475_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const TEST_MONGO_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

async function connectSocket(
  baseUrl: string,
  token: string,
  setupListeners?: (socket: Socket) => void,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    });
    setupListeners?.(socket);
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

function makeTestRoom(p1Id = 'u1', p2Id = 'u2'): RoomSnapshot {
  return {
    roomId: '22222222-2222-4222-8222-222222222222',
    roomCode: 'RCVR99',
    hostUserId: p1Id,
    difficulty: 'medium',
    status: 'READY',
    capacity: 2,
    participants: [],
    slots: {
      player1: {
        userId: p1Id,
        username: 'HostRunner',
        friendCode: 'DSA-111111',
        level: 2,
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
        username: 'GuestRunner',
        friendCode: 'DSA-222222',
        level: 3,
        appearance: {
          primaryColor: '#f97316',
          accentColor: '#fde047',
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

describe('Milestone 4.7.5: Reconnection & Match Recovery', () => {
  let server: ServerBundle;
  let baseUrl = '';
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    await connectDatabase(TEST_MONGO_URI);
  });

  beforeEach(async () => {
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
      sessionSecret: 'm475-reconnect-test-secret-0123456789',
      nodeEnv: 'test',
      matchOptions: {
        countdownMs: 900,
        reconnectGraceMs: DEFAULT_RECONNECT_GRACE_MS,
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

  async function setupReadyMatch(): Promise<{
    readonly p1: GuestAuthResponse;
    readonly p2: GuestAuthResponse;
    readonly p1Sock: Socket;
    readonly p2Sock: Socket;
    readonly room: RoomSnapshot;
    readonly matchId: string;
    readonly p1Init: MatchInitPayload;
    readonly p2Init: MatchInitPayload;
  }> {
    const p1 = await createGuest('ReconnHost');
    const p2 = await createGuest('ReconnGuest');
    const p1Sock = await connectSocket(baseUrl, p1.token);
    const p2Sock = await connectSocket(baseUrl, p2.token);
    openSockets.push(p1Sock, p2Sock);

    const createAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      p1Sock,
      'room:create',
      { difficulty: 'easy' },
    );
    expect(createAck.ok).toBe(true);

    const joinAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      p2Sock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(joinAck.ok).toBe(true);

    const readyAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      p2Sock,
      'room:set_ready',
      { ready: true },
    );
    expect(readyAck.ok).toBe(true);

    const p1InitPromise = waitForEvent<MatchInitPayload>(p1Sock, 'match:init');
    const p2InitPromise = waitForEvent<MatchInitPayload>(p2Sock, 'match:init');
    const startAck = await emitAck<{ ok: true; match: StartMatchResult }>(
      p1Sock,
      'match:start',
      { roomId: createAck.room.roomId },
    );
    expect(startAck.ok).toBe(true);
    const [p1Init, p2Init] = await Promise.all([p1InitPromise, p2InitPromise]);

    return {
      p1,
      p2,
      p1Sock,
      p2Sock,
      room: readyAck.room,
      matchId: startAck.match.matchId,
      p1Init,
      p2Init,
    };
  }

  it('allows disconnect and automatic reconnection during COUNTDOWN on a new socket ID without resetting countdown or rejecting unauthorized tabs', async () => {
    const { p1, p2, p1Sock, p2Sock, room, matchId } = await setupReadyMatch();
    const intruder = await createGuest('IntruderTab');
    const intruderSock = await connectSocket(baseUrl, intruder.token);
    openSockets.push(intruderSock);

    // 1. Unauthorized user cannot take over P2 slot
    const unauthReconnect = await emitAck<{ ok: false; error: { code: string } }>(
      intruderSock,
      'match:reconnect',
      { matchId },
    );
    expect(unauthReconnect.ok).toBe(false);
    expect(unauthReconnect.error.code).toBe('UNAUTHORIZED_MATCH_ACCESS');

    // 2. Second tab for P2 while Tab 1 is still connected is rejected cleanly
    const p2SecondTab = await connectSocket(baseUrl, p2.token);
    openSockets.push(p2SecondTab);
    const takeoverAttempt = await emitAck<{ ok: false; error: { code: string } }>(
      p2SecondTab,
      'match:reconnect',
      { matchId },
    );
    expect(takeoverAttempt.ok).toBe(false);
    expect(takeoverAttempt.error.code).toBe('SOCKET_OWNERSHIP_MISMATCH');

    // Disconnecting the uncontrolling second tab does NOT disconnect P2
    p2SecondTab.close();
    await new Promise((r) => setTimeout(r, 40));
    expect(server.matchManager.hasDisconnectedSlotForUser(p2.user.userId)).toBe(false);

    // 3. P2's controlling socket disconnects during COUNTDOWN -> P1 notified, room preserved
    const p1ConnLostPromise = waitForEvent<MatchConnectionStatusPayload>(
      p1Sock,
      'match:connection_status',
    );
    p2Sock.close();
    const connLost = await p1ConnLostPromise;
    expect(connLost.connections.player2.connected).toBe(false);
    expect(connLost.connections.player2.graceRemainingMs).toBeGreaterThan(25_000);
    expect(server.roomManager.getRoomById(room.roomId)).not.toBeNull();

    // 4. P2 reconnects on a new socket during countdown -> receives match:init with remaining countdown & original lane
    const p1RestoredNoticePromise = waitForEvent<MatchConnectionStatusPayload>(
      p1Sock,
      'match:connection_status',
    );
    let p2InitPromise!: Promise<MatchInitPayload>;
    const p2RestoredSock = await connectSocket(baseUrl, p2.token, (sock) => {
      p2InitPromise = waitForEvent<MatchInitPayload>(sock, 'match:init');
    });
    openSockets.push(p2RestoredSock);

    const [p2RecoveredInit, p1RestoredNotice] = await Promise.all([
      p2InitPromise,
      p1RestoredNoticePromise,
    ]);
    expect(p2RecoveredInit.matchId).toBe(matchId);
    expect(p2RecoveredInit.localPlayerId).toBe('player2');
    expect(p2RecoveredInit.snapshot.phase).toBe('COUNTDOWN');
    expect(p2RecoveredInit.countdownRemainingMs ?? 0).toBeGreaterThan(0);
    expect(p2RecoveredInit.countdownRemainingMs ?? 0).toBeLessThan(900);
    expect(p1RestoredNotice.connections.player2.connected).toBe(true);

    // Cleanup test sockets cleanly
    void p1;
  }, 10_000);

  it('preserves position, hearts, checkpoint, and match timer across active race disconnect/reconnect and accepts new inputs/answers from new socket', async () => {
    const { p2, p1Sock, p2Sock, matchId } = await setupReadyMatch();

    // Wait for COUNTDOWN -> RUNNING
    await new Promise((r) => setTimeout(r, 960));
    expect(server.matchManager.getMatchPhase(matchId)).toBe('RUNNING');

    // Move P2 forward for several ticks with monotonic seq
    for (let seq = 1; seq <= 4; seq += 1) {
      const ack = await emitAck<{ ok: boolean }>(p2Sock, 'match:input', {
        matchId,
        seq,
        input: { forward: true, slide: false, left: false, right: false, jump: false },
      });
      expect(ack.ok).toBe(true);
      await new Promise((r) => setTimeout(r, 40));
    }

    // Simulate P2 browser refresh (socket closes -> new socket connects after 120ms)
    const oppDisconnectPromise = waitForEvent<MatchConnectionStatusPayload>(
      p1Sock,
      'match:connection_status',
    );
    p2Sock.close();
    const oppDisc = await oppDisconnectPromise;
    expect(oppDisc.connections.player2.connected).toBe(false);

    const snapAtDisconnect = server.matchManager.getMatchSnapshotForUser(
      matchId,
      p2.user.userId,
    )!;
    const savedZ = snapAtDisconnect.players.player2.position.z;
    const savedElapsed = snapAtDisconnect.elapsedSeconds;
    expect(savedZ).toBeLessThan(0);

    await new Promise((r) => setTimeout(r, 120));

    let autoInitPromise!: Promise<MatchInitPayload>;
    const p2RefreshedSock = await connectSocket(baseUrl, p2.token, (sock) => {
      autoInitPromise = waitForEvent<MatchInitPayload>(sock, 'match:init');
    });
    openSockets.push(p2RefreshedSock);
    const autoInit = await autoInitPromise;

    expect(autoInit.matchId).toBe(matchId);
    expect(autoInit.localPlayerId).toBe('player2');
    expect(autoInit.lastInputSeq).toBe(4);
    expect(autoInit.snapshot.elapsedSeconds).toBeGreaterThanOrEqual(savedElapsed);
    expect(autoInit.snapshot.players.player2.position.z).toBeCloseTo(savedZ, 3);
    expect(autoInit.snapshot.players.player2.hearts).toBe(3);

    // Resumed input using restored sequence + 1 succeeds immediately on new socket
    const postReconnectInput = await emitAck<{ ok: boolean }>(
      p2RefreshedSock,
      'match:input',
      {
        matchId,
        seq: (autoInit.lastInputSeq ?? 0) + 1,
        input: { forward: true, slide: false, left: false, right: false, jump: false },
      },
    );
    expect(postReconnectInput.ok).toBe(true);

    // Idempotent explicit match:reconnect on the same already-restored socket also succeeds
    const explicitReconnect = await emitAck<{ ok: true } & ReconnectMatchResult>(
      p2RefreshedSock,
      'match:reconnect',
      { matchId },
    );
    expect(explicitReconnect.ok).toBe(true);
    expect(explicitReconnect.restored).toBe(true);
  }, 10_000);

  it('handles grace expiration forfeit, repeated disconnects, both players disconnecting, post-finish rejection, and timer cleanup deterministically', async () => {
    let nowMs = 1_000_000;
    const emittedInit: MatchInitPayload[] = [];
    const emittedState: MatchStatePayload[] = [];
    const emittedFinished: MatchFinishedPayload[] = [];
    const emittedConn: MatchConnectionStatusPayload[] = [];
    const forfeits: Array<{ matchId: string; roomId: string; winnerId: PlayerId | null }> = [];

    const manager = new OnlineMatchManager({
      now: () => nowMs,
      countdownMs: 0,
      reconnectGraceMs: 30_000,
      autoScheduleLoops: false,
      trackSeedFactory: () => 4444,
      puzzleSeedFactory: () => 8888,
      onMatchForfeit: (info) =>
        forfeits.push({ matchId: info.matchId, roomId: info.roomId, winnerId: info.winnerId }),
    });
    manager.setEmitter({
      emitMatchInit: (_uid, p) => emittedInit.push(p),
      emitMatchState: (_uid, p) => emittedState.push(p),
      emitMatchFinished: (_uid, p) => emittedFinished.push(p),
      emitConnectionStatus: (_uid, p) => emittedConn.push(p),
    });

    const room = makeTestRoom('u1', 'u2');
    const started = manager.startMatchForRoom(room, 'u1', room.roomId, {
      player1: 'sock-1',
      player2: 'sock-2',
    });

    // Advance one tick so player1 moves forward
    manager.submitPlayerInput('u1', {
      matchId: started.matchId,
      seq: 1,
      input: { ...IDLE_INPUT, forward: true },
    }, 'sock-1');
    nowMs += 40;
    manager.pumpMatch(started.matchId, nowMs);

    // P2 disconnects -> repeated disconnect does not extend deadline
    expect(manager.handlePlayerDisconnect('u2', 'sock-2')).toBe(true);
    expect(manager.handlePlayerDisconnect('u2', 'sock-2')).toBe(false);
    const connBeforeAdvance = manager.getConnectionSnapshot(started.matchId, nowMs)!;
    expect(connBeforeAdvance.player2.connected).toBe(false);
    expect(connBeforeAdvance.player2.graceRemainingMs).toBe(30_000);

    // Advancing 29.9s keeps match active & preserves P2
    nowMs += 29_900;
    manager.pumpMatch(started.matchId, nowMs);
    expect(manager.getMatchPhase(started.matchId)).toBe('RUNNING');
    expect(emittedFinished).toHaveLength(0);

    // Crossing 30.0s expires P2 grace -> P1 wins by DISCONNECT_FORFEIT and cleans up
    nowMs += 100;
    expect(manager.pumpMatch(started.matchId, nowMs)).toBe(true);
    expect(manager.getActiveMatchCount()).toBe(0);
    expect(forfeits).toHaveLength(1);
    expect(forfeits[0].winnerId).toBe('player1');
    expect(emittedFinished).toHaveLength(2);
    expect(emittedFinished[0].finishReason).toBe('DISCONNECT_FORFEIT');
    expect(emittedFinished[0].winnerId).toBe('player1');

    // Reconnection attempt after match completion is strictly rejected
    expect(() => manager.reconnectPlayer('u2', 'sock-2-new', started.matchId)).toThrowError(
      /already finished/i,
    );

    // Mutual simultaneous disconnect expiration -> winnerId null (DISCONNECT_FORFEIT draw)
    emittedFinished.length = 0;
    const room2 = makeTestRoom('u3', 'u4');
    const started2 = manager.startMatchForRoom(room2, 'u3', room2.roomId, {
      player1: 'sock-3',
      player2: 'sock-4',
    });
    expect(manager.handlePlayerDisconnect('u3', 'sock-3')).toBe(true);
    expect(manager.handlePlayerDisconnect('u4', 'sock-4')).toBe(true);

    // Within grace period, u3 reconnects cleanly with new socket before expiry
    nowMs += 10_000;
    const restored3 = manager.reconnectPlayer('u3', 'sock-3b', started2.matchId);
    expect(restored3.restored).toBe(true);
    expect(manager.getControllingSocketId(started2.matchId, 'u3')).toBe('sock-3b');

    // Now test both disconnecting at same timestamp & expiring simultaneously
    expect(manager.handlePlayerDisconnect('u3', 'sock-3b')).toBe(true);
    nowMs += 31_000;
    manager.pumpMatch(started2.matchId, nowMs);
    expect(manager.getActiveMatchCount()).toBe(0);
    expect(emittedFinished.some((f) => f.winnerId === null && f.finishReason === 'DISCONNECT_FORFEIT')).toBe(true);
  });
});
