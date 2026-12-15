import type { ActivityEntry, Clock } from '../types.ts';
import { toMessage } from './to-message.ts';
import type { Journal } from './types.ts';

// Holds one app's append-only activity record and its held steps. Each entry is a copy taken when
// it is recorded, so a handler that later changes the value it returned can't rewrite history.
export function createJournal(clock: Clock): Journal {
  const entries: ActivityEntry[] = [];

  return {
    entries,
    pending: new Map(),
    settling: new Map(),
    settled: new Map(),
    record(entry) {
      entries.push({ ...toEntryCopy(entry), at: clock.now().toISOString() });
    },
  };
}

// an input or result that can't be copied, such as a function, is left out and the reason kept
function toEntryCopy<T extends { input: unknown; result?: unknown; error?: string }>(entry: T): T {
  try {
    return structuredClone(entry);
  } catch (error) {
    const reason = `the input or result could not be recorded: ${toMessage(error)}`;

    return {
      ...entry,
      input: undefined,
      result: undefined,
      error: entry.error === undefined ? reason : `${entry.error}; ${reason}`,
    };
  }
}
