import type { TestStore } from '@heynixie/storage/test-utils';
import type { Clock } from '../types.ts';

export interface CrashSwitch {
  // A host's own handle on the clock, which wakes its sleepers until the crash.
  readonly clock: Clock;

  // Cuts the host off from its store and its clock before it returns, and returns the store for the
  // next host.
  readonly crash: () => TestStore;
}

// Leaves what killing a process leaves: no store call or sleep of the crashed host ever settles.
export function createCrashSwitch(store: TestStore, clock: Clock): CrashSwitch {
  const state = { hasCrashed: false };

  return {
    clock: {
      now: () => clock.now(),

      // The next host shares the clock, so moving it would fire the crashed host's timeouts.
      sleep: async (durationMs, signal) => {
        await clock.sleep(durationMs, signal);

        if (state.hasCrashed) {
          await new Promise(() => {});
        }
      },
    },
    crash: () => {
      state.hasCrashed = true;

      return store.crash();
    },
  };
}
