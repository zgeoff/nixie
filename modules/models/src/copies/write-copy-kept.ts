import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { COPY_KINDS } from './constants.ts';
import type { CopyFacts } from './types.ts';
import { writeCopyEvent } from './write-copy-event.ts';

export interface StoredCopy extends CopyFacts {
  readonly key: Uint8Array;
  readonly bytes: number;
}

// Names the bytes as a copy, unless the user deleted the copies
// while they were written. Returns whether it did, because nothing else removes the bytes then.
export async function writeCopyKept(tx: WriteTx<ModelsScope>, copy: StoredCopy): Promise<boolean> {
  const row = await tx.db
    .selectFrom('models_copies')
    .select('state')
    .where('request_id', '=', copy.requestID)
    .executeTakeFirst();

  if (row?.state !== 'staged') {
    return false;
  }

  await writeCopyEvent(tx, {
    kind: COPY_KINDS.kept,
    requestID: copy.requestID,
    clear: { threadID: copy.threadID, bytes: copy.bytes },
    payload: { key: copy.key.toBase64() },
  });

  return true;
}
