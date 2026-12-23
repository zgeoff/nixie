import type { CopyMark } from '@heynixie/backup-set';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { writeStoreCopy } from '../write-store-copy.ts';

export interface StagedCopyRequest {
  // A folder that doesn't exist yet.
  readonly folder: string;
  readonly clock: Clock;
  readonly ids: IDSource;
}

// Copies the running store into the folder with its keys in a file apart, and says what the copy
// holds.
export async function copyStore(store: Store, request: StagedCopyRequest): Promise<CopyMark> {
  const mark = await writeStoreCopy(store, {
    folder: request.folder,
    copyID: request.ids.uuid(),
    takenAtMs: request.clock.now(),
    apart: KEY_TABLES,
    seqFrom: LOG_SEQ,
    lineID: request.ids.uuid(),
  });

  return { copyID: mark.copyID, logSeq: mark.seq, lines: mark.lines };
}
