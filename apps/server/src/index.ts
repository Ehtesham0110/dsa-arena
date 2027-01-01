import { createServerApp } from './app';
import { loadServerConfig } from './config/env';
import { connectDatabase, disconnectDatabase } from './db/connection';
import { recoverPendingProgressionCredits } from './services/progressionService';

async function main() {
  const config = loadServerConfig();
  await connectDatabase(config.mongoUri);

  const server = await createServerApp(config);
  // A claim can still be leased during startup. Revisit it after expiry and
  // drain subsequent batches without overlapping recovery passes.
  let recoveryTimer: NodeJS.Timeout | undefined;
  let shuttingDown = false;
  async function recoverCredits() {
    try {
      await recoverPendingProgressionCredits();
    } catch (err) {
      server.app.log.warn({ err }, 'Pending progression credit recovery failed');
    }
    if (!shuttingDown) recoveryTimer = setTimeout(recoverCredits, 15_000).unref();
  }
  await recoverCredits();
  await server.app.listen({
    port: config.port,
    host: config.host,
  });

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearTimeout(recoveryTimer);
    server.app.log.info(`Received ${signal}, shutting down gracefully...`);
    try {
      await server.close();
      await disconnectDatabase();
      process.exit(0);
    } catch (err) {
      server.app.log.error(err, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch(async (err) => {
  console.error('Failed to start DSA ARENA server:', err);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});
