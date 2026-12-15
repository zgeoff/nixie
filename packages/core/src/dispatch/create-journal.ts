import type { ActivityEntry, Clock } from '../types.ts';
import type { Journal } from './types.ts';

// Holds one app's append-only activity record and its held steps.
export function createJournal(clock: Clock): Journal {
  const entries: ActivityEntry[] = [];

  return {
    entries,
    pending: new Map(),
    settling: new Map(),
    settled: new Map(),
    record(entry) {
      entries.push({ ...entry, at: clock.now().toISOString() });
    },
  };
}
