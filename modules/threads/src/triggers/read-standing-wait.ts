import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { OwnedKey, WaitRow } from './types.ts';

// The wait that stands under its owner's key, or null.
export async function readStandingWait(
  tx: ReadTx<ThreadsScope>,
  owned: OwnedKey,
): Promise<WaitRow | null> {
  const row = await selectStandingWaits(tx)
    .where('owner', '=', owned.owner)
    .where('feature', '=', owned.feature)
    .where('key', '=', owned.key)
    .executeTakeFirst();

  return row ?? null;
}
