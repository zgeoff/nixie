import type { SummaryTarget } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { readConversationInbox } from './read-conversation-inbox.ts';
import { renderBlindCompaction } from './render-blind-compaction.ts';

// The words that ask an inbox's model for a summary: the distribution's, and the feature's own for
// blind work.
export function makeCompactionReader(
  options: Pick<CreateConversationOptions, 'readAgentID'>,
  renderCompaction: NonNullable<CreateConversationOptions['renderCompaction']>,
): (tx: ReadTx<ChatScope>, threadID: string, summary: SummaryTarget) => Promise<string> {
  return async (tx, threadID, summary) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    invariant(inbox !== null, 'the runner steps only a bound inbox of this feature');

    return inbox.isBlind
      ? renderBlindCompaction(summary)
      : renderCompaction(tx.wired, threadID, summary);
  };
}
