import type { WrittenMessage } from './build-message-send.ts';
import type { UnsentMessage } from './types.ts';

export function buildWrittenMessage(message: UnsentMessage): WrittenMessage {
  return {
    about: message.about,
    ...(message.fields === undefined ? {} : { fields: message.fields }),
    text: message.text,
    pasted: message.pasted,
    files: message.files.map((file) => file.uploadedAs).filter((id) => id !== null),
    zone: message.zone,
    writtenAtMs: message.writtenAtMs,
  };
}
