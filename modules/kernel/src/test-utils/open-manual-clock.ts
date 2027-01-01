interface Sleeper {
  readonly wakeAtElapsedMs: number;
  readonly wake: () => void;
  readonly signal: AbortSignal;
}

// Owns the pending waits on the clock that the test host shares across restarts.
export function openManualClock(startMs: number) {
  let nowMs = startMs;
  let elapsedMs = 0;
  let isDisposed = false;

  const sleepers = new Set<Sleeper>();

  const clock = {
    now: () => nowMs,
    advance: (durationMs: number) => {
      if (!Number.isFinite(durationMs) || durationMs < 0) {
        throw new RangeError('advance the clock by zero or more milliseconds');
      }

      nowMs += durationMs;
      elapsedMs += durationMs;

      for (const sleeper of sleepers) {
        if (sleeper.wakeAtElapsedMs <= elapsedMs) {
          sleeper.wake();
        }
      }
    },
    setBack: (durationMs: number) => {
      if (!Number.isFinite(durationMs) || durationMs < 0) {
        throw new RangeError('set the clock back by zero or more milliseconds');
      }

      nowMs -= durationMs;
    },
    sleep: async (durationMs: number, signal: AbortSignal) => {
      if (isDisposed) {
        return new Promise<void>(() => {});
      }

      if (signal.aborted) {
        return;
      }

      const woken = Promise.withResolvers<undefined>();

      const sleeper: Sleeper = {
        wakeAtElapsedMs: elapsedMs + Math.max(0, durationMs),
        wake: () => {
          woken.resolve(undefined);
        },
        signal,
      };

      sleepers.add(sleeper);
      signal.addEventListener('abort', sleeper.wake, { once: true });

      await woken.promise;

      if (sleepers.delete(sleeper)) {
        signal.removeEventListener('abort', sleeper.wake);
      }
    },
  };

  return {
    clock,
    [Symbol.dispose]: () => {
      isDisposed = true;

      for (const sleeper of sleepers) {
        sleeper.signal.removeEventListener('abort', sleeper.wake);
      }

      sleepers.clear();
    },
  };
}
