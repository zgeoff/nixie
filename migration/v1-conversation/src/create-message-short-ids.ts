import { MESSAGE_SHORT_ID_PREFIX } from '@heynixie/conversation';
import { makeImportShortIDs } from '@heynixie/kernel/import';

// Draws a message short ID in the kernel's format that no earlier draw returned. v1 gave its
// messages none, and the staged store holds no other message, so the draws need not check the log.
export function createMessageShortIDs(): () => string {
  return makeImportShortIDs(MESSAGE_SHORT_ID_PREFIX, {
    bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  });
}
