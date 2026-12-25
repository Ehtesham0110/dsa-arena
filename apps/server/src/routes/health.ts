import type { FastifyInstance } from 'fastify';
import { getDatabaseHealth } from '../db/connection';

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    const db = await getDatabaseHealth();
    const statusCode = db.connected ? 200 : 503;

    return reply.status(statusCode).send({
      ok: db.connected,
      service: 'dsa-arena-server',
      uptimeSeconds: Math.floor(process.uptime()),
      db,
    });
  });
}
