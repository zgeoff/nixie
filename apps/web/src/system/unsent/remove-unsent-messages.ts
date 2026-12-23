import { DISCARDS_KEY, MESSAGE_PREFIX } from './constants.ts';
import type { TabStorage } from './types.ts';

// Leaves nothing of the messages this browser never sent, with their files.
export async function removeUnsentMessages(storage: TabStorage): Promise<void> {
  for (const key of storage.listKeys(MESSAGE_PREFIX)) {
    storage.remove(key);
  }

  storage.remove(DISCARDS_KEY);

  await storage.files.clear();
}
