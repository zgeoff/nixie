import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { readConversationInbox } from './read-conversation-inbox.ts';
import { readPredecessorHistory } from './read-predecessor-history.ts';

// The system prompt of each inbox: the distribution's, and for a follow-up the work before it. The
// runner is read when a prompt is, because the runner is declared with this.
export function makeSystemReader(
  options: Pick<CreateConversationOptions, 'readOriginalAgentID' | 'ownerName' | 'renderSystem'>,
  readRunner: () => Pick<ModelThreads, 'readRecord'>,
): (tx: ReadTx<ChatScope>, threadID: string) => Promise<string> {
  return async (tx, threadID) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    invariant(inbox !== null, 'the runner steps only a bound inbox of this feature');

    const system = await options.renderSystem(tx.wired, inbox);

    const history = await readPredecessorHistory(
      tx,
      { chat: readRunner() },
      { inboxID: threadID, ownerName: options.ownerName },
    );

    return history === '' ? system : `${system}\n\n${history}`;
  };
}
