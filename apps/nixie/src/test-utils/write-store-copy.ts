import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readInstalledStore } from './read-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';

export async function writeStoreCopy(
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
