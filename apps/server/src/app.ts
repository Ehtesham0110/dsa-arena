import cors from '@fastify/cors';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { ZodError } from 'zod';
import { loadServerConfig } from './config/env';
import type { ServerConfig } from './config/env';
import { PresenceRegistry } from './presence/PresenceRegistry';
import { attachSocketServer } from './realtime/socketServer';
import { RoomManager } from './rooms/RoomManager';
import { registerAuthRoutes } from './routes/auth';
import { registerFriendsRoutes } from './routes/friends';
import { registerHealthRoutes } from './routes/health';
import { AppError } from './security/errors';
import { SlidingWindowRateLimiter } from './security/rateLimiter';

export interface ServerBundle {
  readonly app: FastifyInstance;
  readonly io: SocketIOServer;
  readonly config: ServerConfig;
  readonly presence: PresenceRegistry;
  readonly roomManager: RoomManager;
  readonly rateLimiter: SlidingWindowRateLimiter;
  close(): Promise<void>;
}

export async function createServerApp(
  overrides: Partial<ServerConfig> = {},
): Promise<ServerBundle> {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = {
    ...baseConfig,
    ...overrides,
  };

  const app = Fastify({
    logger: config.nodeEnv !== 'test',
  });

  await app.register(cors, {
    origin: config.corsOrigin,
    credentials: true,
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message ?? 'Invalid request payload.',
        },
      });
    }

    app.log.error(err);
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unexpected server error.',
      },
    });
  });

  const presence = new PresenceRegistry();
  const roomManager = new RoomManager();
  const rateLimiter = new SlidingWindowRateLimiter();

  const { io, emitToUser, emitRoomUpdate } = attachSocketServer(app, {
    config,
    presence,
    roomManager,
    rateLimiter,
  });

  await registerHealthRoutes(app);
  await registerAuthRoutes(app, {
    config,
    rateLimiter,
    roomManager,
    emitRoomUpdate,
  });
  await registerFriendsRoutes(app, {
    config,
    presence,
    roomManager,
    rateLimiter,
    emitToUser,
  });

  const close = async () => {
    await io.close();
    await app.close();
    roomManager.clear();
    presence.clear();
    rateLimiter.clear();
  };

  return {
    app,
    io,
    config,
    presence,
    roomManager,
    rateLimiter,
    close,
  };
}
