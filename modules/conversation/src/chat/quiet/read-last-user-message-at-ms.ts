import type { ModelThreads } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';

// When the user last wrote in the one conversation's inbox, or null for never.
export async function readLastUserMessageAtMs(
  wired: WiredRead,
  readRecord: ModelThreads['readRecord'],
): Promise<number | null> {
  const [said] = await readRecord(wired, CONVERSATION_THREAD_ID, {
    isNewest: true,
    isFromUser: true,
    limit: 1,
  });

  return said?.atMs ?? null;
}
