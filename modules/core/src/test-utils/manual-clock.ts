import type { Clock } from '../types.ts';

export interface ManualClock extends Clock {
  readonly advance: (durationMs: number) => void;
}

interface Sleeper {
  readonly wakeAtMs: number;
  readonly wake: () => void;
}

// Time moves only when a test advances it. advance wakes each sleeper whose time has come, so a
// worker runs its pass after the test moves the clock past its interval.
export function manualClock(startMs: number): ManualClock {
  let nowMs = startMs;

  const sleepers = new Set<Sleeper>();

  return {
    now: () => nowMs,
    advance: (durationMs) => {
      if (!Number.isFinite(durationMs) || durationMs < 0) {
        throw new RangeError('advance the clock by zero or more milliseconds');
      }

      nowMs += durationMs;

      for (const sleeper of sleepers) {
        if (sleeper.wakeAtMs <= nowMs) {
          sleeper.wake();
        }
      }
    },
    sleep: async (durationMs, signal) => {
      if (signal.aborted) {
        return;
      }

      const woken = Promise.withResolvers<undefined>();

      const sleeper: Sleeper = {
        wakeAtMs: nowMs + Math.max(0, durationMs),
        wake: () => {
          woken.resolve(undefined);
        },
      };

      sleepers.add(sleeper);
      signal.addEventListener('abort', sleeper.wake, { once: true });

      await woken.promise;

      sleepers.delete(sleeper);
      signal.removeEventListener('abort', sleeper.wake);
    },
  };
}
