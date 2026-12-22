import type { Store } from '../core-tier/types.ts';
import type { Clock } from '../types.ts';

export interface CrashSwitch {
  // A host's own handles on the store and the clock, which answer until the crash.
  readonly store: Omit<Store, 'close'>;
  readonly clock: Clock;

  // Cuts the handles off before it returns. Resolves once each store call in flight has ended, so
  // the store is free and the caller is outside the transaction it may have crashed in.
  readonly crash: () => Promise<void>;
}

// Leaves what killing a process leaves: a write in flight rolls back, and no store call or sleep of
// the crashed host ever settles. An error would run its failure paths, which a killed process never
// does.
export function createCrashSwitch(store: Store, clock: Clock): CrashSwitch {
  const state = { hasCrashed: false };

  const inFlight = new Set<Promise<unknown>>();

  const refuseCrashed = (): void => {
    if (state.hasCrashed) {
      throw new Error('the host crashed, so this transaction rolls back');
    }
  };

  const answer = async <T>(run: () => Promise<T>): Promise<T> => {
    if (state.hasCrashed) {
      return waitForever();
    }

    const call = run();

    inFlight.add(call);

    const [ended] = await Promise.allSettled([call]);

    inFlight.delete(call);

    if (state.hasCrashed) {
      return waitForever();
    }

    if (ended.status === 'rejected') {
      throw ended.reason;
    }

    return ended.value;
  };

  return {
    store: {
      withWriteTransaction: (work) =>
        answer(() =>
          store.withWriteTransaction(async (tx) => {
            refuseCrashed();

            const result = await work(tx);

            refuseCrashed();

            return result;
          }),
        ),
      withReadTransaction: (work) =>
        answer(() =>
          store.withReadTransaction((tx) => {
            refuseCrashed();

            return work(tx);
          }),
        ),
      isInTransaction: () => store.isInTransaction(),
      readMigrations: (owners) => answer(() => store.readMigrations(owners)),
      runMigrations: (owners, atMs) => answer(() => store.runMigrations(owners, atMs)),
      scrub: () => answer(() => store.scrub()),
      writeCopy: (request) => answer(() => store.writeCopy(request)),
      readCopyMark: () => answer(() => store.readCopyMark()),
      removeCopyMark: () => answer(() => store.removeCopyMark()),
      readLineID: () => answer(() => store.readLineID()),
    },
    clock: {
      now: () => clock.now(),

      // The next host shares the clock, so moving it would fire the crashed host's timeouts.
      sleep: async (durationMs, signal) => {
        await clock.sleep(durationMs, signal);

        if (state.hasCrashed) {
          await waitForever();
        }
      },
    },
    crash: async () => {
      state.hasCrashed = true;

      await Promise.allSettled(inFlight);
    },
  };
}

function waitForever<T>(): Promise<T> {
  return new Promise<T>(() => {});
}
