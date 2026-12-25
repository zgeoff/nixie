import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Stops each wait of the thread that never ends by itself, and returns how many. One that comes once
// ends as it comes, and one that a feature set for its asker ends when that feature says.
export async function writeEndlessWaitsStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  threadID: string,
): Promise<number> {
  const rows = await selectStandingWaits(tx)
    .where('thread_id', '=', threadID)
    .where('owner', '!=', 'asker')
    .where('until_ms', 'is', null)
    .execute();

  const offers = deps.getKnown().offers;
  const endless = rows.filter((row) => offers.get(row.trigger_name)?.trigger.comesOnce !== true);

  for (const row of endless) {
    await writeWaitStopped(tx, deps, row);
  }

  return endless.length;
}
