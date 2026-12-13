import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createDataSource } from './db/data-source.js';
import { describeError, logger } from './logger.js';

const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const dataSource = createDataSource(config.database, 'wms-api');
  await dataSource.initialize();

  const app = createApp({ config, dataSource });
  const server = app.listen(config.port, (error?: Error) => {
    if (error) {
      logger.error('failed to bind port', { port: config.port, ...describeError(error) });
      process.exit(1);
    }
    logger.info('wms api listening', { port: config.port, env: config.env });
  });

  const shutdown = (signal: string) => {
    logger.info('shutting down', { signal });
    setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
    server.close(() => {
      dataSource
        .destroy()
        .catch((error: unknown) => logger.error('error closing database pool', describeError(error)))
        .finally(() => process.exit(0));
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) logger.error(error.message);
  else logger.error('startup failed', describeError(error));
  process.exit(1);
});
