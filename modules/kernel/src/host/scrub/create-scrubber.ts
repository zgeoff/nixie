import type { Store } from '../../core-tier/types.ts';
import { runScrub } from './run-scrub.ts';

export interface Scrubber {
  // Scrubs now; when a reader blocks it, the scrub stays pending for retryPending. Never throws.
  readonly scrub: () => Promise<void>;

  // Throws what blocked the pending scrub each time it fails again, so the loop counts as failing for
  // as long as a reader holds the log.
  readonly retryPending: () => Promise<void>;
}

export function createScrubber(store: Store): Scrubber {
  const state = { isPending: false };

  const scrubOnce = async () => {
    const blocked = await runScrub(store);

    state.isPending = blocked !== null;

    return blocked;
  };

  return {
    scrub: async () => {
      await scrubOnce();
    },
    retryPending: async () => {
      const blocked = state.isPending ? await scrubOnce() : null;

      if (blocked !== null) {
        throw blocked.error;
      }
    },
  };
}
