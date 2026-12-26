import { readInstalledStore } from './read-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeStoreCopy } from './write-store-copy.ts';

// These journeys start their clocks at the same instant. Prepare their store before any test runs.
const startedAtMs = Date.UTC(2026, 11, 16, 12);

await readInstalledStore(startedAtMs);

export function writeJourneyStore(folder: string): Promise<InstalledStore> {
  return writeStoreCopy(folder, startedAtMs);
}
