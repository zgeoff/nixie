import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStoreBytes } from './read-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';

export async function writeStoreCopy(
  folder: string,
  installed: InstalledStoreBytes,
): Promise<InstalledStore> {
  const store = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  await writeFile(store.rootKeyPath, installed.rootKey, { mode: 0o600 });
  await writeFile(store.dataPath, installed.data, { mode: 0o600, flag: 'wx' });

  return store;
}
