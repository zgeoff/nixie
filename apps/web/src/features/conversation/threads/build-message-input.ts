import type { WrittenMessage } from '../../../system/unsent/build-message-send.ts';

export function buildMessageInput(message: WrittenMessage) {
  return {
    message: message.text,
    ...(message.pasted.length === 0 ? {} : { pasted: message.pasted }),
    ...(message.files.length === 0 ? {} : { files: message.files }),
    zone: message.zone,
    writtenAtMs: message.writtenAtMs,
  };
}
