import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { BLIND_OWNER_NAME } from './constants.ts';
import { readConversationInbox } from './read-conversation-inbox.ts';
import { readPredecessorHistory } from './read-predecessor-history.ts';
import { renderWorkFacts } from './render-work-facts.ts';

// Each inbox's prompt: its instructions, the facts of its work, and for a follow-up the work before
// it. Blind work gets instructions of its own in place of the session prompt, so nothing personal
// reaches it. The runner is read per prompt, because the runner is declared with this.
export function makeSystemReader(
  options: Pick<
    CreateConversationOptions,
    'readAgentID' | 'ownerName' | 'renderSystem' | 'renderBlindSystem'
  >,
  readRunner: () => Pick<ModelThreads, 'readRecord'>,
): (tx: ReadTx<ChatScope>, threadID: string) => Promise<string> {
  const renderBlindSystem = options.renderBlindSystem ?? (() => Promise.resolve(''));

  return async (tx, threadID) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    invariant(inbox !== null, 'the runner steps only a bound inbox of this feature');

    const session = inbox.isBlind
      ? await renderBlindSystem(tx.wired)
      : await options.renderSystem(tx.wired, inbox);

    const ownerName = inbox.isBlind ? BLIND_OWNER_NAME : options.ownerName;
    const facts = renderWorkFacts(inbox, ownerName);

    const history = await readPredecessorHistory(
      tx,
      { chat: readRunner() },
      { inboxID: threadID, ownerName },
    );

    return [session, facts, history].filter((part) => part !== '').join('\n\n');
  };
}
