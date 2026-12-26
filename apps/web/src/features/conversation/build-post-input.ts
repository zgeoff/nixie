import type { InputOf } from '@heynixie/contract';
import type { WrittenMessage } from '../../system/unsent/build-message-send.ts';

// Every send of one message posts the same input, so one that arrives late still carries the time
// you wrote it.
export function buildPostInput(message: WrittenMessage): InputOf<'conversation.post'> {
  return {
    text: message.text,
    ...(message.pasted.length === 0 ? {} : { pasted: message.pasted.map((span) => ({ ...span })) }),
    zone: message.zone,
    ...(message.files.length === 0 ? {} : { files: message.files }),
    writtenAtMs: message.writtenAtMs,
  };
}
