import type { BackupStaging, Fetched, Manifest, Receipt, StagedSet } from '@heynixie/backup-set';
import invariant from 'tiny-invariant';

export interface TestStaging extends BackupStaging {
  // What the job reads. A set with no manifest was cut short.
  readonly sets: Map<number, Pick<StagedSet, 'manifest' | 'receipt'>>;
  readonly readShared: () => {
    readonly sets: readonly number[];
    readonly floor: number;
    readonly askedAtMs: number | null;
  };

  // What the job does next, and what the disk does.
  readonly answer: (receipt: Receipt) => void;
  readonly answerFetch: (fetched: Fetched) => void;
  readonly setIsJobRunning: (isRunning: boolean) => void;
  readonly setFailure: (failure: Error | null) => void;

  // Runs once, as nixie next raises the floor.
  readonly setFloorHook: (hook: () => Promise<void>) => void;
}

// The folder that nixie shares with the backup job, in memory. It outlives each host of a test, as
// the folder outlives nixie.
export function createTestStaging(): TestStaging {
  const sets = new Map<number, Pick<StagedSet, 'manifest' | 'receipt'>>();

  const held: {
    floor: number;
    askedAtMs: number | null;
    fetched: Fetched | null;
    isJobRunning: boolean;
    failure: Error | null;
    floorHook: () => Promise<void>;
  } = {
    floor: 0,
    askedAtMs: null,
    fetched: null,
    isJobRunning: false,
    failure: null,
    floorHook: () => Promise.resolve(),
  };

  return {
    sets,
    readShared: () => ({
      sets: [...sets.keys()],
      floor: held.floor,
      askedAtMs: held.askedAtMs,
    }),
    answer: (receipt) => {
      const found = sets.get(receipt.set);

      invariant(found !== undefined, 'the job answers for a set in the folder');

      sets.set(receipt.set, { ...found, receipt: JSON.stringify(receipt) });
    },
    answerFetch: (fetched) => {
      held.fetched = fetched;
    },
    setIsJobRunning: (isRunning) => {
      held.isJobRunning = isRunning;
    },
    setFailure: (failure) => {
      held.failure = failure;
    },
    setFloorHook: (hook) => {
      held.floorHook = hook;
    },
    listSets: () =>
      held.failure === null
        ? Promise.resolve(
            [...sets].map(([set, found]) => ({
              set,
              manifest: found.manifest,
              receipt: found.receipt,
            })),
          )
        : Promise.reject(held.failure),
    writeSet: async (set, write) => {
      const facts = await write(`/backup/${String(set)}`);

      const manifest: Manifest = { ...facts, copies: [] };

      sets.set(set, { manifest, receipt: null });
    },
    removeSet: (set) => {
      if (held.isJobRunning) {
        return Promise.resolve('job-running');
      }

      sets.delete(set);

      return Promise.resolve('removed');
    },
    readFloor: () => Promise.resolve(held.floor),
    writeFloor: async (set) => {
      const hook = held.floorHook;

      held.floor = set;
      held.floorHook = () => Promise.resolve();

      await hook();
    },
    askForFetch: (atMs) => {
      held.askedAtMs = atMs;

      return Promise.resolve();
    },
    readAskedFetch: () => Promise.resolve(held.askedAtMs),
    readFetched: () => Promise.resolve(held.fetched),
    clearFetch: () => {
      held.askedAtMs = null;
      held.fetched = null;

      return Promise.resolve();
    },
  };
}
