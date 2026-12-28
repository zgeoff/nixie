import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { readConversationInbox } from './read-conversation-inbox.ts';
import { readPredecessorHistory } from './read-predecessor-history.ts';
import { renderWorkFacts } from './render-work-facts.ts';

// The system prompt of each inbox: the distribution's and the facts of its work, and for a follow-up
// the work before it. Blind work gets the facts alone, so nothing personal reaches it. The
// runner is read when a prompt is, because the runner is declared with this.
export function makeSystemReader(
  options: Pick<CreateConversationOptions, 'readAgentID' | 'ownerName' | 'renderSystem'>,
  readRunner: () => Pick<ModelThreads, 'readRecord'>,
): (tx: ReadTx<ChatScope>, threadID: string) => Promise<string> {
  return async (tx, threadID) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    invariant(inbox !== null, 'the runner steps only a bound inbox of this feature');

    const session = inbox.isBlind ? '' : await options.renderSystem(tx.wired, inbox);
    const facts = renderWorkFacts(inbox, options.ownerName);

    const history = await readPredecessorHistory(
      tx,
      { chat: readRunner() },
      { inboxID: threadID, ownerName: options.ownerName },
    );

    return [session, facts, history].filter((part) => part !== '').join('\n\n');
  };
}
