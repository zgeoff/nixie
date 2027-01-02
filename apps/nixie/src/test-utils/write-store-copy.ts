import { readInstalledStore } from './read-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeStoreBytes } from './write-store-bytes.ts';

export async function writeStoreCopy(
  folder: string,
  installedAtMs?: number,
  rootKey?: Uint8Array,
): Promise<InstalledStore> {
  const installed = await readInstalledStore(installedAtMs, rootKey);

  return writeStoreBytes(folder, installed);
}
