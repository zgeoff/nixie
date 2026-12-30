import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends every wait that a feature set for an asker under the key: the one that stands, one that was
// forgotten, and each past its end, which could still hear late news.
export async function writeAskerWaitStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  feature: string,
  key: string,
): Promise<void> {
  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('owner', '=', 'asker')
    .where('feature', '=', feature)
    .where('key', '=', key)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    await writeWaitStopped(tx, deps, row);
  }
}
