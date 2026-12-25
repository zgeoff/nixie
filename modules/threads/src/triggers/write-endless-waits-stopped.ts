import type { WriteTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { collectEndlessWaits } from './collect-endless-waits.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Returns how many it stopped.
export async function writeEndlessWaitsStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  threadID: string,
): Promise<number> {
  const rows = await selectStandingWaits(tx).where('thread_id', '=', threadID).execute();

  const endless = collectEndlessWaits(rows, deps.getKnown().offers);

  for (const row of endless) {
    await writeWaitStopped(tx, deps, row);
  }

  return endless.length;
}
