import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { CopyMark, Store } from '@heynixie/storage';
import { writeStoreCopy } from '../write-store-copy.ts';

export interface StoreCopyPlan {
  // A folder that doesn't exist yet.
  readonly folder: string;
  readonly clock: Clock;
  readonly ids: IDSource;
}

// Copies the running store into the folder with its keys in a file apart, and says what the copy
// holds.
export function copyStore(store: Store, plan: StoreCopyPlan): Promise<CopyMark> {
  return writeStoreCopy(store, {
    folder: plan.folder,
    copyID: plan.ids.uuid(),
    takenAtMs: plan.clock.now(),
    apart: KEY_TABLES,
    seqFrom: LOG_SEQ,
    lineID: plan.ids.uuid(),
  });
}
