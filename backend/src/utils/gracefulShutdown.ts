import type { Server } from 'node:http';
import { createLogger } from '../config/logger.js';

const shutdownLogger = createLogger('graceful-shutdown');

export interface ShutdownHandler {
  name: string;
  fn: () => Promise<void> | void;
}

export interface SetupGracefulShutdownOptions {
  server: Pick<Server, 'close'>;
  timeoutMs?: number;
  exit?: (code: number) => void;
}

let shuttingDown = false;
const handlers: ShutdownHandler[] = [];

export function isShuttingDown(): boolean {
  return shuttingDown;
}

export function registerShutdownHandler(name: string, fn: () => Promise<void> | void): void {
  handlers.push({ name, fn });
}

export function resetShutdownState(): void {
  shuttingDown = false;
  handlers.length = 0;
}

export function setupGracefulShutdown(options: SetupGracefulShutdownOptions): () => void {
  const { server, timeoutMs = 10_000, exit = (code: number) => process.exit(code) } = options;

  const runShutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) {
      shutdownLogger.warn({ reason }, 'Shutdown already in progress; ignoring signal');
      return;
    }

    shuttingDown = true;
    shutdownLogger.info({ reason }, 'Starting graceful shutdown');

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      shutdownLogger.error({ timeoutMs, reason }, 'Graceful shutdown timed out; forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref();

    try {
      await new Promise<void>((resolve) => {
        server.close((err) => {
          if (err) {
            shutdownLogger.warn({ err }, 'HTTP server close reported an error');
          }
          resolve();
        });
      });

      const orderedHandlers = [...handlers].reverse();
      for (const handler of orderedHandlers) {
        try {
          shutdownLogger.info({ handler: handler.name }, 'Running shutdown handler');
          await handler.fn();
        } catch (err) {
          shutdownLogger.error({ err, handler: handler.name }, 'Shutdown handler failed');
        }
      }
    } finally {
      clearTimeout(timer);
    }

    if (!timedOut) {
      shutdownLogger.info({ exitCode }, 'Graceful shutdown complete');
      exit(exitCode);
    }
  };

  const onSigTerm = (): void => {
    void runShutdown('SIGTERM', 0);
  };

  const onSigInt = (): void => {
    void runShutdown('SIGINT', 0);
  };

  const onUnhandledRejection = (reason: unknown): void => {
    shutdownLogger.fatal({ err: reason }, 'Unhandled promise rejection');
    void runShutdown('unhandledRejection', 1);
  };

  const onUncaughtException = (err: Error): void => {
    shutdownLogger.fatal({ err }, 'Uncaught exception');
    void runShutdown('uncaughtException', 1);
  };

  process.on('SIGTERM', onSigTerm);
  process.on('SIGINT', onSigInt);
  process.on('unhandledRejection', onUnhandledRejection);
  process.on('uncaughtException', onUncaughtException);

  return () => {
    process.off('SIGTERM', onSigTerm);
    process.off('SIGINT', onSigInt);
    process.off('unhandledRejection', onUnhandledRejection);
    process.off('uncaughtException', onUncaughtException);
  };
}
