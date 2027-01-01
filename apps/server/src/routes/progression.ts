import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config/env';
import {
  authenticateSessionToken,
  extractBearerToken,
} from '../services/authService';
import { getUserProgression } from '../services/progressionService';

export interface ProgressionRouteContext {
  readonly config: ServerConfig;
}

export async function registerProgressionRoutes(
  app: FastifyInstance,
  ctx: ProgressionRouteContext,
): Promise<void> {
  app.get('/api/progression', async (request) => {
    const token = extractBearerToken(request.headers.authorization);
    const user = await authenticateSessionToken(token, ctx.config);
    return getUserProgression(user.userId);
  });
}
