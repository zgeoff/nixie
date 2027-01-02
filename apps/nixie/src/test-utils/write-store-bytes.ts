import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStoreBytes } from './read-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';

export async function writeStoreBytes(
  folder: string,
  bytes: InstalledStoreBytes,
): Promise<InstalledStore> {
  const store = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  await writeFile(store.rootKeyPath, bytes.rootKey, { mode: 0o600 });
  await writeFile(store.dataPath, bytes.data, { mode: 0o600, flag: 'wx' });

  return store;
}
