import type { CallCard, CallResult } from '@heynixie/core';
import { forgetMessage } from '../forget-message.ts';
import { postMessage } from '../post-message.ts';
import type { ConversationMessage, ReadInput } from '../types.ts';

export type ReadMessagesAsOwner = (
  operation: 'conversation.read',
  input: ReadInput,
) => Promise<CallResult<readonly ConversationMessage[]>>;

// A card for a held conversation call, with the words the post or the forget is about; null for a
// call no card describes.
export async function presentConversationCall(
  operation: string,
  input: unknown,
  readMessages: ReadMessagesAsOwner,
): Promise<CallCard | null> {
  if (operation === 'conversation.post') {
    const parsed = postMessage.parse(input);

    return parsed.kind === 'invalid'
      ? null
      : {
          sentence: 'Post a message in the conversation',
          fields: [{ label: 'Message', value: parsed.input.text }],
          approveLabel: 'Post',
          drawnFrom: '',
        };
  }

  if (operation !== 'conversation.forget') {
    return null;
  }

  const parsed = forgetMessage.parse(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const read = await readMessages('conversation.read', { messageID: parsed.input.messageID });

  const message = read.kind === 'done' ? read.value[0] : undefined;
  const text = message?.state === 'present' ? message.text : 'gone, or already forgotten';

  // A read that worked and found no present message means the forget has nothing left to do.
  const isSpent = read.kind === 'done' && message?.state !== 'present';

  return {
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: text }],
    approveLabel: 'Forget',
    drawnFrom: message?.state ?? 'gone',
    ...(isSpent ? { canApprove: false } : {}),
  };
}
