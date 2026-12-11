import { systemClock } from '@heynixie/clock';
import type { StartedMemoryStore } from '@heynixie/memory';
import { startMemoryStore } from '@heynixie/memory';
import type { DataLog } from './start-data-log';

// A memory store over a stopped nixie's data, whose checker asserts nothing, so a seed writes through
// the store's own functions.
export function startSeedMemory(context: DataLog['context']): Promise<StartedMemoryStore> {
  return startMemoryStore({
    log: context.log,
    definitions: context.definitions,
    clock: systemClock,
    ownerName: 'the owner',
  });
}
