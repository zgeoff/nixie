import type { WiredTx } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { CreateConversationOptions } from '../types.ts';
import { isAtWork } from './is-at-work.ts';
import type { ChatThread } from './types.ts';

// More than one turn holds, so a call at work is never left out.
const MOST_CALLS = 200;

// Ends the turn that the assistant is writing, so the message starts a new one. While a tool is at work
// the turn goes on, and the message waits for its next request.
export async function writeCutIn(
  wired: WiredTx,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'readToolUses'>,
): Promise<void> {
  const open = await options.readToolUses(wired, {
    threadID: CONVERSATION_THREAD_ID,
    turn: 'open',
    limit: MOST_CALLS,
  });

  if (open.turn !== null && !open.calls.some(isAtWork)) {
    await chat.interrupt(wired);
  }
}
