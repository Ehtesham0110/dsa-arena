import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config/env';
import type { RoomManager } from '../rooms/RoomManager';
import { AppError } from '../security/errors';
import type { SlidingWindowRateLimiter } from '../security/rateLimiter';
import { GuestAuthSchema, UpdateProfileSchema } from '../security/schemas';
import {
  authenticateSessionToken,
  createGuestAccount,
  extractBearerToken,
  toPublicUserProfile,
  updateUserProfile,
} from '../services/authService';

export interface AuthRouteContext {
  readonly config: ServerConfig;
  readonly rateLimiter: SlidingWindowRateLimiter;
  readonly roomManager: RoomManager;
  readonly emitRoomUpdate?: (roomId: string) => void;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  ctx: AuthRouteContext,
): Promise<void> {
  app.post('/api/auth/guest', async (request, reply) => {
    const decision = ctx.rateLimiter.consume(`guest:${request.ip}`, 15, 60_000);
    if (!decision.allowed) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many guest registrations. Try again shortly.');
    }

    const parsed = GuestAuthSchema.parse(request.body);
    const result = await createGuestAccount(parsed ?? {}, ctx.config);
    return reply.status(201).send(result);
  });

  app.get('/api/auth/me', async (request) => {
    const token = extractBearerToken(request.headers.authorization);
    const user = await authenticateSessionToken(token, ctx.config);
    return {
      user: toPublicUserProfile(user),
    };
  });

  app.patch('/api/profile', async (request) => {
    const token = extractBearerToken(request.headers.authorization);
    const authUser = await authenticateSessionToken(token, ctx.config);
    const parsed = UpdateProfileSchema.parse(request.body);

    const updated = await updateUserProfile(authUser.userId, parsed);
    const updatedRoom = ctx.roomManager.syncUserProfile(updated);
    if (updatedRoom && ctx.emitRoomUpdate) {
      ctx.emitRoomUpdate(updatedRoom.roomId);
    }

    return { user: updated };
  });
}
