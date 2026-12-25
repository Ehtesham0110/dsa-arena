import { createServerApp } from './app';
import { loadServerConfig } from './config/env';
import { connectDatabase, disconnectDatabase } from './db/connection';

async function main() {
  const config = loadServerConfig();
  await connectDatabase(config.mongoUri);

  const server = await createServerApp(config);
  await server.app.listen({
    port: config.port,
    host: config.host,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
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
