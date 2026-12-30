import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { IDLE_INPUT } from '@dsa-arena/shared';
import { createServerApp } from '../app';
import type { ServerBundle } from '../app';
import { connectDatabase, disconnectDatabase } from '../db/connection';
import { FriendshipModel } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { MatchHistoryModel } from '../models/MatchHistory';
import { UserModel } from '../models/User';
import type { MatchFinishedPayload, StartMatchResult } from '../matches/OnlineMatchManager';
import type { RoomSnapshot } from '../rooms/RoomManager';
import type { PublicUserProfile } from '../services/authService';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_stab1_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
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

describe('Stabilization Phase 1: Socket Safety & Active Match Leave Forfeit', () => {
  let server: ServerBundle;
  let baseUrl: string;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    const config = {
      port: 0,
      host: '127.0.0.1',
      mongoUri: TEST_MONGO_URI,
      corsOrigin: '*',
      sessionSecret: 'stab1-test-secret-0123456789',
      sessionTtlMs: 3_600_000,
    };
    await connectDatabase(TEST_MONGO_URI);
    server = await createServerApp({
      ...config,
      matchOptions: {
        countdownMs: 120,
        autoScheduleLoops: true,
      },
    });
    baseUrl = await server.app.listen({ port: 0, host: '127.0.0.1' });
  });

  beforeEach(async () => {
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

  async function setupStartedMatch(): Promise<{
    host: GuestAuthResponse;
    guest: GuestAuthResponse;
    hostSock: Socket;
    guestSock: Socket;
    roomId: string;
    matchId: string;
  }> {
    const host = await createGuest(`Host_${Math.floor(Math.random() * 10000)}`);
    const guest = await createGuest(`Guest_${Math.floor(Math.random() * 10000)}`);
    const hostSock = await connectSocket(baseUrl, host.token);
    const guestSock = await connectSocket(baseUrl, guest.token);
    openSockets.push(hostSock, guestSock);

    const createAck = await emitAck<{ ok: true; room: RoomSnapshot }>(
      hostSock,
      'room:create',
      { difficulty: 'easy' },
    );
    expect(createAck.ok).toBe(true);

    const joinAck = await emitAck<{ ok: true; room: RoomSnapshot }>(
      guestSock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(joinAck.ok).toBe(true);

    const readyAck = await emitAck<{ ok: true; room: RoomSnapshot }>(
      guestSock,
      'room:set_ready',
      { ready: true },
    );
    expect(readyAck.ok).toBe(true);

    const initP1 = waitForEvent(hostSock, 'match:init');
    const initP2 = waitForEvent(guestSock, 'match:init');
    const startAck = await emitAck<{ ok: true; match: StartMatchResult }>(
      hostSock,
      'match:start',
      { roomId: createAck.room.roomId },
    );
    expect(startAck.ok).toBe(true);
    await Promise.all([initP1, initP2]);

    return {
      host,
      guest,
      hostSock,
      guestSock,
      roomId: createAck.room.roomId,
      matchId: startAck.match.matchId,
    };
  }

  it('Bug 1: handles malformed non-function ack callbacks and invalid payloads without crashing', async () => {
    const user = await createGuest('MalformedTester');
    const sock = await connectSocket(baseUrl, user.token);
    openSockets.push(sock);

    const createAck = await emitAck<{ ok: true; room: RoomSnapshot }>(
      sock,
      'room:create',
      { difficulty: 'medium' },
    );
    expect(createAck.ok).toBe(true);

    // Emit malformed callback arguments (string, number, object) across handlers
    sock.emit('room:create', { difficulty: 'easy' }, 'not-a-function');
    sock.emit('room:join', { roomCode: 'INVALID' }, 12345);
    sock.emit('room:invite_friend', { recipientId: user.user.userId }, { bad: true });
    sock.emit('room:respond_invite', { inviteId: 'bad', action: 'ACCEPT' }, 'bad-ack');
    sock.emit('room:set_ready', { ready: true }, 'not-a-fn');
    sock.emit('room:set_difficulty', { difficulty: 'hard' }, 999);
    sock.emit('match:start', { roomId: createAck.room.roomId }, 'bad-ack');
    sock.emit('match:input', { matchId: 'bad', seq: 1, input: IDLE_INPUT }, { bad: 1 });
    sock.emit('match:submit_answer', { matchId: 'bad', optionIndex: 0, checkpointIndex: 0 }, false);
    sock.emit('match:reconnect', { matchId: 'bad' }, 'bad-ack');
    sock.emit('match:rematch_request', { matchId: 'bad' }, 42);
    sock.emit('match:rematch_respond', { matchId: 'bad', action: 'ACCEPT' }, 'bad');
    sock.emit('room:leave', 'not-a-fn');
    sock.emit('room:get_state', { unexpected: true });

    // Unexpected payload + valid ack on zero-payload handlers should return VALIDATION_ERROR and NOT mutate state
    const badLeave = await emitAck<{ ok: boolean; error?: { code: string } }>(
      sock,
      'room:leave',
      { unexpected: true },
    );
    expect(badLeave.ok).toBe(false);
    expect(badLeave.error?.code).toBe('VALIDATION_ERROR');

    const badGetState = await emitAck<{ ok: boolean; error?: { code: string } }>(
      sock,
      'room:get_state',
      { unexpected: true },
    );
    expect(badGetState.ok).toBe(false);
    expect(badGetState.error?.code).toBe('VALIDATION_ERROR');

    // Valid client continues working normally and original room is still intact
    const stateAck = await emitAck<{ ok: true; room: RoomSnapshot | null }>(
      sock,
      'room:get_state',
    );
    expect(stateAck.ok).toBe(true);
    expect(stateAck.room?.roomId).toBe(createAck.room.roomId);
    expect(stateAck.room?.difficulty).toBe('medium');
  });

  it('Bug 2: guest leaving active match during COUNTDOWN awards forfeit win to host and cleans up', async () => {
    const { host, hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    expect(server.matchManager.getMatchPhase(matchId)).toBe('COUNTDOWN');

    const hostFinishedPromise = waitForEvent<MatchFinishedPayload>(hostSock, 'match:finished');
    const hostClosedPromise = waitForEvent<{ roomId: string; reason?: string }>(
      hostSock,
      'room:closed',
    );

    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      guestSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);
    expect(leaveAck.leftRoomId).toBe(roomId);

    const [finished, closed] = await Promise.all([hostFinishedPromise, hostClosedPromise]);
    expect(finished.matchId).toBe(matchId);
    expect(finished.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(finished.winnerId).toBe('player1');
    expect(finished.localPlayerId).toBe('player1');
    expect(closed.roomId).toBe(roomId);

    expect(server.matchManager.hasActiveMatchForRoom(roomId)).toBe(false);
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
    expect(server.roomManager.getRoomById(roomId)).toBeNull();
    expect(server.roomManager.getRoomForUser(host.user.userId)).toBeNull();
  });

  async function waitForRunningPhase(matchId: string) {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      server.matchManager.pumpMatch(matchId);
      if (server.matchManager.getMatchPhase(matchId) === 'RUNNING') {
        return;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(server.matchManager.getMatchPhase(matchId)).toBe('RUNNING');
  }

  it('Bug 2: guest leaving active match during RUNNING awards forfeit win to host', async () => {
    const { hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    await waitForRunningPhase(matchId);

    const hostFinishedPromise = waitForEvent<MatchFinishedPayload>(hostSock, 'match:finished');
    const hostClosedPromise = waitForEvent<{ roomId: string; reason?: string }>(
      hostSock,
      'room:closed',
    );

    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      guestSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);

    const [finished, closed] = await Promise.all([hostFinishedPromise, hostClosedPromise]);
    expect(finished.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(finished.winnerId).toBe('player1');
    expect(closed.roomId).toBe(roomId);
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
  });

  it('Bug 2: host leaving active match during COUNTDOWN awards forfeit win to guest and closes room cleanly', async () => {
    const { guest, hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    expect(server.matchManager.getMatchPhase(matchId)).toBe('COUNTDOWN');

    const guestFinishedPromise = waitForEvent<MatchFinishedPayload>(guestSock, 'match:finished');
    const guestClosedPromise = waitForEvent<{ roomId: string; reason?: string }>(
      guestSock,
      'room:closed',
    );

    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      hostSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);
    expect(leaveAck.leftRoomId).toBe(roomId);

    const [finished, closed] = await Promise.all([guestFinishedPromise, guestClosedPromise]);
    expect(finished.matchId).toBe(matchId);
    expect(finished.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(finished.winnerId).toBe('player2');
    expect(finished.localPlayerId).toBe('player2');
    expect(closed.roomId).toBe(roomId);
    expect(server.roomManager.getRoomForUser(guest.user.userId)).toBeNull();
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
  });

  it('Bug 2: host leaving active match during RUNNING awards forfeit win to guest and closes room cleanly', async () => {
    const { guest, hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    await waitForRunningPhase(matchId);

    const guestFinishedPromise = waitForEvent<MatchFinishedPayload>(guestSock, 'match:finished');
    const guestClosedPromise = waitForEvent<{ roomId: string; reason?: string }>(
      guestSock,
      'room:closed',
    );

    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      hostSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);
    expect(leaveAck.leftRoomId).toBe(roomId);

    const [finished, closed] = await Promise.all([guestFinishedPromise, guestClosedPromise]);
    expect(finished.matchId).toBe(matchId);
    expect(finished.finishReason).toBe('DISCONNECT_FORFEIT');
    expect(finished.winnerId).toBe('player2');
    expect(finished.localPlayerId).toBe('player2');
    expect(closed.roomId).toBe(roomId);
    expect(server.roomManager.getRoomForUser(guest.user.userId)).toBeNull();
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
  });

  it('Bug 2: simultaneous room:leave calls emit match:finished once without duplicate cleanup or errors', async () => {
    const { hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    await waitForRunningPhase(matchId);

    const hostFinishedEvents: MatchFinishedPayload[] = [];
    const guestFinishedEvents: MatchFinishedPayload[] = [];
    hostSock.on('match:finished', (p: MatchFinishedPayload) => hostFinishedEvents.push(p));
    guestSock.on('match:finished', (p: MatchFinishedPayload) => guestFinishedEvents.push(p));

    const [hostLeave, guestLeave] = await Promise.all([
      emitAck<{ ok: boolean; leftRoomId: string | null }>(hostSock, 'room:leave'),
      emitAck<{ ok: boolean; leftRoomId: string | null }>(guestSock, 'room:leave'),
    ]);

    expect(hostLeave.ok).toBe(true);
    expect(guestLeave.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(hostFinishedEvents).toHaveLength(1);
    expect(guestFinishedEvents).toHaveLength(1);
    expect(hostFinishedEvents[0].matchId).toBe(matchId);
    expect(hostFinishedEvents[0].finishReason).toBe('DISCONNECT_FORFEIT');
    expect(guestFinishedEvents[0].winnerId).toBe(hostFinishedEvents[0].winnerId);
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
    expect(server.roomManager.getRoomById(roomId)).toBeNull();
  });

  it('Bug 2: room:leave followed immediately by socket disconnect produces exactly one forfeit result', async () => {
    const { hostSock, guestSock, roomId, matchId } = await setupStartedMatch();
    await waitForRunningPhase(matchId);

    const hostFinishedEvents: MatchFinishedPayload[] = [];
    hostSock.on('match:finished', (p: MatchFinishedPayload) => hostFinishedEvents.push(p));

    // Send room:leave, verify server ack, and immediately disconnect the socket
    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string | null }>(
      guestSock,
      'room:leave',
    );
    guestSock.close();

    expect(leaveAck.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(hostFinishedEvents).toHaveLength(1);
    expect(hostFinishedEvents[0].matchId).toBe(matchId);
    expect(hostFinishedEvents[0].winnerId).toBe('player1');
    expect(hostFinishedEvents[0].finishReason).toBe('DISCONNECT_FORFEIT');
    expect(server.matchManager.getActiveMatchCount()).toBe(0);
    expect(server.roomManager.getRoomById(roomId)).toBeNull();
  });
});
