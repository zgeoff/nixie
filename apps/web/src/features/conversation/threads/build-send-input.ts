import type { InputOf } from '@heynixie/contract';
import type { WrittenMessage } from '../../../system/unsent/build-message-send.ts';

// Every send of one message posts the same input, as conversation.post's does.
export function buildSendInput(message: WrittenMessage): InputOf<'conversation.send'> {
  return {
    threadID: message.about?.id ?? '',
    message: message.text,
    ...(message.pasted.length === 0 ? {} : { pasted: message.pasted.map((span) => ({ ...span })) }),
    zone: message.zone,
    ...(message.files.length === 0 ? {} : { files: message.files }),
    writtenAtMs: message.writtenAtMs,
  };
}
