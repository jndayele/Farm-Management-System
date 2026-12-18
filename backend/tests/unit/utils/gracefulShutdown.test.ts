import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isShuttingDown,
  registerShutdownHandler,
  resetShutdownState,
  setupGracefulShutdown,
} from '../../../src/utils/gracefulShutdown.js';

describe('gracefulShutdown', () => {
  let cleanupListeners: (() => void) | undefined;

  beforeEach(() => {
    resetShutdownState();
  });

  afterEach(() => {
    cleanupListeners?.();
    cleanupListeners = undefined;
    resetShutdownState();
    vi.useRealTimers();
  });

  it('runs registered handlers in reverse order, flips flag, and exits 0', async () => {
    const order: string[] = [];
    const exit = vi.fn();
    const close = vi.fn((cb?: (err?: Error) => void) => {
      order.push('server');
      cb?.();
    });

    registerShutdownHandler('first', () => {
      order.push('first');
    });
    registerShutdownHandler('second', () => {
      order.push('second');
    });

    cleanupListeners = setupGracefulShutdown({
      server: { close } as unknown as { close: (cb?: (err?: Error) => void) => unknown } as never,
      exit,
    });

    expect(isShuttingDown()).toBe(false);
    process.emit('SIGTERM');

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });

    expect(isShuttingDown()).toBe(true);
    expect(order).toEqual(['server', 'second', 'first']);
  });

  it('continues running remaining handlers when one fails', async () => {
    const ran: string[] = [];
    const exit = vi.fn();
    const close = vi.fn((cb?: (err?: Error) => void) => cb?.());

    registerShutdownHandler('db', () => {
      ran.push('db');
    });
    registerShutdownHandler('failing-worker', () => {
      ran.push('failing-worker');
      throw new Error('boom');
    });

    cleanupListeners = setupGracefulShutdown({
      server: { close } as never,
      exit,
    });

    process.emit('SIGINT');

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });

    expect(ran).toEqual(['failing-worker', 'db']);
  });

  it('ignores a second signal while shutdown is already in progress', async () => {
    let resolveHandler: (() => void) | undefined;
    const handlerFn = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveHandler = resolve;
        }),
    );
    const exit = vi.fn();
    const close = vi.fn((cb?: (err?: Error) => void) => cb?.());

    registerShutdownHandler('slow', handlerFn);
    cleanupListeners = setupGracefulShutdown({
      server: { close } as never,
      exit,
    });

    process.emit('SIGTERM');
    process.emit('SIGINT');

    expect(isShuttingDown()).toBe(true);
    await vi.waitFor(() => {
      expect(handlerFn).toHaveBeenCalledTimes(1);
    });

    resolveHandler?.();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('exits with code 1 when shutdown times out', () => {
    vi.useFakeTimers();

    const exit = vi.fn();
    const close = vi.fn(); // never calls callback -> hangs

    cleanupListeners = setupGracefulShutdown({
      server: { close },
      timeoutMs: 500,
      exit,
    });

    process.emit('SIGTERM');
    expect(isShuttingDown()).toBe(true);
    expect(exit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);

    expect(exit).toHaveBeenCalledWith(1);
  });
});
