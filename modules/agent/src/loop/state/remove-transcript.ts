import type { ForgetResult, WriteTx } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from '../../constants.ts';
import type { GuestUse } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { removeGuests } from './remove-guests.ts';

// Erase the transcript and release the sandboxes that may hold its words.
export async function removeTranscript(
  tx: WriteTx<LoopScope>,
  guest: GuestUse | null,
  threadID: string,
): Promise<ForgetResult> {
  await removeGuests(tx, guest, threadID);

  return tx.forget({ type: AGENT_THREAD_TYPE, id: threadID });
}
