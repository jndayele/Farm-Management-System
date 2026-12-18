import { connectDatabase, disconnectDatabase } from './config/database.js';
import { getEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createApp } from './app.js';
import { registerShutdownHandler, setupGracefulShutdown } from './utils/gracefulShutdown.js';

async function bootstrap(): Promise<void> {
  let env;
  try {
    env = getEnv();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }

  const serverLogger = createLogger('server');

  try {
    await connectDatabase();
    const app = createApp();

    const server = app.listen(env.PORT, () => {
      serverLogger.info(
        { port: env.PORT, env: env.NODE_ENV, url: `http://localhost:${env.PORT}` },
        'Server listening',
      );
    });

    registerShutdownHandler('database', disconnectDatabase);
    setupGracefulShutdown({ server });
  } catch (err) {
    serverLogger.fatal({ err }, 'Failed to start server');
    await disconnectDatabase().catch(() => undefined);
    process.exit(1);
  }
}

void bootstrap();
