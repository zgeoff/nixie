import type { LogIndexErasure } from '../log/start-log-index';

// A log index that holds nothing, for a test that forgets with no search to check.
export const noLogIndex: LogIndexErasure = {
  removeRecords: () => Promise.resolve(),
  removeThread: () => Promise.resolve(),
  removeShredded: () => Promise.resolve(),
};
