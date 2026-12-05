import { onTestFinished } from 'bun:test';
import { sql } from 'kysely';
import { holdSources } from '../gate/hold-sources';

export interface StubHold {
  // puts the hold on every task, as the recorded time `sinceMs`
  readonly hold: (sinceMs?: number) => void;
  readonly release: () => void;
}

// Fills the list of the holds that features add with one hold that the test puts on and takes off,
// and empties the list when the test ends. The reason is the name of the feature's hold that the
// test stands in for.
export function useStubHold(reason: string): StubHold {
  let heldSinceMs: number | null = null;

  holdSources.set([
    {
      reason,
      check: () => sql`${heldSinceMs === null ? 0 : 1}`,
      tables: [],
      readSince: () => Promise.resolve(heldSinceMs),
    },
  ]);

  onTestFinished(() => {
    holdSources.set([]);
  });

  return {
    hold: (sinceMs = 1000) => {
      heldSinceMs = sinceMs;
    },
    release: () => {
      heldSinceMs = null;
    },
  };
}
