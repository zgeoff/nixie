import type { Clock } from '../types.ts';

export interface PreparesInFlight {
  readonly track: (operation: string, running: Promise<unknown>) => void;

  // Waits until every prepare still running ends or the timeout passes, then names each one that
  // is still running.
  readonly waitUntilEnded: (timeoutMs: number, clock: Clock) => Promise<readonly string[]>;
}

interface Running {
  readonly operation: string;
  readonly ended: Promise<unknown>;
}

// A stop answers an action at once, but its prepare goes on until its own cleanup ends, so the
// host's stop waits for it.
export function createPreparesInFlight(): PreparesInFlight {
  const inFlight = new Set<Running>();

  return {
    track: (operation, running) => {
      const entry = { operation, ended: Promise.allSettled([running]) };

      inFlight.add(entry);

      void (async () => {
        await entry.ended;

        inFlight.delete(entry);
      })();
    },
    waitUntilEnded: async (timeoutMs, clock) => {
      const timer = new AbortController();

      await Promise.race([
        Promise.all([...inFlight].map((entry) => entry.ended)),
        clock.sleep(timeoutMs, timer.signal),
      ]);

      timer.abort();

      return [...inFlight].map((entry) => `prepare of ${entry.operation}`);
    },
  };
}
