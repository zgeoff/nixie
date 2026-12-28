import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { BLIND_OWNER_NAME } from './constants.ts';
import { readConversationInbox } from './read-conversation-inbox.ts';

// What an inbox's model calls the user in place of their name, or null for one that may know it. An
// inbox that can't be read is taken for a blind one.
export function makeStandInReader(
  options: Pick<CreateConversationOptions, 'readAgentID'>,
): (tx: ReadTx<ChatScope>, threadID: string) => Promise<string | null> {
  return async (tx, threadID) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    return inbox === null || inbox.isBlind ? BLIND_OWNER_NAME : null;
  };
}
