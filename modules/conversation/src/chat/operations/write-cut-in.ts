import type { WiredTx } from '@heynixie/kernel';
import type { CreateConversationOptions } from '../types.ts';
import { isAtWork } from './is-at-work.ts';

// More than one turn holds, so a call at work is never left out.
const MOST_CALLS = 200;

// One runner thread of the conversation, as a message cuts into its turn.
export interface CutTarget {
  readonly threadID: string;
  readonly interrupt: (wired: WiredTx) => Promise<void>;
}

// Ends the turn that the assistant is writing, so the message starts a new one. While a tool is at work
// the turn goes on, and the message waits for its next request.
export async function writeCutIn(
  wired: WiredTx,
  target: CutTarget,
  options: Pick<CreateConversationOptions, 'readToolUses'>,
): Promise<void> {
  const open = await options.readToolUses(wired, {
    threadID: target.threadID,
    turn: 'open',
    limit: MOST_CALLS,
  });

  if (open.turn !== null && !open.calls.some(isAtWork)) {
    await target.interrupt(wired);
  }
}
