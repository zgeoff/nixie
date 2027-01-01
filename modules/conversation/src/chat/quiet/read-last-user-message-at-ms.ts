import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { readLastUserPost } from '../../ordinary/read-last-user-post.ts';
import type { ChatScope } from '../types.ts';

// When the user last wrote in any thread, or null for never. A message can stand in the first agent's
// inbox alone.
export async function readLastUserMessageAtMs(
  tx: ReadTx<ChatScope>,
  readRecord: ModelThreads['readRecord'],
): Promise<number | null> {
  const posted = await readLastUserPost(tx);

  const [said] = await readRecord(tx.wired, CONVERSATION_THREAD_ID, {
    isNewest: true,
    isFromUser: true,
    limit: 1,
  });

  const times = [posted?.atMs, said?.atMs].filter((atMs) => atMs !== undefined);

  return times.length === 0 ? null : Math.max(...times);
}
