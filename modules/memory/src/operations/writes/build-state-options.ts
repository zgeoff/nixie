import type { ChangeOptions } from '@heynixie/versions';
import { MEMORY_CLEAR_KEY } from '../../constants.ts';
import type { MemoryClear, VersionWriter } from '../../types.ts';

// The options of a change that leaves the content alone.
export function buildStateOptions(maker: VersionWriter): ChangeOptions {
  return {
    clear: {
      [MEMORY_CLEAR_KEY]: {
        byOwner: maker.byOwner,
        threadID: maker.threadID,
      } satisfies MemoryClear,
    },
  };
}
