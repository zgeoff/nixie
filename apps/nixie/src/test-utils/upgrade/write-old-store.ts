import { STORY_ROOT_KEY, STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { readInstalledStore } from '../read-installed-store.ts';
import type { InstalledStore } from '../write-installed-store.ts';
import { writeStoreCopy } from '../write-store-copy.ts';

// Prepare the install while test files load, outside each test's time.
await readInstalledStore(STORY_START_MS, STORY_ROOT_KEY);

// Writes into folder a fresh install dated at the time the saved stores' stories start, with their
// key, which is no secret.
export function writeOldStore(folder: string): Promise<InstalledStore> {
  return writeStoreCopy(folder, STORY_START_MS, STORY_ROOT_KEY);
}
