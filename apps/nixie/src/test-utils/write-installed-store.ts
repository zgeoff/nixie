import { readInstalledStore } from './read-installed-store.ts';
import { writeStoreCopy } from './write-store-copy.ts';

// Prepare the default install while test files load, before the first test's budget starts.
await readInstalledStore();

export interface InstalledStore {
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

// Writes a store installed at installedAtMs, and its root key, into folder. Every store a process
// writes for one time and key is a copy of one real install, so they share the root key, the installation
// ID and the actor IDs: a test that needs two installs to differ runs the install itself.
export async function writeInstalledStore(
  folder: string,
  installedAtMs?: number,
  rootKey?: Uint8Array,
): Promise<InstalledStore> {
  const installed = await readInstalledStore(installedAtMs, rootKey);

  return writeStoreCopy(folder, installed);
}
