import { SHORT_ID_BYTES, buildShortID } from '@heynixie/kernel';
import { MESSAGE_SHORT_ID_PREFIX } from '@heynixie/threads/import';

// Draws a message short ID in the kernel's format that no earlier draw returned. v1 gave its
// messages none, and the staged store holds no other message, so the draws need not check the log.
export function createMessageShortIDs(): () => string {
  const drawn = new Set<string>();

  return () => {
    for (;;) {
      const shortID = buildShortID(
        MESSAGE_SHORT_ID_PREFIX,
        crypto.getRandomValues(new Uint8Array(SHORT_ID_BYTES)),
      );

      if (!drawn.has(shortID)) {
        drawn.add(shortID);

        return shortID;
      }
    }
  };
}
