import type { Clock } from '@zgeoff/std';

export interface JourneyClock extends Clock {
  // Moves the time forward by skipMs at once, as a stretch while nixie is stopped does. Timers that
  // fall due in that stretch fire.
  readonly advance: (skipMs: number) => void;
}

// The longest delay setTimeout keeps; a longer one fires at once.
const MAX_TIMEOUT_MS = 2_147_483_647;

interface JourneyTimer {
  readonly dueMs: number;
  readonly fire: () => void;
  handle: ReturnType<typeof setTimeout>;
}

// A clock that starts at startMs and runs at real speed, so a served nixie's timers, Docker calls
// and retries still end, while dates stay the same on every run.
export function buildJourneyClock(startMs: number): JourneyClock {
  const startedAtMs = Date.now();
  let skippedMs = 0;

  const pending = new Set<JourneyTimer>();

  const now = () => startMs + skippedMs + (Date.now() - startedAtMs);

  const arm = (timer: JourneyTimer) => {
    const leftMs = Math.max(0, timer.dueMs - now());

    timer.handle = setTimeout(
      () => {
        if (leftMs > MAX_TIMEOUT_MS) {
          arm(timer);

          return;
        }

        pending.delete(timer);
        timer.fire();
      },
      Math.min(leftMs, MAX_TIMEOUT_MS),
    );
  };

  const schedule = (fire: () => void, delayMs: number) => {
    const timer: JourneyTimer = {
      dueMs: now() + Math.max(0, delayMs),
      fire,
      handle: setTimeout(() => {}, 0),
    };

    clearTimeout(timer.handle);

    pending.add(timer);

    arm(timer);

    return () => {
      clearTimeout(timer.handle);

      pending.delete(timer);
    };
  };

  return {
    now,
    schedule,
    sleep: (delayMs, signal) => {
      const slept = Promise.withResolvers<void>();

      if (signal?.aborted === true) {
        slept.resolve();

        return slept.promise;
      }

      const cancel = schedule(() => {
        signal?.removeEventListener('abort', onAbort);
        slept.resolve();
      }, delayMs);

      const onAbort = () => {
        cancel();

        slept.resolve();
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      return slept.promise;
    },
    advance: (skipMs) => {
      skippedMs += skipMs;

      for (const timer of pending) {
        clearTimeout(timer.handle);
        arm(timer);
      }
    },
  };
}
