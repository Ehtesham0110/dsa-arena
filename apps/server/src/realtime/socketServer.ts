import type { FastifyInstance } from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import type { Socket } from 'socket.io';
import { ZodError } from 'zod';
import type { ServerConfig } from '../config/env';
import { UserModel } from '../models/User';
import type { PresenceRegistry } from '../presence/PresenceRegistry';
import type {
  OnlineMatchManager,
  ReconnectMatchResult,
  RematchActionResult,
  StartMatchResult,
  SubmitAnswerAckResult,
} from '../matches/OnlineMatchManager';
import type { LeaveRoomOutcome, RoomManager, RoomSnapshot } from '../rooms/RoomManager';
import { AppError } from '../security/errors';
import type { SlidingWindowRateLimiter } from '../security/rateLimiter';
import {
  CreateRoomSchema,
  InviteFriendSchema,
  JoinRoomSchema,
  MatchInputSchema,
  MatchSubmitAnswerSchema,
  ReconnectMatchSchema,
  RematchRequestSchema,
  RematchRespondSchema,
  RespondInviteSchema,
  SetDifficultySchema,
  SetReadySchema,
  StartMatchSchema,
} from '../security/schemas';
import {
  authenticateSessionToken,
  toPublicUserProfile,
} from '../services/authService';
import {
  cancelInvitationsForRoom,
  createRoomInvitation,
  getAcceptedFriendIds,
  resolveLivePresenceStatus,
  respondToRoomInvitation,
} from '../services/friendsService';

export interface SocketAckError {
  readonly code: string;
  readonly message: string;
}

export type SocketAck<T = Record<string, unknown>> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly error: SocketAckError };

export interface RealtimeDeps {
  readonly config: ServerConfig;
  readonly presence: PresenceRegistry;
  readonly roomManager: RoomManager;
  readonly rateLimiter: SlidingWindowRateLimiter;
  readonly matchManager: OnlineMatchManager;
}

function userChannel(userId: string): string {
  return `user:${userId}`;
}

function roomChannel(roomId: string): string {
  return `room:${roomId}`;
}

function toAckError(err: unknown): SocketAckError {
  if (err instanceof AppError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof ZodError) {
    return {
      code: 'VALIDATION_ERROR',
      message: err.issues[0]?.message ?? 'Invalid request payload.',
    };
  }
  return {
    code: 'INTERNAL_ERROR',
    message: 'Unexpected server error.',
  };
}

function safeAck<T>(ack: unknown, response: SocketAck<T>): void {
  if (typeof ack === 'function') {
    try {
      (ack as (res: SocketAck<T>) => void)(response);
    } catch {
      // Ignore client callback failures safely
    }
  }
}

function extractTrailingAck(args: readonly unknown[]): unknown {
  if (args.length === 0) return undefined;
  const last = args[args.length - 1];
  return typeof last === 'function' ? last : undefined;
}

function parsePayloadWithAck(args: readonly unknown[]): {
  readonly payload: unknown;
  readonly ack: unknown;
} {
  if (args.length > 2) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Too many arguments in socket message.');
  }
  const [payload, ack] = args;
  if (ack !== undefined && typeof ack !== 'function') {
    throw new AppError(400, 'INVALID_CALLBACK', 'Socket acknowledgement callback must be a function.');
  }
  return { payload, ack };
}

function parseOptionalPayloadWithAck(args: readonly unknown[]): {
  readonly payload: unknown;
  readonly ack: unknown;
} {
  if (args.length === 1 && typeof args[0] === 'function') {
    return { payload: undefined, ack: args[0] };
  }
  return parsePayloadWithAck(args);
}

function parseZeroPayloadWithAck(args: readonly unknown[]): unknown {
  if (args.length === 0) {
    return undefined;
  }
  if (args.length === 1) {
    const [first] = args;
    if (first === undefined || typeof first === 'function') {
      return first;
    }
    throw new AppError(400, 'VALIDATION_ERROR', 'Unexpected payload for zero-argument event.');
  }
  if (args.length === 2) {
    const [payload, ack] = args;
    if (payload !== undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Unexpected payload for zero-argument event.');
    }
    if (ack !== undefined && typeof ack !== 'function') {
      throw new AppError(400, 'INVALID_CALLBACK', 'Socket acknowledgement callback must be a function.');
    }
    return ack;
  }
  throw new AppError(400, 'VALIDATION_ERROR', 'Too many arguments in socket message.');
}

