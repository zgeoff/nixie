import type { WriteTx } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from '../../constants.ts';
import type { GuestUse } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { removeGuests } from './remove-guests.ts';

// Erases every loop record of the thread, as forgetting a task forgets its transcript, and gives up
// the sandboxes whose memory may hold its words.
export async function removeTranscript(
  tx: WriteTx<LoopScope>,
  guest: GuestUse | null,
  threadID: string,
): Promise<void> {
  await removeGuests(tx, guest, threadID);

  await tx.forget({ type: AGENT_THREAD_TYPE, id: threadID });
}
