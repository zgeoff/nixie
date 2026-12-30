import type { ThreadToolUse } from '@heynixie/agent';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { CreateConversationOptions } from '../types.ts';

// The tool call that began the action, when the agent that asks made it in the same inbox. null for
// any other action, such as one that a script made, and for anyone who asks from outside an inbox.
export async function readOwnCall(
  wired: WiredRead,
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  asked: Pick<ActionOrigin, 'cause'>,
  actionID: string,
): Promise<ThreadToolUse | null> {
  const inboxID = findAskingThread(asked.cause);

  if (inboxID === null) {
    return null;
  }

  const read = await options.readToolUses(wired, { threadID: inboxID, actionID, limit: 1 });

  return read.calls[0] ?? null;
}
