import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { ForgetRefusal } from '../schema/forget-refusal.ts';
import type { ChatScope, CreateConversationOptions } from '../types.ts';
import { isAskedByAssistant } from './is-asked-by-assistant.ts';
import type { ForgetTarget } from './pick-forget-target.ts';
import { readOwnCall } from './read-own-call.ts';
import type { AskedTx, ChatThread } from './types.ts';

// Why there is nothing left to forget, or null while there is.
export function readGone(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  tx: AskedTx,
  target: ForgetTarget,
): Promise<ForgetRefusal | null> {
  return match(target)
    .with({ kind: 'message' }, (message) => readMessageGone(chat, tx, message.messageID))
    .with({ kind: 'call' }, (call) => readCallGone(options, tx, call.actionID))
    .exhaustive();
}

async function readMessageGone(
  chat: ChatThread,
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<ForgetRefusal | null> {
  const [message] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

  if (message === undefined || CHAT_MESSAGE_TYPES.startedFresh.is(message)) {
    return { kind: 'not-found' };
  }

  return message.state === 'forgotten' ? { kind: 'already-forgotten' } : null;
}

// Only the assistant shares its thread with the call, which is what lets the kernel erase it.
async function readCallGone(
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  tx: AskedTx,
  actionID: string,
): Promise<ForgetRefusal | null> {
  const call = isAskedByAssistant(tx) ? await readOwnCall(tx.wired, options, actionID) : null;

  if (call === null) {
    return { kind: 'not-found' };
  }

  const isForgotten = await tx.readIsErased({ type: 'kernel.action', id: actionID });

  return isForgotten ? { kind: 'already-forgotten' } : null;
}
