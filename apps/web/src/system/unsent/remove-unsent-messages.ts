import { DISCARDS_KEY, MESSAGE_PREFIX, POSTED_KEY, SIGNED_OUT_KEY } from './constants.ts';
import type { TabStorage } from './types.ts';

// Leaves nothing of the messages this browser never sent, with their files, and ends the session's
// other tabs, so none of them stores another.
export async function removeUnsentMessages(storage: TabStorage, sessionID: string): Promise<void> {
  storage.write(SIGNED_OUT_KEY, sessionID);

  for (const key of storage.listKeys(MESSAGE_PREFIX)) {
    storage.remove(key);
  }

  storage.remove(DISCARDS_KEY);
  storage.remove(POSTED_KEY);

  await storage.files.clear();
}
