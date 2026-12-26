import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import type { OwnedKey, TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends every wait under the owner's key: the one that stands, one whose match was forgotten, and each
// past its end, which could still hear late news.
export async function writeOwnedWaitsStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  owned: OwnedKey,
): Promise<void> {
  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('owner', '=', owned.owner)
    .where('feature', '=', owned.feature)
    .where('key', '=', owned.key)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    await writeWaitStopped(tx, deps, row);
  }
}
