import type { WriteTx } from '@heynixie/kernel';
import type { GuestUse } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { collectGuestKeys } from './collect-guest-keys.ts';
import { readThreadRecords } from './read-thread-records.ts';

// Gives up each sandbox that the thread's requests ran in, because its memory may hold the thread's
// words.
export async function removeGuests(
  tx: WriteTx<LoopScope>,
  guest: GuestUse | null,
  threadID: string,
): Promise<void> {
  if (guest === null) {
    return;
  }

  const records = await readThreadRecords(tx, threadID);

  for (const key of collectGuestKeys(records, threadID)) {
    await guest.remove(tx.wired, key);
  }
}
