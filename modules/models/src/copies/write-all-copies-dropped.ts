import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { COPY_KINDS } from './constants.ts';
import { writeCopyEvent } from './write-copy-event.ts';

// Drops every copy, and each one whose bytes are being written now. Nothing opens one from then on,
// and the upkeep removes the bytes next.
export async function writeAllCopiesDropped(tx: WriteTx<ModelsScope>): Promise<void> {
  const rows = await tx.db
    .selectFrom('models_copies')
    .select('request_id')
    .where('state', 'in', ['staged', 'kept'])
    .execute();

  for (const row of rows) {
    await writeCopyEvent(tx, { kind: COPY_KINDS.dropped, requestID: row.request_id });
  }
}