export function attachSocketServer(
  fastify: FastifyInstance,
  deps: RealtimeDeps,
): {
  readonly io: SocketIOServer;
  readonly emitToUser: (userId: string, event: string, payload: unknown) => void;
  readonly emitRoomUpdate: (roomId: string) => void;
} {
  const io = new SocketIOServer(fastify.server, {
    cors: {
      origin: deps.config.corsOrigin,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  const emitToUser = (userId: string, event: string, payload: unknown) => {
    io.to(userChannel(userId)).emit(event, payload);
  };

  const activeRoomSocketByUser = new Map<string, string>();

  const recordActiveRoomSocket = (targetUserId: string, socketId: string) => {
    activeRoomSocketByUser.set(targetUserId, socketId);
  };

  const resolveControllingSocketForUser = (targetUserId: string): string | null => {
    const preferred = activeRoomSocketByUser.get(targetUserId);
    if (preferred && io.sockets.sockets.has(preferred)) {
      return preferred;
    }
    const candidates = deps.presence.getSocketIds(targetUserId);
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      if (io.sockets.sockets.has(candidates[i])) {
        return candidates[i];
      }
    }
    return null;
  };

  const emitRoomUpdate = (roomId: string) => {
    const room = deps.roomManager.getRoomById(roomId);
    if (room) {
      io.to(roomChannel(roomId)).emit('room:state', { room });
    }
  };

  deps.matchManager.setEmitter({
    emitMatchInit(targetUserId, payload, socketId) {
      if (socketId) {
        io.to(socketId).emit('match:init', payload);
        return;
      }
      io.to(userChannel(targetUserId)).emit('match:init', payload);
    },
    emitMatchState(targetUserId, payload, socketId) {
      if (socketId) {
        io.to(socketId).volatile.emit('match:state', payload);
        return;
      }
      io.to(userChannel(targetUserId)).volatile.emit('match:state', payload);
    },
    emitMatchFinished(targetUserId, payload, socketId) {
      if (socketId) {
        io.to(socketId).emit('match:finished', payload);
        return;
      }
      io.to(userChannel(targetUserId)).emit('match:finished', payload);
    },
    emitConnectionStatus(targetUserId, payload, socketId) {
      if (socketId) {
        io.to(socketId).emit('match:connection_status', payload);
        return;
      }
      io.to(userChannel(targetUserId)).emit('match:connection_status', payload);
    },
    emitRematchState(targetUserId, payload, socketId) {
      if (socketId) {
        io.to(socketId).emit('match:rematch_state', payload);
        return;
      }
      io.to(userChannel(targetUserId)).emit('match:rematch_state', payload);
    },
  });

  deps.matchManager.setForfeitListener((info) => {
    const cleanedUsers = deps.roomManager.cleanupMatchRoom(info.roomId);
    void cancelInvitationsForRoom(info.roomId).catch(() => undefined);
    for (const uid of cleanedUsers) {
      activeRoomSocketByUser.delete(uid);
      emitToUser(uid, 'room:closed', {
        roomId: info.roomId,
        reason: 'PLAYER_LEFT',
      });
      void syncSocketsRoomMembership(uid, null, info.roomId).catch(() => undefined);
      void broadcastPresenceToFriends(uid).catch(() => undefined);
    }
  });

  const syncSocketsRoomMembership = async (
    userId: string,
    targetRoomId: string | null,
    leaveRoomId?: string | null,
  ) => {
    for (const sid of deps.presence.getSocketIds(userId)) {
      const s = io.sockets.sockets.get(sid);
      if (!s) continue;
      if (leaveRoomId) {
        await s.leave(roomChannel(leaveRoomId));
      }
      if (targetRoomId) {
        await s.join(roomChannel(targetRoomId));
      }
    }
  };

  const broadcastPresenceToFriends = async (userId: string) => {
    const friendIds = await getAcceptedFriendIds(userId);
    const status = resolveLivePresenceStatus(userId, deps.presence, deps.roomManager);
    for (const friendId of friendIds) {
      if (deps.presence.isOnline(friendId)) {
        emitToUser(friendId, 'presence:update', { userId, status });
      }
    }
  };

  const notifyLeaveOutcome = async (
    leavingUserId: string,
    outcome: LeaveRoomOutcome,
    rematchCancelReason: 'PLAYER_LEFT' | 'PLAYER_DISCONNECTED' = 'PLAYER_LEFT',
  ) => {
    if (!outcome.leftRoomId) {
      return;
    }

    const forfeited = deps.matchManager.forfeitMatchByLeave(
      outcome.leftRoomId,
      leavingUserId,
    );
    if (forfeited) {
      await deps.matchManager.flushPendingPersistence();
    } else {
      deps.matchManager.cancelRematchForRoom(
        outcome.leftRoomId,
        rematchCancelReason,
        leavingUserId,
      );
      deps.matchManager.cleanupRoomMatch(outcome.leftRoomId);
    }
    activeRoomSocketByUser.delete(leavingUserId);
    if (outcome.closed) {
      for (const peerId of outcome.affectedUserIds) {
        activeRoomSocketByUser.delete(peerId);
        emitToUser(peerId, 'room:closed', {
          roomId: outcome.leftRoomId,
          reason: 'HOST_LEFT',
        });
      }
      await syncSocketsRoomMembership(leavingUserId, null, outcome.leftRoomId);
      const cancelledRecipients = await cancelInvitationsForRoom(outcome.leftRoomId);
      for (const peerId of outcome.affectedUserIds) {
        await syncSocketsRoomMembership(peerId, null, outcome.leftRoomId);
        await broadcastPresenceToFriends(peerId);
      }
      for (const recipientId of cancelledRecipients) {
        emitToUser(recipientId, 'room:invite_cancelled', {
          roomId: outcome.leftRoomId,
        });
      }
    } else {
      await syncSocketsRoomMembership(leavingUserId, null, outcome.leftRoomId);
      if (!forfeited && outcome.roomSnapshot) {
        io.to(roomChannel(outcome.leftRoomId)).emit('room:state', {
          room: outcome.roomSnapshot,
        });
      }
    }

    await broadcastPresenceToFriends(leavingUserId);
  };

  const handleRoomJoinSideEffects = async (
    userId: string,
    room: RoomSnapshot,
    previousLeave: LeaveRoomOutcome,
  ) => {
    if (previousLeave.leftRoomId && previousLeave.leftRoomId !== room.roomId) {
      await notifyLeaveOutcome(userId, previousLeave);
    }
    await syncSocketsRoomMembership(userId, room.roomId);
    emitRoomUpdate(room.roomId);
    await broadcastPresenceToFriends(userId);
  };

  // Authenticate every Socket.IO handshake via signed session token + DB verification
  io.use(async (socket, next) => {
    try {
      const rawToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;
      const user = await authenticateSessionToken(rawToken, deps.config);
      socket.data.userId = user.userId;
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;

    void (async () => {
      await socket.join(userChannel(userId));
      const transition = deps.presence.addConnection(userId, socket.id);

      const currentRoom = deps.roomManager.getRoomForUser(userId);
      if (currentRoom) {
        await socket.join(roomChannel(currentRoom.roomId));
        socket.emit('room:state', { room: currentRoom });
      }

      if (deps.matchManager.hasDisconnectedSlotForUser(userId)) {
        try {
          deps.matchManager.reconnectPlayer(userId, socket.id);
          recordActiveRoomSocket(userId, socket.id);
        } catch {
          // Grace period may have expired concurrently or slot already owned
        }
      }

      if (transition.becameOnline) {
        await UserModel.updateOne({ userId }, { $set: { lastSeenAt: new Date() } }).catch(
          () => undefined,
        );
        await broadcastPresenceToFriends(userId).catch(() => undefined);
      }
    })().catch(() => undefined);

    const loadCurrentRoomProfile = async () => {
      const doc = await UserModel.findOne({ userId }).lean();
      if (!doc) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
      }
      const pub = toPublicUserProfile(doc);
      return {
        userId: pub.userId,
        username: pub.username,
        friendCode: pub.friendCode,
        level: pub.level,
        appearance: pub.appearance,
      };
    };

    socket.on('room:create', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`room_create:${userId}`, 10, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many rooms created. Please wait.');
        }
        const parsed = CreateRoomSchema.parse(payload);
        const profile = await loadCurrentRoomProfile();
        const { room, previousLeave } = deps.roomManager.createRoom(
          profile,
          parsed?.difficulty ?? 'medium',
        );
        recordActiveRoomSocket(userId, socket.id);
        await handleRoomJoinSideEffects(userId, room, previousLeave);
        safeAck<{ room: RoomSnapshot }>(ack, { ok: true, room });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:join', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`room_join:${userId}`, 20, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many room join attempts.');
        }
        const parsed = JoinRoomSchema.parse(payload);
        const profile = await loadCurrentRoomProfile();
        const { room, previousLeave } = deps.roomManager.joinRoomByCode(
          parsed.roomCode,
          profile,
        );
        recordActiveRoomSocket(userId, socket.id);
        await handleRoomJoinSideEffects(userId, room, previousLeave);
        safeAck<{ room: RoomSnapshot }>(ack, { ok: true, room });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:invite_friend', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`room_invite:${userId}`, 20, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many invitations sent.');
        }
        const parsed = InviteFriendSchema.parse(payload);
        const room = deps.roomManager.getRoomForUser(userId);
        if (!room) {
          throw new AppError(403, 'NOT_IN_ROOM', 'Create or join a 1v1 room first.');
        }
        if (room.hostUserId !== userId) {
          throw new AppError(403, 'HOST_ONLY', 'Only the room host can send invitations.');
        }
        if (room.participants.length >= room.capacity) {
          throw new AppError(409, 'ROOM_FULL', 'Room is already full (2/2 players).');
        }

        const invitation = await createRoomInvitation({
          senderId: userId,
          recipientId: parsed.recipientId,
          roomId: room.roomId,
          roomCode: room.roomCode,
          difficulty: room.difficulty,
        });

        emitToUser(parsed.recipientId, 'room:invite_received', {
          invitation: { ...invitation, direction: 'INCOMING' },
        });
        safeAck<{ inviteId: string }>(ack, { ok: true, inviteId: invitation.inviteId });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:respond_invite', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const parsed = RespondInviteSchema.parse(payload);
        const response = await respondToRoomInvitation(
          userId,
          parsed.inviteId,
          parsed.action,
        );

        if (response.status === 'DECLINED') {
          emitToUser(response.senderId, 'room:invite_declined', {
            inviteId: response.inviteId,
            recipientId: userId,
          });
          safeAck<{ room: RoomSnapshot | null; status: 'ACCEPTED' | 'DECLINED' }>(ack, {
            ok: true,
            room: null,
            status: 'DECLINED',
          });
          return;
        }

        const profile = await loadCurrentRoomProfile();
        const { room, previousLeave } = deps.roomManager.joinRoomById(
          response.roomId,
          profile,
        );
        recordActiveRoomSocket(userId, socket.id);
        await handleRoomJoinSideEffects(userId, room, previousLeave);
        safeAck<{ room: RoomSnapshot | null; status: 'ACCEPTED' | 'DECLINED' }>(ack, {
          ok: true,
          room,
          status: 'ACCEPTED',
        });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:set_ready', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const parsed = SetReadySchema.parse(payload);
        const currentRoom = deps.roomManager.getRoomForUser(userId);
        if (currentRoom && deps.matchManager.hasActiveMatchForRoom(currentRoom.roomId)) {
          throw new AppError(
            409,
            'MATCH_ALREADY_ACTIVE',
            'Cannot change readiness while a match is active.',
          );
        }
        const room = deps.roomManager.setPlayerReady(userId, parsed.ready);
        recordActiveRoomSocket(userId, socket.id);
        emitRoomUpdate(room.roomId);
        safeAck<{ room: RoomSnapshot }>(ack, { ok: true, room });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:set_difficulty', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const parsed = SetDifficultySchema.parse(payload);
        const currentRoom = deps.roomManager.getRoomForUser(userId);
        if (currentRoom && deps.matchManager.hasActiveMatchForRoom(currentRoom.roomId)) {
          throw new AppError(
            409,
            'MATCH_ALREADY_ACTIVE',
            'Cannot change difficulty while a match is active.',
          );
        }
        const room = deps.roomManager.setDifficulty(userId, parsed.difficulty);
        recordActiveRoomSocket(userId, socket.id);
        emitRoomUpdate(room.roomId);
        safeAck<{ room: RoomSnapshot }>(ack, { ok: true, room });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:start', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parseOptionalPayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`match_start:${userId}`, 10, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many match start requests.');
        }
        const parsed = StartMatchSchema.parse(payload);
        const room = deps.roomManager.getRoomForUser(userId);
        if (!room) {
          throw new AppError(403, 'NOT_IN_ROOM', 'You must be in a 1v1 room to start a match.');
        }
        if (room.hostUserId !== userId) {
          throw new AppError(403, 'HOST_ONLY', 'Only the room host can start the match.');
        }
        const p2UserId = room.slots.player2?.userId;
        const p2SocketId = p2UserId ? resolveControllingSocketForUser(p2UserId) : null;
        if (room.slots.player2 && !p2SocketId) {
          throw new AppError(
            409,
            'PLAYERS_NOT_READY',
            'Opponent connection is no longer active.',
          );
        }
        const match = deps.matchManager.startMatchForRoom(room, userId, parsed?.roomId, {
          player1: socket.id,
          ...(p2SocketId ? { player2: p2SocketId } : {}),
        });
        recordActiveRoomSocket(userId, socket.id);
        safeAck<{ match: StartMatchResult }>(ack, { ok: true, match });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:input', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const parsed = MatchInputSchema.parse(payload);
        deps.matchManager.submitPlayerInput(userId, parsed, socket.id);
        safeAck<{ accepted: true }>(ack, { ok: true, accepted: true });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:submit_answer', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const parsed = MatchSubmitAnswerSchema.parse(payload);
        const result = deps.matchManager.submitAnswer(userId, parsed, socket.id);
        safeAck<SubmitAnswerAckResult>(ack, { ok: true, ...result });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:reconnect', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parseOptionalPayloadWithAck(args);
        const parsed = ReconnectMatchSchema.parse(payload);
        const result = deps.matchManager.reconnectPlayer(
          userId,
          socket.id,
          parsed?.matchId,
        );
        recordActiveRoomSocket(userId, socket.id);
        const currentRoom = deps.roomManager.getRoomForUser(userId);
        if (currentRoom) {
          await socket.join(roomChannel(currentRoom.roomId));
        }
        safeAck<ReconnectMatchResult>(ack, { ok: true, ...result });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:rematch_request', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`rematch_vote:${userId}`, 20, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many rematch requests.');
        }
        const parsed = RematchRequestSchema.parse(payload);
        const room = deps.roomManager.getRoomForUser(userId);
        recordActiveRoomSocket(userId, socket.id);
        const result = deps.matchManager.requestRematch(
          room,
          userId,
          parsed.matchId,
          (p1Id, p2Id) => ({
            player1: resolveControllingSocketForUser(p1Id),
            player2: resolveControllingSocketForUser(p2Id),
          }),
        );
        safeAck<RematchActionResult>(ack, { ok: true, ...result });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('match:rematch_respond', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const { payload, ack } = parsePayloadWithAck(args);
        const limit = deps.rateLimiter.consume(`rematch_vote:${userId}`, 20, 60_000);
        if (!limit.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many rematch responses.');
        }
        const parsed = RematchRespondSchema.parse(payload);
        const room = deps.roomManager.getRoomForUser(userId);
        recordActiveRoomSocket(userId, socket.id);
        const result = deps.matchManager.respondToRematch(
          room,
          userId,
          parsed.matchId,
          parsed.action,
          (p1Id, p2Id) => ({
            player1: resolveControllingSocketForUser(p1Id),
            player2: resolveControllingSocketForUser(p2Id),
          }),
        );
        safeAck<RematchActionResult>(ack, { ok: true, ...result });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:leave', async (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const ack = parseZeroPayloadWithAck(args);
        const outcome = deps.roomManager.leaveRoom(userId);
        await notifyLeaveOutcome(userId, outcome);
        safeAck<{ leftRoomId: string | null }>(ack, {
          ok: true,
          leftRoomId: outcome.leftRoomId,
        });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('room:get_state', (...args: unknown[]) => {
      const fallbackAck = extractTrailingAck(args);
      try {
        const ack = parseZeroPayloadWithAck(args);
        const room = deps.roomManager.getRoomForUser(userId);
        safeAck<{ room: RoomSnapshot | null }>(ack, { ok: true, room });
      } catch (err) {
        safeAck(fallbackAck, { ok: false, error: toAckError(err) });
      }
    });

    socket.on('disconnect', () => {
      if (activeRoomSocketByUser.get(userId) === socket.id) {
        activeRoomSocketByUser.delete(userId);
      }
      deps.matchManager.handlePlayerDisconnect(userId, socket.id);
      void (async () => {
        const transition = deps.presence.removeConnection(userId, socket.id);
        if (transition.wentOffline) {
          await UserModel.updateOne({ userId }, { $set: { lastSeenAt: new Date() } }).catch(
            () => undefined,
          );
          if (!deps.matchManager.hasActiveMatchForUser(userId)) {
            const outcome = deps.roomManager.leaveRoom(userId);
            await notifyLeaveOutcome(userId, outcome, 'PLAYER_DISCONNECTED');
          }
          await broadcastPresenceToFriends(userId).catch(() => undefined);
        }
      })().catch(() => undefined);
    });
  });

  return {
    io,
    emitToUser,
    emitRoomUpdate,
  };
}
