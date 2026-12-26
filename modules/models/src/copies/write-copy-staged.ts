import type { WriteTx } from '@heynixie/kernel';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsScope } from '../types.ts';
import { COPY_KINDS } from './constants.ts';
import { isKeepingCopies } from './is-keeping-copies.ts';
import { writeCopyEvent } from './write-copy-event.ts';

// Notes a copy before its bytes are written, so the next start finds one that a crash cut. Returns
// whether to write it, which is false while copies are off and for a request that has one already.
export async function writeCopyStaged(
  tx: WriteTx<ModelsScope>,
  requestID: string,
  startsOn: boolean,
): Promise<boolean> {
  const settings = await modelsSettings.read(tx);

  const row = await tx.db
    .selectFrom('models_copies')
    .select('state')
    .where('request_id', '=', requestID)
    .executeTakeFirst();

  if (row !== undefined || !isKeepingCopies(settings.values.keepCopies, startsOn, tx.nowMs)) {
    return false;
  }

  await writeCopyEvent(tx, { kind: COPY_KINDS.staged, requestID });

  return true;
}
