import type { ThreadToolUse } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { CreateConversationOptions } from '../types.ts';

// The assistant's own tool call that began the action, or null for any other action, such as one that
// a script made.
export async function readOwnCall(
  wired: WiredRead,
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  actionID: string,
): Promise<ThreadToolUse | null> {
  const read = await options.readToolUses(wired, {
    threadID: CONVERSATION_THREAD_ID,
    actionID,
    limit: 1,
  });

  return read.calls[0] ?? null;
}
