import { pickNextID } from './pick-next-id.ts';
import type { UnsentMessage } from './types.ts';

// The message as this session sends it anew, under the next ID and with its files to upload again.
export function buildRenamedMessage(
  message: UnsentMessage,
  sessionID: string,
  change: Partial<UnsentMessage>,
): UnsentMessage {
  return {
    ...message,
    sessionID,
    failures: 0,
    retryAtMs: null,
    refusal: null,
    files: message.files.map((file) => ({ ...file, uploadedAs: null })),
    ...change,
    clientActionID: pickNextID(message),
  };
}
