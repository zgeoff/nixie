import { describeError } from '../describe-error.ts';
import type { Cleanup, Clock, Store } from '../types.ts';

export interface Scrubber {
  // Scrubs now. When the scrub fails, the cleanup stays pending and a timer retries it.
  readonly request: () => void;
  readonly read: () => Cleanup;
  readonly stop: () => void;
}

const FIRST_RETRY_MS = 100;
const LONGEST_RETRY_MS = 30_000;

// A scrub fails while a reader holds the write-ahead log, and then the erased bytes stay on disk.
// The retry runs on wall time, with no call or restart needed, and doubles its delay up to a bound.
export function createScrubber(store: Store, clock: Clock): Scrubber {
  let cleanup: Cleanup = { kind: 'clean' };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const scrub = (): void => {
    timer = null;

    if (stopped) {
      return;
    }

    try {
      store.scrub();

      if (cleanup.kind === 'pending') {
        console.info(`core scrubbed the store after ${cleanup.attempts} failed attempts`);
      }

      cleanup = { kind: 'clean' };
    } catch (error) {
      const attempts = cleanup.kind === 'pending' ? cleanup.attempts + 1 : 1;
      const sinceMs = cleanup.kind === 'pending' ? cleanup.sinceMs : clock.now();

      cleanup = { kind: 'pending', sinceMs, attempts, lastError: describeError(error) };

      if (attempts === 1) {
        console.error('core could not scrub the store and will retry', error);
      }

      const delayMs = Math.min(FIRST_RETRY_MS * 2 ** (attempts - 1), LONGEST_RETRY_MS);

      timer = setTimeout(scrub, delayMs);
    }
  };

  return {
    request: () => {
      if (timer !== null) {
        clearTimeout(timer);
      }

      scrub();
    },
    read: () => cleanup,

    // A last try before the store closes, so a pending cleanup ends with the run when it can.
    stop: () => {
      if (timer !== null) {
        clearTimeout(timer);
      }

      if (cleanup.kind === 'pending') {
        scrub();
      }

      stopped = true;

      if (timer !== null) {
        clearTimeout(timer);
      }
    },
  };
}
