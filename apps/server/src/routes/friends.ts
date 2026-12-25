import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config/env';
import type { PresenceRegistry } from '../presence/PresenceRegistry';
import type { RoomManager } from '../rooms/RoomManager';
import { AppError } from '../security/errors';
import type { SlidingWindowRateLimiter } from '../security/rateLimiter';
import { FriendRequestSchema, FriendRespondSchema } from '../security/schemas';
import {
  authenticateSessionToken,
  extractBearerToken,
  toPublicUserProfile,
} from '../services/authService';
import {
  getFriendsOverview,
  respondToFriendRequest,
  sendFriendRequest,
} from '../services/friendsService';

export interface FriendsRouteContext {
  readonly config: ServerConfig;
  readonly presence: PresenceRegistry;
  readonly roomManager: RoomManager;
  readonly rateLimiter: SlidingWindowRateLimiter;
  readonly emitToUser?: (userId: string, event: string, payload: unknown) => void;
}

export async function registerFriendsRoutes(
  app: FastifyInstance,
  ctx: FriendsRouteContext,
): Promise<void> {
  app.get('/api/friends', async (request) => {
    const token = extractBearerToken(request.headers.authorization);
    const user = await authenticateSessionToken(token, ctx.config);
    return getFriendsOverview(user.userId, ctx.presence, ctx.roomManager);
  });

  app.post('/api/friends/request', async (request, reply) => {
    const token = extractBearerToken(request.headers.authorization);
    const user = await authenticateSessionToken(token, ctx.config);

    const limit = ctx.rateLimiter.consume(`friend_req:${user.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many friend requests. Slow down.');
    }

    const parsed = FriendRequestSchema.parse(request.body);
    const result = await sendFriendRequest(user.userId, parsed.target);

    ctx.emitToUser?.(result.recipient.userId, 'friends:updated', {
      type: 'REQUEST_RECEIVED',
      from: toPublicUserProfile(user),
    });

    return reply.status(201).send(result);
  });

  app.post('/api/friends/respond', async (request) => {
    const token = extractBearerToken(request.headers.authorization);
    const user = await authenticateSessionToken(token, ctx.config);
    const parsed = FriendRespondSchema.parse(request.body);

    const result = await respondToFriendRequest(
      user.userId,
      parsed.requesterId,
      parsed.action,
    );

    ctx.emitToUser?.(parsed.requesterId, 'friends:updated', {
      type: parsed.action === 'ACCEPT' ? 'REQUEST_ACCEPTED' : 'REQUEST_DECLINED',
      by: toPublicUserProfile(user),
    });

    return result;
  });
}
