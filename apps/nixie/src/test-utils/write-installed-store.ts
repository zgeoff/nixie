import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readInstalledStore } from './read-installed-store.ts';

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

  const store = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  await writeFile(store.rootKeyPath, installed.rootKey, { mode: 0o600 });
  await writeFile(store.dataPath, installed.data, { mode: 0o600, flag: 'wx' });

  return store;
}
