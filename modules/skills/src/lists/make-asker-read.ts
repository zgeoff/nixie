import { findAskingThread } from '@heynixie/threads';
import type { AskingTx, SkillAsker, SkillsOptions } from '../types.ts';

// Reads who asks, with the skills of the thread that the action works for. An action of nobody's
// thread has none, unless the user asks.
export function makeAskerRead(
  options: Pick<SkillsOptions, 'isOwner' | 'readListed'>,
): (tx: AskingTx) => Promise<SkillAsker> {
  return async (tx) => {
    if (options.isOwner(tx.action.actor)) {
      return { isYou: true, listed: null };
    }

    const threadID = findAskingThread(tx.action.cause);
    const listed = threadID === null ? null : await options.readListed(tx.wired, threadID);

    return { isYou: false, listed };
  };
}
