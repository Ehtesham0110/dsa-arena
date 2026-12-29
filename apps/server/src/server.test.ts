import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { createServerApp } from './app';
import type { ServerBundle } from './app';
import { connectDatabase, disconnectDatabase } from './db/connection';
import { FriendshipModel } from './models/Friendship';
import { InvitationModel } from './models/Invitation';
import { MatchHistoryModel } from './models/MatchHistory';
import { UserModel } from './models/User';
import type { RoomSnapshot } from './rooms/RoomManager';
import { signSessionToken, verifySessionToken } from './security/sessionToken';
import type { PublicUserProfile } from './services/authService';
import type { FriendsOverview } from './services/friendsService';

interface GuestAuthResponse {
  readonly token: string;
  readonly user: PublicUserProfile;
}

const TEST_DB_NAME = `dsa_arena_test_${Date.now()}`;
const TEST_MONGO_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

async function connectSocket(baseUrl: string, token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: token ? { token } : undefined,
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

describe('Milestone 4.3: Backend Core with MongoDB, Socket.IO & 1v1 Rooms', () => {
  let server: ServerBundle;
  let baseUrl: string;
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
      sessionSecret: 'test-session-secret-minimum-32-chars!!',
      nodeEnv: 'test',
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

  async function createGuest(
    username?: string,
  ): Promise<{ readonly status: number; readonly body: GuestAuthResponse }> {
    const res = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(username ? { username } : {}),
    });
    const body = (await res.json()) as GuestAuthResponse;
    return { status: res.status, body };
  }

  it('reports /health with live MongoDB status and authenticates guest accounts with persistent profile', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      ok: boolean;
      db: { connected: boolean; state: string };
    };
    expect(health.ok).toBe(true);
    expect(health.db).toEqual({ connected: true, state: 'connected' });

    // Unauthorized access blocked
    const unauth = await fetch(`${baseUrl}/api/auth/me`);
    expect(unauth.status).toBe(401);

    // Create guest + verify unique username & friend code
    const g1 = await createGuest('AlphaRacer');
    expect(g1.status).toBe(201);
    expect(g1.body.token).toBeTruthy();
    expect(g1.body.user.username).toBe('AlphaRacer');
    expect(g1.body.user.friendCode).toMatch(/^DSA-[A-Z0-9]{6}$/);

    // Duplicate case-insensitive username rejected
    const dup = await createGuest('alpharacer');
    expect(dup.status).toBe(409);

    // Persist appearance and username update cleanly in MongoDB
    const patchRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.body.token}`,
      },
      body: JSON.stringify({
        username: 'ApexPilot',
        appearance: {
          primaryColor: '#dc2626',
          accentColor: '#fde047',
          visorColor: '#431407',
          accessory: 'jetpack',
        },
      }),
    });
    expect(patchRes.status).toBe(200);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${g1.body.token}` },
    });
    expect(meRes.status).toBe(200);
    const me = (await meRes.json()) as { user: PublicUserProfile };
    expect(me.user.username).toBe('ApexPilot');
    expect(me.user.appearance.accessory).toBe('jetpack');
    expect(me.user.appearance.primaryColor).toBe('#dc2626');
  });

  it('manages friend requests, acceptance, authorization, and live online/offline presence', async () => {
    const alice = (await createGuest('AliceOne')).body;
    const bob = (await createGuest('BobTwo')).body;

    // Self friend request rejected
    const selfReq = await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({ target: alice.user.friendCode }),
    });
    expect(selfReq.status).toBe(400);

    // Send friend request by friend code
    const reqRes = await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({ target: bob.user.friendCode }),
    });
    expect(reqRes.status).toBe(201);

    // Duplicate request blocked
    const dupReq = await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({ target: bob.user.friendCode }),
    });
    expect(dupReq.status).toBe(409);

    // Sender cannot accept their own outgoing request
    const hijackAccept = await fetch(`${baseUrl}/api/friends/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${alice.token}`,
      },
      body: JSON.stringify({ requesterId: alice.user.userId, action: 'ACCEPT' }),
    });
    expect(hijackAccept.status).toBe(404);

    // Recipient accepts friend request
    const acceptRes = await fetch(`${baseUrl}/api/friends/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bob.token}`,
      },
      body: JSON.stringify({ requesterId: alice.user.userId, action: 'ACCEPT' }),
    });
    expect(acceptRes.status).toBe(200);

    // Before sockets connect, both see each other as OFFLINE
    const offlineList = (await (
      await fetch(`${baseUrl}/api/friends`, {
        headers: { Authorization: `Bearer ${alice.token}` },
      })
    ).json()) as FriendsOverview;
    expect(offlineList.friends).toHaveLength(1);
    expect(offlineList.friends[0].status).toBe('OFFLINE');

    // Bob connects socket -> Alice sees ONLINE presence transition & overview
    const aliceSock = await connectSocket(baseUrl, alice.token);
    openSockets.push(aliceSock);
    const presenceUpPromise = waitForEvent<{ userId: string; status: string }>(
      aliceSock,
      'presence:update',
    );
    const bobSock = await connectSocket(baseUrl, bob.token);
    openSockets.push(bobSock);

    const presenceUp = await presenceUpPromise;
    expect(presenceUp).toEqual({ userId: bob.user.userId, status: 'ONLINE' });

    // Bob disconnects -> Alice sees OFFLINE
    const presenceDownPromise = waitForEvent<{ userId: string; status: string }>(
      aliceSock,
      'presence:update',
    );
    bobSock.close();
    const presenceDown = await presenceDownPromise;
    expect(presenceDown).toEqual({ userId: bob.user.userId, status: 'OFFLINE' });
  });

  it('rejects unauthenticated sockets and enforces 1v1 room lifecycle, invites, capacity, auth, and cleanup', async () => {
    await expect(connectSocket(baseUrl)).rejects.toThrow();
    await expect(connectSocket(baseUrl, 'forged.token')).rejects.toThrow();

    const host = (await createGuest('HostRac')).body;
    const guest = (await createGuest('GuestRac')).body;
    const third = (await createGuest('ThirdRac')).body;

    // Make host & guest friends
    await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
      body: JSON.stringify({ target: guest.user.friendCode }),
    });
    await fetch(`${baseUrl}/api/friends/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ requesterId: host.user.userId, action: 'ACCEPT' }),
    });

    const hostSock = await connectSocket(baseUrl, host.token);
    const guestSock = await connectSocket(baseUrl, guest.token);
    const thirdSock = await connectSocket(baseUrl, third.token);
    openSockets.push(hostSock, guestSock, thirdSock);

    // 1. Host creates 1v1 room
    const createAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      hostSock,
      'room:create',
      { difficulty: 'hard' },
    );
    expect(createAck.ok).toBe(true);
    expect(createAck.room.capacity).toBe(2);
    expect(createAck.room.difficulty).toBe('hard');
    expect(createAck.room.slots.player1?.userId).toBe(host.user.userId);
    expect(createAck.room.slots.player2).toBeNull();

    // Non-friend cannot be invited to room
    const badInvite = await emitAck<{ ok: boolean; error: { code: string } }>(
      hostSock,
      'room:invite_friend',
      { recipientId: third.user.userId },
    );
    expect(badInvite.ok).toBe(false);
    expect(badInvite.error.code).toBe('NOT_FRIENDS');

    // 2. Host invites friend -> friend receives real-time invite & accepts
    const inviteReceivedPromise = waitForEvent<{
      invitation: { inviteId: string; roomCode: string };
    }>(guestSock, 'room:invite_received');
    const invAck = await emitAck<{ ok: boolean; inviteId: string }>(
      hostSock,
      'room:invite_friend',
      { recipientId: guest.user.userId },
    );
    expect(invAck.ok).toBe(true);

    const received = await inviteReceivedPromise;
    expect(received.invitation.roomCode).toBe(createAck.room.roomCode);

    const acceptRoomAck = await emitAck<{
      ok: boolean;
      room: RoomSnapshot;
      status: string;
    }>(guestSock, 'room:respond_invite', {
      inviteId: received.invitation.inviteId,
      action: 'ACCEPT',
    });
    expect(acceptRoomAck.ok).toBe(true);
    expect(acceptRoomAck.room.slots.player2?.userId).toBe(guest.user.userId);
    expect(acceptRoomAck.room.status).toBe('OPEN'); // guest starts unready

    // 3. Capacity limit: 3rd user cannot join 2/2 room by roomCode
    const fullAck = await emitAck<{ ok: boolean; error: { code: string } }>(
      thirdSock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(fullAck.ok).toBe(false);
    expect(fullAck.error.code).toBe('ROOM_FULL');

    // 4. Guest cannot change difficulty (host-only authorization)
    const guestDiff = await emitAck<{ ok: boolean; error: { code: string } }>(
      guestSock,
      'room:set_difficulty',
      { difficulty: 'easy' },
    );
    expect(guestDiff.ok).toBe(false);
    expect(guestDiff.error.code).toBe('HOST_ONLY');

    // 5. Ready/unready sync reaches READY when both ready, resets guest on host difficulty change
    const readyAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      guestSock,
      'room:set_ready',
      { ready: true },
    );
    expect(readyAck.ok).toBe(true);
    expect(readyAck.room.status).toBe('READY');

    const hostDiff = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      hostSock,
      'room:set_difficulty',
      { difficulty: 'medium' },
    );
    expect(hostDiff.ok).toBe(true);
    expect(hostDiff.room.difficulty).toBe('medium');
    expect(hostDiff.room.slots.player2?.isReady).toBe(false);
    expect(hostDiff.room.status).toBe('OPEN');

    // 6. Guest leaves -> slot 2 freed cleanly; room stays OPEN for host
    const leaveAck = await emitAck<{ ok: boolean; leftRoomId: string }>(
      guestSock,
      'room:leave',
    );
    expect(leaveAck.ok).toBe(true);
    expect(server.roomManager.getRoomById(createAck.room.roomId)?.slots.player2).toBeNull();

    // Third user can now join vacated slot by roomCode
    const thirdJoin = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      thirdSock,
      'room:join',
      { roomCode: createAck.room.roomCode },
    );
    expect(thirdJoin.ok).toBe(true);
    expect(thirdJoin.room.slots.player2?.userId).toBe(third.user.userId);

    // 7. Host disconnects -> room closed cleanly and peer notified
    const closedPromise = waitForEvent<{ roomId: string; reason: string }>(
      thirdSock,
      'room:closed',
    );
    hostSock.close();
    const closedEvent = await closedPromise;
    expect(closedEvent.roomId).toBe(createAck.room.roomId);
    expect(closedEvent.reason).toBe('HOST_LEFT');
    expect(server.roomManager.getRoomCount()).toBe(0);

    // MatchHistory foundation model exists cleanly in schema
    expect(MatchHistoryModel.modelName).toBe('MatchHistory');
  });

  it('keeps multi-tab user online until final socket disconnects, cancels room invites on host close, and enforces rate limits', async () => {
    const u1 = (await createGuest('MultiTabHost')).body;
    const u2 = (await createGuest('MultiTabPeer')).body;

    await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u1.token}` },
      body: JSON.stringify({ target: u2.user.friendCode }),
    });
    await fetch(`${baseUrl}/api/friends/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u2.token}` },
      body: JSON.stringify({ requesterId: u1.user.userId, action: 'ACCEPT' }),
    });

    const hostSock = await connectSocket(baseUrl, u1.token);
    const peerTab1 = await connectSocket(baseUrl, u2.token);
    const peerTab2 = await connectSocket(baseUrl, u2.token);
    openSockets.push(hostSock, peerTab1, peerTab2);

    // Closing one tab leaves user ONLINE
    peerTab1.close();
    await new Promise((r) => setTimeout(r, 150));
    expect(server.presence.isOnline(u2.user.userId)).toBe(true);

    // Host creates room and sends invite -> Host leaves -> pending invitation is CANCELLED in MongoDB
    const roomAck = await emitAck<{ ok: boolean; room: RoomSnapshot }>(
      hostSock,
      'room:create',
      { difficulty: 'easy' },
    );
    const inviteCancelledPromise = waitForEvent<{ roomId: string }>(
      peerTab2,
      'room:invite_cancelled',
    );
    await emitAck(hostSock, 'room:invite_friend', { recipientId: u2.user.userId });
    await emitAck(hostSock, 'room:leave');
    const cancelled = await inviteCancelledPromise;
    expect(cancelled.roomId).toBe(roomAck.room.roomId);

    const dbInvite = await InvitationModel.findOne({ roomId: roomAck.room.roomId }).lean();
    expect(dbInvite?.status).toBe('CANCELLED');

    // Rate limiter triggers 429 on burst friend requests
    let gotRateLimited = false;
    for (let i = 0; i < 25; i += 1) {
      const r = await fetch(`${baseUrl}/api/friends/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u1.token}` },
        body: JSON.stringify({ target: 'NO_SUCH_CODE' }),
      });
      if (r.status === 429) {
        gotRateLimited = true;
        break;
      }
    }
    expect(gotRateLimited).toBe(true);
  });

  it('handles room invite decline, unauthorized HTTP endpoints, MongoDB profile/friendship persistence across reconnect, and room state restore', async () => {
    // Unauthorized REST endpoints return 401
    expect((await fetch(`${baseUrl}/api/friends`)).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/profile`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'Hacker' }),
        })
      ).status,
    ).toBe(401);

    const host = (await createGuest('PersistHost')).body;
    const peer = (await createGuest('PersistPeer')).body;

    // Update host appearance in MongoDB and establish accepted friendship
    await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${host.token}`,
      },
      body: JSON.stringify({
        appearance: {
          primaryColor: '#059669',
          accentColor: '#fde047',
          visorColor: '#082f49',
          accessory: 'winglet',
        },
      }),
    });
    await fetch(`${baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
      body: JSON.stringify({ target: peer.user.friendCode }),
    });
    await fetch(`${baseUrl}/api/friends/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${peer.token}` },
      body: JSON.stringify({ requesterId: host.user.userId, action: 'ACCEPT' }),
    });

    const hostSock1 = await connectSocket(baseUrl, host.token);
    const peerSock1 = await connectSocket(baseUrl, peer.token);
    openSockets.push(hostSock1, peerSock1);

    // Host creates room and invites peer -> peer declines invite
    await emitAck(hostSock1, 'room:create', { difficulty: 'hard' });
    const invitePromise = waitForEvent<{
      invitation: { inviteId: string };
    }>(peerSock1, 'room:invite_received');
    const declinedNoticePromise = waitForEvent<{ inviteId: string; recipientId: string }>(
      hostSock1,
      'room:invite_declined',
    );
    await emitAck(hostSock1, 'room:invite_friend', { recipientId: peer.user.userId });
    const inv = await invitePromise;

    const declineAck = await emitAck<{
      ok: boolean;
      room: RoomSnapshot | null;
      status: string;
    }>(peerSock1, 'room:respond_invite', {
      inviteId: inv.invitation.inviteId,
      action: 'DECLINE',
    });
    expect(declineAck.ok).toBe(true);
    expect(declineAck.status).toBe('DECLINED');
    expect(declineAck.room).toBeNull();
    const declinedNotice = await declinedNoticePromise;
    expect(declinedNotice.recipientId).toBe(peer.user.userId);

    const dbDeclined = await InvitationModel.findOne({ inviteId: inv.invitation.inviteId }).lean();
    expect(dbDeclined?.status).toBe('DECLINED');
    expect(server.roomManager.getRoomForUser(host.user.userId)?.participants).toHaveLength(1);

    // Reconnect test: Peer disconnects and reconnects -> friend list & profile persist in MongoDB
    peerSock1.close();
    await new Promise((r) => setTimeout(r, 120));
    expect(server.presence.isOnline(peer.user.userId)).toBe(false);

    const peerSock2 = await connectSocket(baseUrl, peer.token);
    openSockets.push(peerSock2);
    expect(server.presence.isOnline(peer.user.userId)).toBe(true);

    const friendsAfterReconnect = (await (
      await fetch(`${baseUrl}/api/friends`, {
        headers: { Authorization: `Bearer ${peer.token}` },
      })
    ).json()) as FriendsOverview;
    expect(friendsAfterReconnect.friends).toHaveLength(1);
    expect(friendsAfterReconnect.friends[0].username).toBe('PersistHost');
    expect(friendsAfterReconnect.friends[0].appearance.accessory).toBe('winglet');
    expect(friendsAfterReconnect.friends[0].status).toBe('IN_PARTY');

    // Opening a second host socket restores current active room state via room:get_state & room:state
    const hostTab2 = await connectSocket(baseUrl, host.token);
    openSockets.push(hostTab2);
    const restoredRoomAck = await emitAck<{ ok: boolean; room: RoomSnapshot | null }>(
      hostTab2,
      'room:get_state',
    );
    expect(restoredRoomAck.ok).toBe(true);
    expect(restoredRoomAck.room?.hostUserId).toBe(host.user.userId);
    expect(restoredRoomAck.room?.difficulty).toBe('hard');

    // Close all sockets cleanly before afterAll closes MongoDB
    for (const s of openSockets.splice(0)) {
      s.close();
    }
    await new Promise((r) => setTimeout(r, 80));
  });

  it('enforces session token expiration and MongoDB unique/TTL indexes', async () => {
    const secret = 'test-session-secret-minimum-32-chars!!';
    const now = 1_700_000_000_000;
    const signed = signSessionToken('user-exp-test', secret, 'tid-1', {
      ttlMs: 1000,
      nowMs: now,
    });
    expect(verifySessionToken(signed.token, secret, now + 500)?.userId).toBe('user-exp-test');
    expect(verifySessionToken(signed.token, secret, now + 1000)).toBeNull();
    expect(verifySessionToken(signed.token, secret, now + 5000)).toBeNull();

    // Ensure MongoDB indexes are built and verify uniqueness & TTL constraints
    await Promise.all([
      UserModel.syncIndexes(),
      FriendshipModel.syncIndexes(),
      InvitationModel.syncIndexes(),
    ]);
    const userIndexes = await UserModel.collection.indexes();
    const userUniqueFields = userIndexes
      .filter((idx) => idx.unique)
      .flatMap((idx) => Object.keys(idx.key));
    expect(userUniqueFields).toEqual(
      expect.arrayContaining(['userId', 'usernameLower', 'friendCode']),
    );

    const inviteIndexes = await InvitationModel.collection.indexes();
    const ttlIndex = inviteIndexes.find((idx) => idx.expireAfterSeconds === 0);
    expect(ttlIndex?.key).toEqual({ expiresAt: 1 });
  });
});
