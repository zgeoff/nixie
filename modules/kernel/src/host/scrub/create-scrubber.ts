import type { Store } from '../../core-tier/types.ts';
import { runScrub } from './run-scrub.ts';

export interface Scrubber {
  // Scrubs now; when a reader blocks it, the scrub stays pending for retryPending. Never throws.
  readonly scrub: () => Promise<void>;

  // Throws the reason the first time the pending scrub fails again, so the failure shows once as
  // the loop's, however long a reader holds the log.
  readonly retryPending: () => Promise<void>;
}

export function createScrubber(store: Store): Scrubber {
  const state = { pending: false, reported: false };

  const scrubOnce = async () => {
    const failure = await runScrub(store);

    state.pending = failure !== null;
    state.reported &&= state.pending;

    return failure;
  };

  return {
    scrub: async () => {
      await scrubOnce();
    },
    retryPending: async () => {
      if (!state.pending) {
        return;
      }

      const failure = await scrubOnce();

      if (failure !== null && !state.reported) {
        state.reported = true;
        throw new Error(failure);
      }
    },
  };
}
